"""Small shared lifecycle policies. No writes or Deadline commands in classifiers."""

import hashlib
import json
from datetime import datetime

from deadline_approval import select_approved_attempt
from deadline_ef_identity import (
    approved_version_renders,
    latest_max,
    current_renders,
    revision,
    select_approved_render,
)
from deadline_ef_rules import required_resolution, validate_output_identity
from deadline_snapshots import decode_snapshot, normalize


def digest(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, default=str, ensure_ascii=False).encode()
    ).hexdigest()


def version_hash(renders, attempts):
    """Business version only: snapshot recovery, filenames and progress are not revisions."""
    try:
        approved = approved_version_renders(renders)
    except ValueError:
        approved = []
    identity = []
    for render in approved:
        try:
            ids = [select_approved_attempt(render, attempts)["id"]]
        except RuntimeError:
            ids = sorted(
                a["id"]
                for a in attempts
                if a["render_id"] == render["idrender_alta"]
                and (
                    a.get("status") == "APROVADA"
                    or a.get("motivo_encerramento") == "APROVADA_NO_FLOW"
                )
            )
        identity.append((render["idrender_alta"], render.get("stage_name"), ids))
    return digest(sorted(identity))


def dependency_hash(groups, image, owner):
    return digest(
        {
            "policy": 2,
            "owner": owner,
            "image": image,
            "snapshots": [
                {
                    k: r.get(k)
                    for k in ("id", "estado", "conteudo_sha256", "tentativa_id")
                }
                for r in groups["snapshots"]
            ],
            "captures": [
                {
                    k: r.get(k)
                    for k in ("deadline_job_id", "estado", "tentativas", "ultimo_erro")
                }
                for r in groups.get("captures", [])
            ],
            "requests": [
                {
                    k: r.get(k)
                    for k in ("id", "status", "novo_job_id", "origem_tentativa_id")
                }
                for r in groups["requests"]
            ],
            "attempts": [
                {k: r.get(k) for k in ("id", "status", "ativa", "motivo_encerramento")}
                for r in groups["attempts"]
            ],
        }
    )


def needs_analysis(prior, dependencies, now=None):
    if (
        not prior
        or prior.get("reprocessar")
        or prior.get("estado") in {"INVALIDADO", "CANCELADO"}
    ):
        return True
    if prior.get("dependencias_sha256") != dependencies:
        return True
    due = prior.get("reavaliar_em")
    return bool(due and due <= (now or datetime.now()))


