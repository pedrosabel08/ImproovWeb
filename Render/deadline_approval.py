"""Approved identity: authoritative pointer or one proven legacy candidate. No date fallback."""

from __future__ import annotations


def select_approved_attempt(render, attempts, expected_id=None):
    if render.get("status") != "Aprovado" or render.get("excluido_em"):
        raise RuntimeError(
            "O render de origem precisa permanecer aprovado e disponível."
        )
    bound = [
        a
        for a in attempts
        if a["render_id"] == render["idrender_alta"]
        and a["imagem_id"] == render["imagem_id"]
    ]
    pointer = render.get("tentativa_aprovada_id")
    if pointer is not None:
        candidates = [a for a in bound if a["id"] == pointer]
    else:
        job = render.get("deadline_job_id")
        candidates = [
            a
            for a in bound
            if a.get("deadline_job_id")
            and (
                a.get("status") == "APROVADA"
                or a.get("motivo_encerramento") == "APROVADA_NO_FLOW"
            )
            and (not job or a["deadline_job_id"] == job)
        ]
    if len(candidates) != 1:
        raise RuntimeError(
            "Não há uma única tentativa vinculada ao render aprovado. A configuração não será escolhida pela data."
        )
    attempt = candidates[0]
    if not attempt.get("deadline_job_id") or not (
        attempt.get("status") == "APROVADA"
        or attempt.get("motivo_encerramento") == "APROVADA_NO_FLOW"
    ):
        raise RuntimeError(
            "A tentativa aprovada vigente não possui configuração de Job comprovada."
        )
    if expected_id is not None and int(expected_id) != int(attempt["id"]):
        raise RuntimeError("A tentativa aprovada mudou. Prepare e confira novamente.")
    return attempt


def load_approved_attempt(db, request):
    with db.transaction() as cursor:
        cursor.execute(
            "SELECT * FROM render_alta WHERE idrender_alta=%s AND imagem_id=%s",
            (request["render_origem_id"], request["imagem_id"]),
        )
        render = cursor.fetchone()
        if not render:
            raise RuntimeError("Render de origem indisponível.")
        cursor.execute(
            "SELECT * FROM render_tentativas WHERE render_id=%s AND imagem_id=%s",
            (request["render_origem_id"], request["imagem_id"]),
        )
        attempts = list(cursor.fetchall())
    return select_approved_attempt(render, attempts, request.get("origem_tentativa_id"))
