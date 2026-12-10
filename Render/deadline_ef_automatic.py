"""Bounded automatic preparation inside DeadlineWorker. Never submits a job."""

from __future__ import annotations

import hashlib
import json
import os
import time
import uuid
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor

from classify_ef import delivery_dataset, image_dataset
from deadline_ef_classifier import classify_image
from deadline_scene import assert_scene_access
from deadline_ef_identity import (
    latest_max,
    verify_scene,
    approved_version_renders,
    select_approved_render,
)
from deadline_ef_lifecycle import version_hash, dependency_hash, needs_analysis


def context_hash(image, renders, attempts, files=None):
    # Includes approval identity, never transient progress or timestamps.
    renders = [r for r in renders if r.get("finalidade", "PRODUCAO") != "ALTA_MANUAL"]
    production_ids = {r["idrender_alta"] for r in renders}
    attempts = [a for a in attempts if a["render_id"] in production_ids]
    if files is not None:
        try:
            source_renders = approved_version_renders(renders)
        except ValueError:
            pass  # Inconsistent contexts still need a stable, reviewable blocker.
        else:
            source_ids = {r["idrender_alta"] for r in source_renders}
            renders = [
                r
                for r in renders
                if r["idrender_alta"] in source_ids
                or (image.get("preparacao_origem") != "MANUAL_ALTA" and r.get("status_id") == image["status_id"])
            ]
            render_ids = {r["idrender_alta"] for r in renders}
            attempts = [a for a in attempts if a["render_id"] in render_ids]
    identity = [
        {"edge": 5000, "resolution_rule_version": 3},
        image["imagem_id"],
        image.get("etapa_solicitada_id", image["status_id"]) if image.get("preparacao_origem") == "MANUAL_ALTA" else image["status_id"],
        image["imagem_nome"],
        image["nomenclatura"],
        image.get("entrega_id"),
        image.get("entrega_item_id"),
        sorted(
            (
                r["idrender_alta"],
                r["status"],
                r.get("tentativa_aprovada_id"),
                r.get("excluido_em"),
                r.get("status_id"),
                r.get("deadline_job_id"),
            )
            for r in renders
        ),
        sorted(
            (a["id"], a.get("deadline_job_id"), a.get("motivo_encerramento"))
            for a in attempts
            if a.get("status") in {"APROVADA", "ENCERRADA", "CONCLUIDA_MANUALMENTE"}
        ),
    ]
    if image.get("preparacao_origem") == "MANUAL_ALTA":
        identity.append(["MANUAL_ALTA", image.get("status_obra"), image.get("tipo_imagem")])
    if files is not None:
        try:
            latest = latest_max(files)
            identity.append(
                [
                    latest.get(k)
                    for k in (
                        "id",
                        "caminho",
                        "nome_arquivo",
                        "status",
                        "criado_em",
                        "tamanho",
                    )
                ]
            )
        except ValueError:
            identity.append(None)
    return hashlib.sha256(
        json.dumps(identity, default=str, ensure_ascii=False).encode()
    ).hexdigest()


def select_scene(content, files, *, check=assert_scene_access):
    """Use the latest valid final upload, then prove approval correspondence."""
    latest = latest_max(files)
    return latest["id"], verify_scene(content, latest, check=check)


class Reader:
    def __init__(self, db):
        self.db = db

    def rows(self, sql, params=()):
        with self.db.transaction() as cursor:
            cursor.execute(sql, params)
            return list(cursor.fetchall())


def validate_delivery_context(cursor, request):
    cursor.execute(
        """SELECT ei.id FROM entregas_itens ei JOIN entregas e ON e.id=ei.entrega_id
        JOIN obra o ON o.idobra=e.obra_id JOIN status_imagem s ON s.idstatus=e.status_id
        JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=ei.imagem_id
        WHERE ei.imagem_id=%s AND e.obra_id=i.obra_id AND UPPER(s.nome_status)='EF'
        AND LOWER(TRIM(COALESCE(i.tipo_imagem,''))) <> 'planta humanizada'
        AND o.status_obra=0 AND COALESCE(e.arquivada,0)=0 AND COALESCE(e.em_hold,0)=0
        AND LOWER(COALESCE(e.status,'')) NOT LIKE 'cancel%%'
        AND (%s IS NULL OR (e.id=%s AND ei.id=%s)) LIMIT 1""",
        (
            request["imagem_id"],
            request.get("entrega_id"),
            request.get("entrega_id"),
            request.get("entrega_item_id"),
        ),
    )
    if not cursor.fetchone():
        raise RuntimeError("A imagem não possui mais vínculo com entrega EF elegível.")
    cursor.execute(
        "SELECT idcolaborador FROM colaborador WHERE LOWER(TRIM(nome_colaborador))='flow' AND ativo=1"
    )
    owners = cursor.fetchall()
    if len(owners) != 1 or owners[0]["idcolaborador"] != request.get(
        "responsavel_ef_id"
    ):
        raise RuntimeError("Colaborador Flow não localizado de maneira inequívoca.")