def validate_current_source(cursor, request):
    """Re-read the current business revision under the submission image lock."""
    cursor.execute(
        "SELECT i.*,i.idimagens_cliente_obra imagem_id,o.nomenclatura,o.status_obra FROM imagens_cliente_obra i JOIN obra o ON o.idobra=i.obra_id WHERE i.idimagens_cliente_obra=%s FOR UPDATE",
        (request["imagem_id"],),
    )
    image = cursor.fetchone()
    cursor.execute(
        "SELECT r.*,s.nome_status stage_name FROM render_alta r LEFT JOIN status_imagem s ON s.idstatus=r.status_id WHERE r.imagem_id=%s",
        (request["imagem_id"],),
    )
    renders = list(cursor.fetchall())
    cursor.execute(
        "SELECT * FROM render_tentativas WHERE imagem_id=%s", (request["imagem_id"],)
    )
    attempts = list(cursor.fetchall())
    cursor.execute(
        "SELECT * FROM render_ef_solicitacoes WHERE imagem_id=%s",
        (request["imagem_id"],),
    )
    approved = select_approved_render(renders, attempts, list(cursor.fetchall()))
    if approved["idrender_alta"] != request["render_origem_id"]:
        raise RuntimeError(
            "A revisão aprovada vigente mudou ou está ambígua. Prepare e autorize novamente."
        )
    if select_approved_attempt(approved, attempts)["id"] != request.get(
        "origem_tentativa_id"
    ):
        raise RuntimeError("A tentativa aprovada mudou. Prepare e autorize novamente.")
    cursor.execute(
        "SELECT al.*,fi.funcao_id FROM arquivo_log al JOIN funcao_imagem fi ON fi.idfuncao_imagem=al.funcao_imagem_id WHERE fi.imagem_id=%s",
        (request["imagem_id"],),
    )
    files = list(cursor.fetchall())
    if latest_max(files)["id"] != request.get("arquivo_log_id"):
        raise RuntimeError(
            "O MAX final vigente foi substituído. Prepare e autorize novamente."
        )
    if request.get("preparacao_origem") == "MANUAL_ALTA":
        from deadline_ef_automatic import context_hash

        image["preparacao_origem"] = "MANUAL_ALTA"
        image["etapa_solicitada_id"] = request.get("etapa_solicitada_id") or image["status_id"]
        if int(image.get("status_obra") or 0) != 0 or str(image.get("tipo_imagem") or "").strip().casefold() == "planta humanizada":
            raise RuntimeError("A obra ou o tipo da imagem não permite esta preparação.")
        if context_hash(image, renders, attempts, files) != request.get("contexto_sha256"):
            raise RuntimeError("O contexto da solicitação manual mudou. Prepare e autorize novamente.")
        cursor.execute("SELECT estado FROM render_ef_preparacoes WHERE solicitacao_id=%s AND preparacao_origem='MANUAL_ALTA'", (request["id"],))
        preparations = list(cursor.fetchall())
        if not preparations or any(p["estado"] in {"DESCARTADO", "INVALIDADO", "CANCELADO", "DISPENSADO", "NAO_APLICAVEL", "RENDER_EXISTENTE"} for p in preparations):
            raise RuntimeError("Preparação manual encerrada; autorização não é mais válida.")
    if request.get("preparacao_origem") == "AUTOMATICA":
        from deadline_ef_automatic import context_hash, validate_delivery_context

        validate_delivery_context(cursor, request)
        image.update(
            entrega_id=request.get("entrega_id"),
            entrega_item_id=request.get("entrega_item_id"),
        )
        if context_hash(image, renders, attempts, files) != request.get(
            "contexto_sha256"
        ):
            raise RuntimeError(
                "O contexto autorizado mudou. Prepare e autorize novamente."
            )
        cursor.execute(
            "SELECT estado FROM render_ef_preparacoes WHERE solicitacao_id=%s",
            (request["id"],),
        )
        if any(
            p["estado"]
            in {
                "DESCARTADO",
                "INVALIDADO",
                "CANCELADO",
                "DISPENSADO",
                "NAO_APLICAVEL",
                "RENDER_EXISTENTE",
            }
            for p in cursor.fetchall()
        ):
            raise RuntimeError("Preparação encerrada; autorização não é mais válida.")


