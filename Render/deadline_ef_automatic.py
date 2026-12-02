"""Bounded automatic preparation inside DeadlineWorker. Never submits a job."""

from __future__ import annotations

import hashlib
import json
import ntpath
import os
import time
import uuid
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor

from classify_ef import delivery_dataset
from deadline_ef_classifier import classify_image
from deadline_snapshots import decode_snapshot
from deadline_scene import nas_scene_path, assert_scene_access


def context_hash(image, renders, attempts):
    # Includes approval identity, never transient progress or timestamps.
    identity = [
        {"edge": 5000, "resolution_rule_version": 1},
        image["imagem_id"],
        image["status_id"],
        image["imagem_nome"],
        image["nomenclatura"],
        sorted(
            (
                r["idrender_alta"],
                r["status"],
                r.get("tentativa_aprovada_id"),
                r.get("excluido_em"),
            )
            for r in renders
        ),
        sorted(
            (a["id"], a.get("deadline_job_id"), a.get("motivo_encerramento"))
            for a in attempts
            if a.get("status") in {"APROVADA", "ENCERRADA", "CONCLUIDA_MANUALMENTE"}
        ),
    ]
    return hashlib.sha256(
        json.dumps(identity, default=str, ensure_ascii=False).encode()
    ).hexdigest()