class AutomaticEF:
    def __init__(self, worker):
        self.worker = worker
        self.next_run = 0
        self.future = None
        self.pool = None
        self.after = (0, 0)
        self.health = {"state": "AGUARDANDO_CICLO", "last_cycle": None}

    def tick(self):
        if self.future and not self.future.done():
            return
        if time.monotonic() < self.next_run:
            return
        self.next_run = time.monotonic() + max(
            1, int(os.getenv("DEADLINE_EF_AUTO_INTERVAL_SECONDS", "60"))
        )
        if self.future:
            try:
                self.future.result()
            except Exception:
                self.worker.logger.exception("EF automatic preparation cycle failed")
        if self.pool is None:
            self.pool = ThreadPoolExecutor(
                max_workers=1, thread_name_prefix="flow-ef-preparation"
            )
        self.future = self.pool.submit(self.cycle)

    def cycle(self):
        from deadline_db import Database

        db = Database(self.worker.settings, self.worker.logger)
        reader = Reader(db)
        locked = False
        self.health = {**self.health, "state": "EM_ANALISE"}
        try:
            if not reader.rows(
                "SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='render_ef_preparacoes'"
            ):
                self.health = {**self.health, "state": "ATUALIZACAO_PENDENTE"}
                return
            if not reader.rows(
                "SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='render_ef_preparacoes' AND COLUMN_NAME='versao_sha256'"
            ):
                self.health = {**self.health, "state": "ATUALIZACAO_PENDENTE"}
                self.worker.logger.warning(
                    "EF lifecycle migration pending; automatic discovery paused safely"
                )
                return
            locked = bool(
                reader.rows("SELECT GET_LOCK('flow_ef_automatic',0) acquired")[0][
                    "acquired"
                ]
            )
            if not locked:
                self.health = {**self.health, "state": "OUTRO_WORKER"}
                return
            manual_schema = bool(reader.rows(
                "SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='render_ef_preparacoes' AND COLUMN_NAME='preparacao_origem'"
            ))
            if manual_schema:
                self.manual_cycle(db, reader)
            if os.getenv("DEADLINE_EF_AUTO_ENABLED", "0") != "1":
                self.health = {**self.health, "state": "AUTOMACAO_DESABILITADA"}
                return
            mark = os.getenv("DEADLINE_EF_AUTO_ACTIVATED_AT", "").strip()
            if mark:
                datetime.strptime(
                    mark, "%Y-%m-%d %H:%M:%S"
                )  # Invalid markers must never become a historical sweep.
            explicit = [
                int(v)
                for v in os.getenv("DEADLINE_EF_AUTO_DELIVERY_IDS", "").split(",")
                if v.strip().isdigit()
            ]
            if not mark and not explicit:
                self.health = {**self.health, "state": "SEM_ESCOPO"}
                return  # No implicit historical sweep.
            flow = reader.rows(
                "SELECT idcolaborador FROM colaborador WHERE LOWER(TRIM(nome_colaborador))='flow' AND ativo=1"
            )
            owner = flow[0]["idcolaborador"] if len(flow) == 1 else None
            include = "e.created_at >= %s" if mark else "0=1"
            params = [mark] if mark else []
            if explicit:
                include += " OR e.id IN (" + ",".join(["%s"] * len(explicit)) + ")"
                params.extend(explicit)
            eligible = (
                """FROM entregas e JOIN entregas_itens ei ON ei.entrega_id=e.id
                JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=ei.imagem_id
                JOIN status_imagem s ON s.idstatus=e.status_id JOIN obra o ON o.idobra=e.obra_id
                WHERE UPPER(s.nome_status)='EF' AND COALESCE(e.arquivada,0)=0 AND COALESCE(e.em_hold,0)=0
                AND o.status_obra=0 AND LOWER(COALESCE(e.status,'')) NOT LIKE 'cancel%%' AND ("""
                + include
                + ")"
            )
            # Invalidate only preparations with no human authorization/submission intent.
            self.invalidate(reader, eligible, params)
            limit = max(1, min(100, int(os.getenv("DEADLINE_EF_AUTO_MAX_IMAGES", "5"))))
            rows = reader.rows(
                "SELECT e.id entrega_id,ei.id item_id "
                + eligible
                + " AND (e.id>%s OR (e.id=%s AND ei.id>%s)) ORDER BY e.id,ei.id LIMIT %s",
                (*params, self.after[0], self.after[0], self.after[1], limit),
            )
            if not rows:
                self.after = (0, 0)
                self.health = {
                    "state": "OPERACIONAL",
                    "last_cycle": datetime.now().isoformat(timespec="seconds"),
                }
                return
            failures = 0
            for item in rows:
                self.after = (item["entrega_id"], item["item_id"])
                try:
                    self.analyze(db, reader, item, owner)
                except Exception:
                    failures += 1
                    self.worker.logger.exception(
                        "EF image preparation failed",
                        extra={"delivery_item": item["item_id"]},
                    )
            self.health = {
                "state": "ERRO" if failures else "OPERACIONAL",
                "last_cycle": datetime.now().isoformat(timespec="seconds"),
            }
        except Exception:
            self.health = {**self.health, "state": "ERRO"}
            raise
        finally:
            if locked:
                try:
                    reader.rows("SELECT RELEASE_LOCK('flow_ef_automatic')")
                except Exception:
                    pass
            db.close()

    def manual_cycle(self, db, reader):
        """Consume explicit requests only; manual selection never expands discovery."""
        pending = reader.rows(
            "SELECT p.* FROM render_ef_preparacoes p WHERE p.preparacao_origem='MANUAL_ALTA' "
            "AND p.estado NOT IN ('DESCARTADO','CANCELADO','ENVIADO','DISPENSADO','NAO_APLICAVEL','RENDER_EXISTENTE') "
            "AND (p.reprocessar=1 OR p.estado='PENDENTE' OR p.solicitacao_id IS NOT NULL "
            "OR p.reavaliar_em<=NOW()) ORDER BY p.reprocessar DESC,(p.estado='PENDENTE') DESC,p.atualizado_em,p.id LIMIT 25"
        )
        for prep in pending:
            try:
                self.analyze_manual(db, reader, prep)
            except Exception:
                self.worker.logger.exception("Manual high resolution preparation failed", extra={"preparation_id": prep["id"]})

    def analyze_manual(self, db, reader, prep):
        images = reader.rows(
            "SELECT i.idimagens_cliente_obra imagem_id,i.imagem_nome,i.tipo_imagem,i.status_id,"
            "i.substatus_id,i.obra_id,s.nome_status,o.nomenclatura,o.status_obra FROM imagens_cliente_obra i "
            "JOIN obra o ON o.idobra=i.obra_id JOIN status_imagem s ON s.idstatus=i.status_id "
            "WHERE i.idimagens_cliente_obra=%s", (prep["imagem_id"],)
        )
        if len(images) != 1:
            return
        image = {**images[0], "preparacao_origem": "MANUAL_ALTA", "etapa_solicitada_id": prep.get("etapa_solicitada_id") or images[0]["status_id"]}
        data = image_dataset(reader, [image])
        groups = {k: data[k] for k in ("renders", "attempts", "snapshots", "requests", "files", "captures")}
        identity = context_hash(image, groups["renders"], groups["attempts"], groups["files"])
        previous = next((r for r in groups["requests"] if r["id"] == prep.get("solicitacao_id")), None)
        if previous and previous.get("preparacao_origem") == "MANUAL_ALTA" and previous.get("contexto_sha256") != identity:
            with db.transaction() as c:
                c.execute("SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE idimagens_cliente_obra=%s FOR UPDATE", (image["imagem_id"],))
                c.execute("UPDATE render_ef_solicitacoes SET status='CANCELADO',confirmado_por=NULL,confirmado_em=NULL,mensagem='A versão aprovada mudou; autorização anterior invalidada.' WHERE id=%s AND novo_job_id IS NULL AND submissao_iniciada_em IS NULL AND status NOT IN ('PROCESSANDO','CONCLUIDO','CANCELADO')", (previous["id"],))
                if c.rowcount:
                    previous["status"] = "CANCELADO"
        if previous and not prep.get("reprocessar") and previous.get("contexto_sha256") == identity:
            state = {"PRONTO": "PRONTO", "CONCLUIDO": "ENVIADO", "ERRO": "IMPEDIMENTO", "ATENCAO": "IMPEDIMENTO", "CANCELADO": "CANCELADO"}.get(previous["status"], "EM_PREPARACAO")
            with db.transaction() as c:
                c.execute("UPDATE render_ef_preparacoes SET estado=%s,mensagem=%s,atualizado_em=NOW() WHERE id=%s AND estado NOT IN ('DESCARTADO','CANCELADO')", (state, previous.get("mensagem") or "Preparação em andamento.", prep["id"]))
            return
        # A reservation from the same unchanged version is shared, never duplicated.
        result = classify_image(image, **groups, manual=True)
        if int(image.get("status_obra") or 0) != 0:
            result.update(decision="IMPEDIMENTO", blocker_code="OBRA_INATIVA", reason="A obra não está ativa; a solicitação não pode ser processada.")
        result.update(preparacao_origem="MANUAL_ALTA", requested_by=prep["criado_por"],
                      source_context_sha256=identity,
                      stage_at_request=prep.get("etapa_solicitada_nome"), technical_author=self.worker.settings.worker_id,
                      analyzed_at=datetime.now().isoformat(timespec="seconds"))
        state = {"RESOLUCAO_ATENDIDA": "DISPENSADO", "NAO_APLICAVEL": "NAO_APLICAVEL", "RENDER_EXISTENTE": "RENDER_EXISTENTE"}.get(result["decision"], "IMPEDIMENTO")
        with db.transaction() as c:
            c.execute("SELECT status_id FROM imagens_cliente_obra WHERE idimagens_cliente_obra=%s FOR UPDATE", (image["imagem_id"],))
            current = c.fetchone()
            if not current or current["status_id"] != image["status_id"]:
                return
            c.execute("SELECT * FROM render_ef_preparacoes WHERE id=%s FOR UPDATE", (prep["id"],))
            locked = c.fetchone()
            if not locked or locked["estado"] in {"DESCARTADO", "CANCELADO", "ENVIADO"}:
                return
            c.execute("SELECT r.*,s.nome_status stage_name FROM render_alta r LEFT JOIN status_imagem s ON s.idstatus=r.status_id WHERE r.imagem_id=%s", (image["imagem_id"],))
            fresh_renders = list(c.fetchall())
            c.execute("SELECT * FROM render_tentativas WHERE imagem_id=%s", (image["imagem_id"],))
            fresh_attempts = list(c.fetchall())
            c.execute("SELECT al.*,fi.funcao_id FROM arquivo_log al JOIN funcao_imagem fi ON fi.idfuncao_imagem=al.funcao_imagem_id WHERE fi.imagem_id=%s", (image["imagem_id"],))
            if context_hash(image, fresh_renders, fresh_attempts, list(c.fetchall())) != identity:
                return
            c.execute("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=%s AND operacao_ativa_imagem IS NOT NULL FOR UPDATE", (image["imagem_id"],))
            active = c.fetchone()
            request_id = active["id"] if active else None
            if active:
                # A stale reservation is never authorized or silently replaced.
                same_source = (
                    active.get("render_origem_id") == result.get("render_origem_id")
                    and active.get("origem_tentativa_id") == result.get("tentativa_id")
                    and active.get("snapshot_id") == result.get("snapshot_id")
                )
                if not same_source or result["decision"] == "IMPEDIMENTO":
                    request_id = None
                    state = "IMPEDIMENTO"
                    result.update(decision="IMPEDIMENTO", blocker_code=result.get("blocker_code") or "OUTRA_VERSAO_RESERVADA",
                                  reason=result["reason"] if same_source else "Outra versão desta imagem está em processamento. Aguarde a conclusão antes de preparar a versão atual.")
                elif active.get("contexto_sha256") != identity:
                    result.update(decision="PREPARACAO_COMPARTILHADA", shared_request_id=request_id,
                                  reason="Outra operação já está reservada para esta imagem. Nenhum envio duplicado foi criado.")
                    state = "EM_PREPARACAO"
                else:
                    result.update(shared_request_id=request_id)
                    state = "EM_PREPARACAO"
            elif result["decision"] == "NECESSITA_RENDER":
                evidence = {**result["scene_evidence"], "revision": result.get("revision")}
                c.execute(
                    "INSERT INTO render_ef_solicitacoes (render_origem_id,imagem_id,criado_por,origem_job_id,origem,arquivo_log_id,submissao_uuid,status,mensagem,origem_tentativa_id,snapshot_id,preparacao_origem,selecao_automatica_json,contexto_sha256,configuracao_json,etapa_solicitada_id,etapa_solicitada_nome) "
                    "VALUES (%s,%s,%s,%s,'NAS',%s,%s,'SNAPSHOT_PREPARAR',%s,%s,%s,'MANUAL_ALTA',%s,%s,%s,%s,%s)",
                    (result["render_origem_id"], image["imagem_id"], prep["criado_por"], result["deadline_job_id"], result["latest_max"]["id"], str(uuid.uuid4()), result["reason"], result["tentativa_id"], result["snapshot_id"], json.dumps(evidence, ensure_ascii=False), identity, json.dumps({"edge": 5000}), prep.get("etapa_solicitada_id"), prep.get("etapa_solicitada_nome"))
                )
                request_id = c.lastrowid
                state = "EM_PREPARACAO"
                c.execute("INSERT INTO render_ef_eventos (solicitacao_id,etapa,status,mensagem,colaborador_id,origem) VALUES (%s,'MANUAL_ALTA','EM_PREPARACAO',%s,%s,'MANUAL')", (request_id, json.dumps(result, ensure_ascii=False), prep["criado_por"]))
            # Keep one preparation row for the explicit selection, including blockers.
            c.execute(
                "UPDATE render_ef_preparacoes SET contexto_sha256=%s,solicitacao_id=%s,estado=%s,mensagem=%s,evidencia_json=%s,versao_sha256=%s,reprocessar=0,reavaliar_em=IF(%s='IMPEDIMENTO',NOW()+INTERVAL 15 MINUTE,NULL),auditoria_json=JSON_ARRAY_APPEND(COALESCE(auditoria_json,'[]'),'$',JSON_EXTRACT(%s,'$')) WHERE id=%s",
                (hashlib.sha256(f"manual-preparation:{prep['id']}:{identity}".encode()).hexdigest(), request_id, state, result["reason"], json.dumps(result, ensure_ascii=False, default=str), version_hash(groups["renders"], groups["attempts"]), state, json.dumps({"action": "manual_analysis", "at": result["analyzed_at"], **result}, ensure_ascii=False, default=str), prep["id"])
            )

    def invalidate(self, reader, eligible, params):
        valid = reader.rows(
            "SELECT e.id entrega_id,ei.id entrega_item_id,ei.imagem_id " + eligible,
            params,
        )
        ids = {(r["entrega_id"], r["entrega_item_id"], r["imagem_id"]) for r in valid}
        active = reader.rows(
            "SELECT p.*,r.confirmado_em,r.submissao_iniciada_em,r.novo_job_id,r.status request_status FROM render_ef_preparacoes p LEFT JOIN render_ef_solicitacoes r ON r.id=p.solicitacao_id WHERE p.estado NOT IN ('INVALIDADO','CANCELADO','DISPENSADO','DESCARTADO','ENVIADO','NAO_APLICAVEL','RENDER_EXISTENTE')"
        )
        for p in active:
            if (
                p.get("preparacao_origem") == "MANUAL_ALTA"
                or
                (p["entrega_id"], p["entrega_item_id"], p["imagem_id"]) in ids
                or p["submissao_iniciada_em"]
                or p["novo_job_id"]
                or p["request_status"] == "PROCESSANDO"
            ):
                continue
            with reader.db.transaction() as c:
                c.execute(
                    "SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE idimagens_cliente_obra=%s FOR UPDATE",
                    (p["imagem_id"],),
                )
                c.execute(
                    "SELECT * FROM render_ef_solicitacoes WHERE id=%s FOR UPDATE",
                    (p["solicitacao_id"],),
                )
                request = c.fetchone()
                if request and (
                    request.get("submissao_iniciada_em")
                    or request.get("novo_job_id")
                    or request["status"] == "PROCESSANDO"
                ):
                    continue
                c.execute(
                    "UPDATE render_ef_preparacoes SET estado='INVALIDADO',reprocessar=0,reavaliar_em=NULL,auditoria_json=JSON_ARRAY_APPEND(COALESCE(auditoria_json,'[]'),'$',JSON_OBJECT('action','invalidate','technical_author',%s,'at',NOW(),'reason','Sem vínculo com entrega EF elegível.')) WHERE id=%s AND estado<>'DESCARTADO'",
                    (self.worker.settings.worker_id, p["id"]),
                )
                c.execute(
                    "UPDATE render_ef_solicitacoes SET status='CANCELADO',worker_id=NULL,confirmado_em=NULL,confirmado_por=NULL,mensagem='Entrega removida, arquivada ou cancelada.' WHERE id=%s AND novo_job_id IS NULL AND submissao_iniciada_em IS NULL AND status<>'PROCESSANDO'",
                    (p["solicitacao_id"],),
                )

    def analyze(self, db, reader, item, owner):
        data = delivery_dataset(reader, item["entrega_id"])
        image = next(
            (i for i in data["images"] if i["entrega_item_id"] == item["item_id"]), None
        )
        if not image:
            return
        image["entrega_id"] = item["entrega_id"]
        groups = {
            k: [r for r in data[k] if r["imagem_id"] == image["imagem_id"]]
            for k in (
                "renders",
                "attempts",
                "snapshots",
                "requests",
                "files",
                "captures",
            )
        }
        identity = context_hash(
            image, groups["renders"], groups["attempts"], groups["files"]
        )
        # A changed context revokes authorization only before submission intent.
        stale = [
            r
            for r in groups["requests"]
            if r.get("preparacao_origem") == "AUTOMATICA"
            and r.get("entrega_id") == item["entrega_id"]
            and r.get("entrega_item_id") == item["item_id"]
            and r.get("contexto_sha256") != identity
            and not r.get("novo_job_id")
            and not r.get("submissao_iniciada_em")
            and r["status"] not in {"CANCELADO", "CONCLUIDO"}
        ]
        if stale:
            with db.transaction() as c:
                c.execute(
                    "SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE idimagens_cliente_obra=%s FOR UPDATE",
                    (image["imagem_id"],),
                )
                for r in stale:
                    c.execute(
                        "UPDATE render_ef_solicitacoes SET status='CANCELADO',worker_id=NULL,confirmado_por=NULL,confirmado_em=NULL,mensagem='Contexto da aprovação mudou; preparação invalidada.' WHERE id=%s AND novo_job_id IS NULL AND submissao_iniciada_em IS NULL AND status<>'PROCESSANDO'",
                        (r["id"],),
                    )
                    if c.rowcount:
                        r["status"] = "CANCELADO"
                        c.execute(
                            "UPDATE render_ef_preparacoes SET estado='INVALIDADO',reprocessar=0,reavaliar_em=NULL,auditoria_json=JSON_ARRAY_APPEND(COALESCE(auditoria_json,'[]'),'$',JSON_OBJECT('action','invalidate','technical_author',%s,'at',NOW(),'reason','Contexto da aprovação mudou.')) WHERE solicitacao_id=%s AND estado NOT IN ('DESCARTADO','INVALIDADO')",
                            (self.worker.settings.worker_id, r["id"]),
                        )
        prior = reader.rows(
            "SELECT * FROM render_ef_preparacoes WHERE imagem_id=%s AND contexto_sha256=%s",
            (image["imagem_id"], identity),
        )
        history = reader.rows(
            "SELECT * FROM render_ef_preparacoes WHERE imagem_id=%s ORDER BY id",
            (image["imagem_id"],),
        )
        version = version_hash(groups["renders"], groups["attempts"])
        dependencies = dependency_hash(groups, image, owner)
        # The EF's own creation changes the technical hash. Submission completion
        # is reconciled by approved business origin, exact delivery and current MAX.
        sent = None
        try:
            from deadline_approval import select_approved_attempt

            source = select_approved_render(
                groups["renders"], groups["attempts"], groups["requests"]
            )
            approved = select_approved_attempt(source, groups["attempts"])
            current_file = latest_max(groups["files"])["id"]
            sent = next(
                (
                    r
                    for r in groups["requests"]
                    if r.get("entrega_id") == item["entrega_id"]
                    and r.get("entrega_item_id") == item["item_id"]
                    and r.get("render_origem_id") == source["idrender_alta"]
                    and r.get("origem_tentativa_id") == approved["id"]
                    and r.get("arquivo_log_id") == current_file
                    and r["status"] == "CONCLUIDO"
                    and r.get("novo_job_id")
                    and r.get("render_ef_id")
                ),
                None,
            )
        except (ValueError, RuntimeError):
            pass
        if sent:
            with db.transaction() as c:
                c.execute(
                    "SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE idimagens_cliente_obra=%s FOR UPDATE",
                    (image["imagem_id"],),
                )
                c.execute(
                    "UPDATE render_ef_preparacoes p JOIN render_ef_solicitacoes r ON r.id=p.solicitacao_id SET p.estado='ENVIADO',p.reprocessar=0,p.reavaliar_em=NULL,p.auditoria_json=JSON_ARRAY_APPEND(COALESCE(p.auditoria_json,'[]'),'$',JSON_OBJECT('action','submitted','technical_author',%s,'at',NOW(),'reason','Envio confirmado e vinculado à Gestão de Renders.')) WHERE r.id=%s AND r.status='CONCLUIDO' AND r.novo_job_id IS NOT NULL AND r.render_ef_id IS NOT NULL AND p.estado NOT IN ('DESCARTADO','ENVIADO')",
                    (self.worker.settings.worker_id, sent["id"]),
                )
            return
        if any(
            p["estado"] == "DESCARTADO"
            and p.get("versao_sha256") == version
            and p["entrega_id"] == item["entrega_id"]
            and p["entrega_item_id"] == item["item_id"]
            for p in history
        ):
            return
        if (
            prior
            and not prior[0]["reprocessar"]
            and prior[0]["estado"] not in {"INVALIDADO", "DISPENSADO"}
            and any(
                r["id"] == prior[0].get("solicitacao_id") and r["status"] == "CANCELADO"
                for r in groups["requests"]
            )
        ):
            return  # Existing explicit cancellation is not an automatic retry request.
        if not needs_analysis(prior[0] if prior else None, dependencies):
            return
        result = classify_image(image, **groups)
        result["analyzed_at"] = str(reader.rows("SELECT NOW() at")[0]["at"])
        self.worker.logger.info(
            "EF automatic classification: %s",
            json.dumps(
                {
                    "imagem_id": image["imagem_id"],
                    "contexto_sha256": identity,
                    "decision": result["decision"],
                    "blocker_code": result.get("blocker_code"),
                    "render_origem_id": result.get("render_origem_id"),
                    "tentativa_id": result.get("tentativa_id"),
                    "files_checked": result.get("files_checked"),
                    "required_resolution": result.get("required_resolution"),
                },
                ensure_ascii=False,
            ),
        )
        dispensed = result["decision"] in {"RESOLUCAO_ATENDIDA", "NAO_APLICAVEL"} or (
            result["decision"] == "RENDER_EXISTENTE"
            and bool(result.get("equivalent_attempt_id"))
        )
        # Every first classification, including dispense/non-applicability, is durable.
        result["technical_author"] = self.worker.settings.worker_id
        status = {
            "RESOLUCAO_ATENDIDA": "DISPENSADO",
            "RENDER_EXISTENTE": "RENDER_EXISTENTE",
            "NAO_APLICAVEL": "NAO_APLICAVEL",
        }.get(result["decision"], "IMPEDIMENTO")
        request_id, shared = None, False
        scene, evidence = None, None
        if result["decision"] == "NECESSITA_RENDER" or result.get("manual_max_allowed"):
            if owner is None:
                result["reason"] = (
                    "Colaborador Flow ativo não localizado de maneira inequívoca."
                )
            else:
                if result.get("manual_max_allowed"):
                    status = "AGUARDANDO_MAX"
                else:
                    files = [latest_max(groups["files"])]
                    scene, evidence = files[0]["id"], result["scene_evidence"]
                    status = "EM_PREPARACAO"
        with db.transaction() as c:
            c.execute(
                "SELECT status_id FROM imagens_cliente_obra WHERE idimagens_cliente_obra=%s FOR UPDATE",
                (image["imagem_id"],),
            )
            current = c.fetchone()
            if not current or current["status_id"] != image["status_id"]:
                return
            c.execute(
                "SELECT r.*,s.nome_status stage_name FROM render_alta r LEFT JOIN status_imagem s ON s.idstatus=r.status_id WHERE r.imagem_id=%s",
                (image["imagem_id"],),
            )
            fresh_renders = list(c.fetchall())
            c.execute(
                "SELECT * FROM render_tentativas WHERE imagem_id=%s",
                (image["imagem_id"],),
            )
            fresh_attempts = list(c.fetchall())
            # Discard, restore and authorization all use the same image lock.
            c.execute(
                "SELECT * FROM render_ef_preparacoes WHERE imagem_id=%s FOR UPDATE",
                (image["imagem_id"],),
            )
            locked_preparations = list(c.fetchall())
            if any(
                p["estado"] == "DESCARTADO"
                and p.get("versao_sha256") == version
                and p["entrega_id"] == item["entrega_id"]
                and p["entrega_item_id"] == item["item_id"]
                for p in locked_preparations
            ):
                return
            c.execute(
                "SELECT id FROM entregas_itens WHERE id=%s AND entrega_id=%s AND imagem_id=%s",
                (item["item_id"], item["entrega_id"], image["imagem_id"]),
            )
            if not c.fetchone():
                return
            c.execute(
                "SELECT al.*,fi.funcao_id FROM arquivo_log al JOIN funcao_imagem fi ON fi.idfuncao_imagem=al.funcao_imagem_id WHERE fi.imagem_id=%s",
                (image["imagem_id"],),
            )
            if (
                context_hash(image, fresh_renders, fresh_attempts, list(c.fetchall()))
                != identity
            ):
                return
            c.execute(
                "SELECT * FROM render_ef_solicitacoes WHERE imagem_id=%s AND operacao_ativa_imagem IS NOT NULL FOR UPDATE",
                (image["imagem_id"],),
            )
            active_request = c.fetchone()
            if active_request:
                if (
                    not dispensed
                    or active_request.get("submissao_iniciada_em")
                    or active_request["status"] == "PROCESSANDO"
                ):
                    if active_request.get("contexto_sha256") == identity:
                        c.execute(
                            "UPDATE render_ef_preparacoes SET reprocessar=0,dependencias_sha256=%s,reavaliar_em=NULL WHERE solicitacao_id=%s",
                            (dependencies, active_request["id"]),
                        )
                        return
                    shared = True
                    same_source = (
                        active_request.get("render_origem_id") == result.get("render_origem_id")
                        and active_request.get("origem_tentativa_id") == result.get("tentativa_id")
                        and active_request.get("snapshot_id") == result.get("snapshot_id")
                    )
                    if same_source and active_request.get("preparacao_origem") == "MANUAL_ALTA":
                        request_id = active_request["id"]
                    status = "EM_PREPARACAO"
                    result.update(
                        decision="PREPARACAO_COMPARTILHADA",
                        shared_request_id=active_request["id"],
                        shared_delivery_id=active_request.get("entrega_id"),
                        reason="Já existe uma operação para esta imagem. Acompanhe a preparação vinculada; nenhum envio duplicado será criado.",
                    )
            if dispensed:
                # Retire obsolete unapproved preparations only. Never cancel a
                # submitted/authorized Job or replay its submission intent.
                c.execute(
                    """UPDATE render_ef_solicitacoes SET status='CANCELADO',worker_id=NULL,confirmado_em=NULL,confirmado_por=NULL,mensagem='Outputs aprovados já atendem à resolução EF; preparação dispensada.'
                    WHERE imagem_id=%s AND preparacao_origem='AUTOMATICA'
                    AND novo_job_id IS NULL AND submissao_iniciada_em IS NULL
                    AND status IN ('AGUARDANDO_MAX','SNAPSHOT_PREPARAR','SNAPSHOT_AGUARDAR','SNAPSHOT_ARQUIVO','CONFIGURAR','CONFIGURER','PRONTO','ERRO','ATENCAO','EXECUTAR_V2')""",
                    (image["imagem_id"],),
                )
            c.execute(
                "UPDATE render_ef_preparacoes SET estado='INVALIDADO',reprocessar=0,reavaliar_em=NULL,auditoria_json=JSON_ARRAY_APPEND(COALESCE(auditoria_json,'[]'),'$',JSON_OBJECT('action','invalidate','technical_author',%s,'at',NOW(),'reason','Contexto substituído por nova análise.')) WHERE imagem_id=%s AND entrega_id=%s AND entrega_item_id=%s AND contexto_sha256<>%s AND estado NOT IN ('CANCELADO','INVALIDADO','DESCARTADO')",
                (
                    self.worker.settings.worker_id,
                    image["imagem_id"],
                    item["entrega_id"],
                    item["item_id"],
                    identity,
                ),
            )
            c.execute(
                "UPDATE render_ef_preparacoes SET reprocessar=0 WHERE imagem_id=%s AND entrega_id=%s AND entrega_item_id=%s AND contexto_sha256<>%s AND reprocessar<>0",
                (image["imagem_id"], item["entrega_id"], item["item_id"], identity),
            )
            # Only technical need creates a request; upstream blockers live solely in preparation registry.
            if status in {"EM_PREPARACAO", "AGUARDANDO_MAX"} and not shared:
                previous = next(
                    (
                        r
                        for r in reversed(groups["requests"])
                        if r.get("contexto_sha256") == identity
                        and r.get("origem_tentativa_id") == result["tentativa_id"]
                    ),
                    {},
                )
                c.execute(
                    """INSERT INTO render_ef_solicitacoes
                  (render_origem_id,imagem_id,criado_por,origem_job_id,origem,arquivo_log_id,submissao_uuid,status,mensagem,
                   origem_tentativa_id,snapshot_id,preparacao_origem,responsavel_ef_id,selecao_automatica_json,entrega_id,entrega_item_id,contexto_sha256,configuracao_json)
                  VALUES (%s,%s,%s,%s,'NAS',%s,%s,%s,%s,%s,%s,'AUTOMATICA',%s,%s,%s,%s,%s,%s)""",
                    (
                        result["render_origem_id"],
                        image["imagem_id"],
                        owner,
                        result["deadline_job_id"],
                        scene,
                        str(uuid.uuid4()),
                        "SNAPSHOT_PREPARAR" if scene else "AGUARDANDO_MAX",
                        result["reason"],
                        result["tentativa_id"],
                        result["snapshot_id"],
                        owner,
                        json.dumps(evidence) if evidence else None,
                        item["entrega_id"],
                        item["item_id"],
                        identity,
                        previous.get("configuracao_json") or json.dumps({"edge": 5000}),
                    ),
                )
                request_id = c.lastrowid
                if previous.get("arquivo_confirmado_em") and previous.get(
                    "arquivo_log_id"
                ) == (scene or latest_max(groups["files"])["id"]):
                    c.execute(
                        "UPDATE render_ef_solicitacoes SET arquivo_log_id=%s,arquivo_confirmado_por=%s,arquivo_confirmado_em=%s,status='SNAPSHOT_PREPARAR' WHERE id=%s",
                        (
                            previous["arquivo_log_id"],
                            previous["arquivo_confirmado_por"],
                            previous["arquivo_confirmado_em"],
                            request_id,
                        ),
                    )
                c.execute(
                    "INSERT INTO render_ef_eventos (solicitacao_id,etapa,status,mensagem,origem) VALUES (%s,'AUTOMATICA',%s,%s,'WORKER')",
                    (request_id, status, json.dumps(result, ensure_ascii=False)),
                )
            c.execute(
                """INSERT INTO render_ef_preparacoes (imagem_id,entrega_id,entrega_item_id,contexto_sha256,solicitacao_id,estado,mensagem,evidencia_json)
              VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON DUPLICATE KEY UPDATE solicitacao_id=VALUES(solicitacao_id),estado=VALUES(estado),mensagem=VALUES(mensagem),evidencia_json=VALUES(evidencia_json),reprocessar=0""",
                (
                    image["imagem_id"],
                    item["entrega_id"],
                    item["item_id"],
                    identity,
                    request_id,
                    status,
                    result["reason"],
                    json.dumps(result, ensure_ascii=False),
                ),
            )
            c.execute(
                "UPDATE render_ef_preparacoes SET versao_sha256=%s,dependencias_sha256=%s,reavaliar_em=IF(estado='IMPEDIMENTO',NOW()+INTERVAL 15 MINUTE,NULL) WHERE imagem_id=%s AND contexto_sha256=%s",
                (version, dependencies, image["imagem_id"], identity),
            )
            old = next(
                (p for p in locked_preparations if p["contexto_sha256"] == identity),
                None,
            )
            old_evidence = json.loads((old or {}).get("evidencia_json") or "{}")
            fields = (
                "decision",
                "blocker_code",
                "reason",
                "render_origem_id",
                "tentativa_id",
            )
            if (
                not old
                or old.get("reprocessar")
                or any(old_evidence.get(k) != result.get(k) for k in fields)
            ):
                event = {
                    "action": "analysis",
                    "technical_author": self.worker.settings.worker_id,
                    "at": result["analyzed_at"],
                    **{k: result.get(k) for k in fields},
                    "files_checked": result.get("files_checked"),
                }
                c.execute(
                    "UPDATE render_ef_preparacoes SET auditoria_json=JSON_ARRAY_APPEND(COALESCE(auditoria_json,'[]'),'$',JSON_EXTRACT(%s,'$')) WHERE imagem_id=%s AND contexto_sha256=%s",
                    (
                        json.dumps(event, ensure_ascii=False),
                        image["imagem_id"],
                        identity,
                    ),
                )
