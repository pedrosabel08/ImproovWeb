"""Transactional outbox only: no NAS writes and no second submitter."""

import json


def enqueue(cursor, request, context, plan, render_id):
    payload = {
        "render_id": render_id,
        "imagem_id": request["imagem_id"],
        "status_id": context["status_id"],
        "job_id": request["novo_job_id"],
        "automatic": request.get("preparacao_origem") == "AUTOMATICA",
        "owner": request.get("responsavel_ef_id"),
        "actor": request.get("confirmado_por") or request.get("criado_por"),
        "source": plan.get("scene_path"),
        "fingerprint": plan.get("scene_fingerprint"),
        "source_log_id": request.get("arquivo_log_id"),
    }
    cursor.execute(
        "INSERT INTO render_ef_complementos (solicitacao_id,payload_json) VALUES (%s,%s) "
        "ON DUPLICATE KEY UPDATE solicitacao_id=VALUES(solicitacao_id)",
        (request["id"], json.dumps(payload, ensure_ascii=False)),
    )


def require_schema(db):
    with db.transaction() as cursor:
        cursor.execute("SELECT 1 FROM render_ef_complementos LIMIT 0")