def select_scene(content, files, *, check=assert_scene_access):
    """Path alone cannot prove an old scene was not overwritten. Require archived hash."""
    scene = content["plugin_info"].get("SceneFile") or content.get("metadata", {}).get(
        "primary_scene", ""
    )
    if not scene:
        raise ValueError(
            "Aguardando seleção do MAX: snapshot sem SceneFile comprovado."
        )
    path = nas_scene_path(scene)
    matches = []
    for file in files:
        try:
            if ntpath.normcase(nas_scene_path(file["caminho"])) == ntpath.normcase(
                path
            ):
                matches.append(file)
        except ValueError:
            continue
    if len(matches) != 1:
        raise ValueError(
            "Aguardando seleção do MAX: arquivo registrado ausente ou ambíguo."
        )
    archived = [
        a
        for a in content.get("auxiliaries", [])
        if a.get("name", "").casefold() == ntpath.basename(path).casefold()
    ]
    scene_evidence = content.get("scene_evidence") or {}
    if scene_evidence.get("path") and ntpath.normcase(
        nas_scene_path(scene_evidence["path"])
    ) == ntpath.normcase(path):
        archived = [scene_evidence.get("fingerprint") or {}]
    if len(archived) != 1 or not archived[0].get("sha256"):
        raise ValueError(
            "Aguardando seleção do MAX: não há hash histórico que descarte sobrescrita da cena."
        )
    actual = check(path)
    if (
        actual["sha256"] != archived[0]["sha256"]
        or actual["size"] != archived[0]["size"]
    ):
        raise ValueError(
            "Aguardando seleção do MAX: a cena difere do arquivo preservado na aprovação."
        )
    return matches[0]["id"], {
        "path": path,
        "fingerprint": actual,
        "snapshot_scene_sha256": archived[0]["sha256"],
    }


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
        AND o.status_obra=0 AND COALESCE(e.arquivada,0)=0 AND COALESCE(e.em_hold,0)=0
        AND LOWER(COALESCE(e.status,'')) NOT LIKE 'cancel%%' LIMIT 1""",
        (request["imagem_id"],),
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

    def tick(self):
        if os.getenv("DEADLINE_EF_AUTO_ENABLED", "0") != "1":
            return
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
        try:
            if not reader.rows(
                "SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='render_ef_preparacoes'"
            ):
                return
            locked = bool(
                reader.rows("SELECT GET_LOCK('flow_ef_automatic',0) acquired")[0][
                    "acquired"
                ]
            )
            if not locked:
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
                return
            for item in rows:
                self.after = (item["entrega_id"], item["item_id"])
                try:
                    self.analyze(db, reader, item, owner)
                except Exception:
                    self.worker.logger.exception(
                        "EF image preparation failed",
                        extra={"delivery_item": item["item_id"]},
                    )
        finally:
            if locked:
                try:
                    reader.rows("SELECT RELEASE_LOCK('flow_ef_automatic')")
                except Exception:
                    pass
            db.close()

    def invalidate(self, reader, eligible, params):
        valid = reader.rows("SELECT ei.imagem_id " + eligible, params)
        ids = {r["imagem_id"] for r in valid}
        active = reader.rows(
            "SELECT p.*,r.confirmado_em,r.submissao_iniciada_em,r.novo_job_id FROM render_ef_preparacoes p LEFT JOIN render_ef_solicitacoes r ON r.id=p.solicitacao_id WHERE p.estado NOT IN ('INVALIDADO','CANCELADO','DISPENSADO')"
        )
        for p in active:
            if (
                p["imagem_id"] in ids
                or p["confirmado_em"]
                or p["submissao_iniciada_em"]
                or p["novo_job_id"]
            ):
                continue
            with reader.db.transaction() as c:
                c.execute(
                    "UPDATE render_ef_preparacoes SET estado='INVALIDADO',mensagem='Sem vínculo com entrega EF elegível.' WHERE id=%s",
                    (p["id"],),
                )
                c.execute(
                    "UPDATE render_ef_solicitacoes SET status='CANCELADO',mensagem='Entrega removida, arquivada ou cancelada.' WHERE id=%s AND confirmado_em IS NULL AND novo_job_id IS NULL AND submissao_iniciada_em IS NULL",
                    (p["solicitacao_id"],),
                )

    def analyze(self, db, reader, item, owner):
        data = delivery_dataset(reader, item["entrega_id"])
        image = next(
            (i for i in data["images"] if i["entrega_item_id"] == item["item_id"]), None
        )
        if not image:
            return
        groups = {
            k: [r for r in data[k] if r["imagem_id"] == image["imagem_id"]]
            for k in ("renders", "attempts", "snapshots", "requests")
        }
        identity = context_hash(image, groups["renders"], groups["attempts"])
        # New approval/name/stage invalidates only unapproved preparations, never running jobs.
        stale = [
            r
            for r in groups["requests"]
            if r.get("preparacao_origem") == "AUTOMATICA"
            and r.get("contexto_sha256") != identity
            and not r.get("confirmado_em")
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
                        "UPDATE render_ef_solicitacoes SET status='CANCELADO',mensagem='Contexto da aprovação mudou; preparação invalidada.' WHERE id=%s AND confirmado_em IS NULL AND novo_job_id IS NULL AND submissao_iniciada_em IS NULL AND status<>'PROCESSANDO'",
                        (r["id"],),
                    )
                    if c.rowcount:
                        r["status"] = "CANCELADO"
                        c.execute(
                            "UPDATE render_ef_preparacoes SET estado='INVALIDADO' WHERE solicitacao_id=%s",
                            (r["id"],),
                        )
        prior = reader.rows(
            "SELECT * FROM render_ef_preparacoes WHERE imagem_id=%s AND contexto_sha256=%s",
            (image["imagem_id"], identity),
        )
        if prior and not prior[0]["reprocessar"]:
            return
        result = classify_image(image, **groups)
        if result["decision"] in {"RESOLUCAO_ATENDIDA", "RENDER_EXISTENTE"}:
            # No production writes for dispensed images. Previous blocked contexts are hidden by API validity.
            if prior and prior[0]["reprocessar"]:
                with db.transaction() as c:
                    c.execute(
                        "UPDATE render_ef_preparacoes SET estado='DISPENSADO',reprocessar=0 WHERE id=%s",
                        (prior[0]["id"],),
                    )
            return
        result["technical_author"] = self.worker.settings.worker_id
        status, request_id = "IMPEDIMENTO", None
        scene, evidence = None, None
        if result["decision"] == "NECESSITA_RENDER":
            if owner is None:
                result["reason"] = (
                    "Colaborador Flow ativo não localizado de maneira inequívoca."
                )
            else:
                snapshot = next(
                    s for s in groups["snapshots"] if s["id"] == result["snapshot_id"]
                )
                files = reader.rows(
                    "SELECT al.* FROM arquivo_log al JOIN funcao_imagem fi ON fi.idfuncao_imagem=al.funcao_imagem_id WHERE fi.imagem_id=%s AND LOWER(al.nome_arquivo) LIKE '%%.max' AND al.status IN ('concluido','atualizado','finalizado','historico')",
                    (image["imagem_id"],),
                )
                try:
                    scene, evidence = select_scene(decode_snapshot(snapshot), files)
                except (ValueError, OSError, RuntimeError) as error:
                    result["reason"] = str(error)
                status = "EM_PREPARACAO" if scene else "AGUARDANDO_MAX"
        with db.transaction() as c:
            c.execute(
                "SELECT status_id FROM imagens_cliente_obra WHERE idimagens_cliente_obra=%s FOR UPDATE",
                (image["imagem_id"],),
            )
            current = c.fetchone()
            if not current or current["status_id"] != image["status_id"]:
                return
            c.execute(
                "SELECT * FROM render_alta WHERE imagem_id=%s", (image["imagem_id"],)
            )
            fresh_renders = list(c.fetchall())
            c.execute(
                "SELECT * FROM render_tentativas WHERE imagem_id=%s",
                (image["imagem_id"],),
            )
            if context_hash(image, fresh_renders, list(c.fetchall())) != identity:
                return
            c.execute(
                "SELECT id FROM render_ef_solicitacoes WHERE imagem_id=%s AND operacao_ativa_imagem IS NOT NULL FOR UPDATE",
                (image["imagem_id"],),
            )
            if c.fetchone():
                return
            c.execute(
                "UPDATE render_ef_preparacoes SET estado='INVALIDADO' WHERE imagem_id=%s AND contexto_sha256<>%s AND estado NOT IN ('CANCELADO','INVALIDADO')",
                (image["imagem_id"], identity),
            )
            # Only technical need creates a request; upstream blockers live solely in preparation registry.
            if status in {"EM_PREPARACAO", "AGUARDANDO_MAX"}:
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
                        json.dumps({"edge": 5000}),
                    ),
                )
                request_id = c.lastrowid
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