def equivalent_render(
    image,
    source,
    approved,
    renders,
    attempts,
    snapshots,
    requests,
    files,
    file_check,
    scene_check,
):
    for request in requests:
        if request.get("origem_tentativa_id") != approved["id"] or not request.get(
            "novo_job_id"
        ):
            continue
        bound = next(
            (
                a
                for a in attempts
                if a.get("deadline_job_id") == request["novo_job_id"]
                and a["render_id"] == request.get("render_ef_id")
                and a["imagem_id"] == image["imagem_id"]
            ),
            None,
        )
        if bound and bound.get("status") in {
            "VINCULADA",
            "EM_ANDAMENTO",
            "EM_APROVACAO",
        }:
            try:
                plan = json.loads(request.get("plano_json") or "{}")
                original = plan.get("old_width"), plan.get("old_height")
                if not all(original) or tuple(
                    required_resolution(image["imagem_nome"], *original)
                ) != (plan.get("width"), plan.get("height")):
                    continue
                validate_output_identity(
                    image, plan.get("outputs", {}).get("RenderOutput", "")
                )
            except (ValueError, TypeError):
                continue
            return dict(
                decision="RENDER_EXISTENTE",
                reason="Render EF equivalente enviado; acompanhe na Gestão de Renders.",
                equivalent_attempt_id=bound["id"],
            )
        # Approved closed attempts are checked physically below, including legacy sends.
    if not files:
        return None
    try:
        latest = latest_max(files)
        if source["idrender_alta"] not in {
            r["idrender_alta"] for r in current_renders(renders, latest)
        }:
            return None
    except ValueError:
        return None
    for render in renders:
        if render.get("stage_name", "").upper() != "EF" or render.get("excluido_em") or render.get("finalidade") == "ALTA_MANUAL":
            continue
        try:
            if render["status"] == "Aprovado":
                attempt = select_approved_attempt(render, attempts)
                completed = True
            else:
                active = [
                    a
                    for a in attempts
                    if a["render_id"] == render["idrender_alta"]
                    and a.get("ativa")
                    and a.get("status") in {"VINCULADA", "EM_ANDAMENTO", "EM_APROVACAO"}
                    and a.get("deadline_job_id") == render.get("deadline_job_id")
                ]
                if (
                    len(active) != 1
                    or render.get("has_error")
                    or render["status"] == "Reprovado"
                ):
                    continue
                attempt, completed = active[0], False
            # A historical EF preceding the current source approval cannot satisfy it.
            source_time = approved.get("encerrado_em") or approved.get("vinculado_em")
            ef_time = attempt.get("vinculado_em")
            if not source_time or not ef_time or str(ef_time) < str(source_time):
                continue
            rows = [
                s
                for s in snapshots
                if s["tentativa_id"] == attempt["id"]
                and s["deadline_job_id"] == attempt["deadline_job_id"]
                and s["imagem_id"] == image["imagem_id"]
            ]
            if len(rows) != 1:
                continue
            content = decode_snapshot(rows[0])
            # Traditional work has no request provenance. It must prove image,
            # revision, current upload identity AND chronology, plus effective state.
            # A traditional EF may legitimately change render settings in the MAX;
            # this closes preparation only, it never authorizes replay of that scene.
            import ntpath

            scene = content["plugin_info"].get("SceneFile") or content.get(
                "metadata", {}
            ).get("primary_scene", "")
            if not revision(source.get("stage_name")) or revision(scene) != revision(
                source.get("stage_name")
            ):
                continue
            if (
                ntpath.basename(scene).casefold()
                != str(latest["nome_arquivo"]).casefold()
            ):
                continue
            if not latest.get("criado_em") or str(latest["criado_em"]) > str(ef_time):
                continue
            values = normalize(
                content["job_info"], content["plugin_info"], content["metadata"]
            )
            original = values["RenderWidth"], values["RenderHeight"]
            if (
                not all(original)
                or required_resolution(image["imagem_nome"], *original) != original
            ):
                continue
            validate_output_identity(
                image, content["plugin_info"].get("RenderOutput", "")
            )
            evidence = (
                file_check(
                    content["plugin_info"], content["job_info"]["Frames"], original
                )
                if completed
                else []
            )
            return dict(
                decision="RESOLUCAO_ATENDIDA" if completed else "RENDER_EXISTENTE",
                reason="Render EF tradicional da versão vigente identificado; acompanhe na Gestão de Renders.",
                equivalent_render_id=render["idrender_alta"],
                equivalent_attempt_id=attempt["id"],
                required_resolution=original,
                files=evidence,
                files_checked=len(evidence),
                equivalence_evidence={
                    "revision": revision(scene),
                    "arquivo_log_id": latest["id"],
                    "snapshot_id": rows[0]["id"],
                    "completed": completed,
                },
            )
        except (ValueError, RuntimeError, OSError, KeyError):
            continue  # Lack of proof is not permission to retire a preparation.
    return None
