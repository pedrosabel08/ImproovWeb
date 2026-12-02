"""Read-only EF classification. Never creates requests, attempts or Deadline jobs.

Shared by the read-only diagnostic CLI and the opt-in automatic preparation.
"""

from __future__ import annotations
import json
from collections import Counter

from deadline_approval import select_approved_attempt
from deadline_ef_rules import required_resolution, validate_output_identity
from deadline_ef_files import check_outputs
from deadline_snapshots import decode_snapshot, normalize

EXISTING_STATES = {
    "VINCULADA",
    "EM_ANDAMENTO",
    "EM_APROVACAO",
    "ERRO",
    "EXCLUSAO_PENDENTE",
}
TERMINAL_REQUESTS = {"CONCLUIDO", "CANCELADO", "ERRO"}


def classify_image(
    image, renders, attempts, snapshots, requests, *, file_check=check_outputs
):
    """Pure decision apart from injected read-only output validation."""
    result = {
        "imagem_id": image["imagem_id"],
        "entrega_item_id": image.get("entrega_item_id"),
        "imagem_nome": image["imagem_nome"],
        "decision": "IMPEDIMENTO",
        "warnings": [],
    }
    try:
        if str(image.get("nome_status", "")).strip().upper() != "EF":
            raise ValueError("A imagem não está mais em EF.")
        approved = [
            r for r in renders if r["status"] == "Aprovado" and not r.get("excluido_em")
        ]
        # EF completions may coexist with the approved source; explicit provenance wins.
        origin_ids = {
            r["render_origem_id"] for r in requests if r.get("origem_tentativa_id")
        }
        referenced = [r for r in approved if r["idrender_alta"] in origin_ids]
        if len(approved) != 1:
            if len(referenced) != 1:
                raise ValueError(
                    "Não há um único render aprovado de origem comprovada."
                )
            approved = referenced
        render = approved[0]
        attempt = select_approved_attempt(render, attempts)
        result.update(
            render_origem_id=render["idrender_alta"],
            tentativa_id=attempt["id"],
            deadline_job_id=attempt["deadline_job_id"],
            approval_evidence=(
                "PONTEIRO" if render.get("tentativa_aprovada_id") else "LEGADO_UNICO"
            ),
        )
        if not render.get("tentativa_aprovada_id"):
            result["warnings"].append(
                "Origem legada única; vínculo persistente ainda não regularizado."
            )
        rows = [
            s
            for s in snapshots
            if s["tentativa_id"] == attempt["id"]
            and s["deadline_job_id"] == attempt["deadline_job_id"]
            and s["imagem_id"] == image["imagem_id"]
        ]
        if len(rows) != 1:
            raise ValueError("Snapshot da tentativa aprovada ausente ou ambíguo.")
        row = rows[0]
        content = decode_snapshot(row)
        plugin = content["plugin_info"]
        values = normalize(content["job_info"], plugin, content["metadata"])
        if not values["RenderWidth"] or not values["RenderHeight"]:
            raise ValueError("Resolução original não comprovada no snapshot.")
        original = values["RenderWidth"], values["RenderHeight"]
        target = required_resolution(image["imagem_nome"], *original)
        result.update(
            snapshot_id=row["id"],
            original_resolution=original,
            required_resolution=target,
        )
        try:
            validate_output_identity(image, plugin.get("RenderOutput", ""))
        except ValueError as error:
            result["warnings"].append(str(error))

        active = [
            a
            for a in attempts
            if a["status_id"] == image["status_id"]
            and a.get("ativa")
            and a.get("deadline_job_id")
            and a["status"] in EXISTING_STATES
        ]
        reserved = [
            r
            for r in requests
            if r["status"] not in TERMINAL_REQUESTS
            or (
                r["status"] == "ERRO"
                and (r.get("novo_job_id") or r.get("submissao_iniciada_em"))
            )
        ]
        if active or reserved:
            matching = [
                r
                for r in requests
                if r.get("origem_tentativa_id") == attempt["id"]
                and r.get("render_origem_id") == render["idrender_alta"]
                and (
                    r.get("snapshot_id") == row["id"]
                    or (
                        not r.get("snapshot_id")
                        and not r.get("novo_job_id")
                        and r.get("origem_job_id") == attempt["deadline_job_id"]
                    )
                )
                and (
                    r in reserved
                    or any(a["deadline_job_id"] == r.get("novo_job_id") for a in active)
                )
            ]
            result.update(
                existing_attempt_ids=[a["id"] for a in active],
                existing_request_ids=[r["id"] for r in matching],
            )
            if not matching:
                raise ValueError(
                    "Render ou solicitação EF existente sem vínculo comprovado à mesma origem; não duplicar."
                )
            validate_output_identity(image, plugin.get("RenderOutput", ""))
            for request in matching:
                plan = json.loads(request.get("plano_json") or "{}")
                if (request.get("novo_job_id") or request["status"] == "PRONTO") and (
                    plan.get("width"),
                    plan.get("height"),
                ) != target:
                    raise ValueError(
                        "Render existente com resolução de plano divergente; revisar sem duplicar."
                    )
            result.update(
                decision="RENDER_EXISTENTE",
                reason="Preparação ou render EF já vinculado à mesma origem. Não duplicar.",
            )
            return result

        # New preparations may never inherit a foreign work/image name.
        validate_output_identity(image, plugin.get("RenderOutput", ""))
        # Check all original files at their recorded dimensions, not only snapshot settings.
        evidence = file_check(plugin, content["job_info"]["Frames"], original)
        result["files_checked"] = len(evidence)
        result["files"] = evidence
        if original == target:
            result.update(
                decision="RESOLUCAO_ATENDIDA",
                reason="Saída principal e elementos existentes conferidos na resolução necessária.",
            )
            return result

        # A completed EF may already satisfy the need although its source is smaller.
        completed = [
            r
            for r in requests
            if r.get("origem_tentativa_id") == attempt["id"]
            and r.get("snapshot_id") == row["id"]
            and r.get("novo_job_id")
            and r.get("render_ef_id")
        ]
        for request in completed:
            ef_render = next(
                (r for r in renders if r["idrender_alta"] == request["render_ef_id"]),
                None,
            )
            if (
                not ef_render
                or ef_render.get("excluido_em")
                or ef_render["status"] != "Aprovado"
            ):
                continue
            plan = json.loads(request.get("plano_json") or "{}")
            if (plan.get("width"), plan.get("height")) != target:
                continue
            ef_plugin = {
                **plan.get("outputs", {}),
                **{k: plugin[k] for k in ("Padding", "RemovePadding") if k in plugin},
            }
            validate_output_identity(image, ef_plugin.get("RenderOutput", ""))
            result["files"] = file_check(
                ef_plugin,
                plan.get("frames") or content["job_info"]["Frames"],
                target,
                required=plan.get("required_outputs"),
            )
            result["files_checked"] = len(result["files"])
            result.update(
                decision="RESOLUCAO_ATENDIDA",
                reason="Render EF aprovado, da mesma origem e com arquivos reais conferidos.",
            )
            return result
        unresolved = [
            r
            for r in renders
            if r.get("status_id") == image["status_id"]
            and not r.get("excluido_em")
            and r["status"] not in {"Aprovado", "Reprovado"}
        ]
        if unresolved:
            raise ValueError(
                "Registro EF existente sem conclusão ou vínculo seguro. Revisar antes de solicitar outro render."
            )
        if row["estado"] != "CAPTURADO":
            raise ValueError(
                "Snapshot incompleto; configuração indispensável requer revisão."
            )
        for key in ("Plugin", "Pool", "Group", "Priority", "Frames", "ChunkSize"):
            if content["job_info"].get(key) in (None, ""):
                raise ValueError("Snapshot sem parâmetro indispensável: " + key)
        if (
            content["job_info"]["Plugin"].casefold() != "3dsmax"
            or str(plugin.get("Version")) != "2024"
        ):
            raise ValueError("Snapshot sem configuração 3ds Max 2024 compatível.")
        result.update(
            decision="NECESSITA_RENDER",
            reason="Origem comprovada e arquivos existentes abaixo da resolução EF. Nenhuma preparação criada.",
        )
    except Exception as error:
        result.update(decision="IMPEDIMENTO", reason=str(error))
    return result


def classify_delivery(dataset, *, file_check=check_outputs):
    results = []
    for image in dataset["images"]:
        image_id = image["imagem_id"]
        rows = {
            key: [r for r in dataset[key] if r["imagem_id"] == image_id]
            for key in ("renders", "attempts", "snapshots", "requests")
        }
        results.append(classify_image(image, **rows, file_check=file_check))
    return {
        "delivery": dataset["delivery"],
        "read_only": True,
        "summary": dict(Counter(r["decision"] for r in results)),
        "images": results,
    }
