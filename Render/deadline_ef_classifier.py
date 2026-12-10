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
from deadline_ef_identity import (
    IdentityError,
    latest_max,
    current_renders,
    select_approved_render,
    verify_scene,
)

EXISTING_STATES = {
    "VINCULADA",
    "EM_ANDAMENTO",
    "EM_APROVACAO",
    "ERRO",
    "EXCLUSAO_PENDENTE",
}
TERMINAL_REQUESTS = {"CONCLUIDO", "CANCELADO", "ERRO"}


def classify_image(
    image,
    renders,
    attempts,
    snapshots,
    requests,
    *,
    files=None,
    file_check=check_outputs,
    scene_check=None,
    captures=None,
    manual=False,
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
        if str(image.get("tipo_imagem", "")).strip().casefold() == "planta humanizada":
            result.update(
                decision="NAO_APLICAVEL",
                reason="Planta Humanizada não utiliza a preparação automática.",
            )
            return result
        if not manual and str(image.get("nome_status", "")).strip().upper() != "EF":
            raise ValueError("A imagem não está mais em EF.")
        render = select_approved_render(renders, attempts, requests)
        result["revision"] = render.get("stage_name")
        try:
            attempt = select_approved_attempt(render, attempts)
        except RuntimeError as error:
            bound = [
                a
                for a in attempts
                if a["render_id"] == render["idrender_alta"]
                and a["imagem_id"] == render["imagem_id"]
                and a.get("deadline_job_id")
                and (
                    a.get("status") == "APROVADA"
                    or a.get("motivo_encerramento") == "APROVADA_NO_FLOW"
                )
                and (
                    not render.get("deadline_job_id")
                    or a["deadline_job_id"] == render["deadline_job_id"]
                )
            ]
            code = (
                "APROVACAO_INCONSISTENTE"
                if render.get("tentativa_aprovada_id")
                else (
                    "AMBIGUIDADE_TENTATIVAS_APROVADAS"
                    if len(bound) > 1
                    else "TENTATIVA_APROVADA_NAO_LOCALIZADA"
                )
            )
            raise IdentityError(code, str(error)) from error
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
        # Reconcile actual EF work before requiring configuration of the smaller
        # original. A missing original snapshot cannot keep obsolete blockers alive.
        from deadline_ef_lifecycle import equivalent_render

        existing = equivalent_render(
            image,
            render,
            attempt,
            renders,
            attempts,
            snapshots,
            requests,
            files,
            file_check,
            scene_check,
        )
        if existing:
            result.update(existing)
            return result
        rows = [
            s
            for s in snapshots
            if s["tentativa_id"] == attempt["id"]
            and s["deadline_job_id"] == attempt["deadline_job_id"]
            and s["imagem_id"] == image["imagem_id"]
        ]
        capture = next(
            (
                c
                for c in (captures or [])
                if c["tentativa_id"] == attempt["id"]
                and c["deadline_job_id"] == attempt["deadline_job_id"]
            ),
            None,
        )
        if capture:
            result["capture"] = {
                k: str(capture.get(k) or "") if k == "disponivel_em" else capture.get(k)
                for k in ("estado", "tentativas", "ultimo_erro", "disponivel_em")
            }
        if len(rows) > 1:
            raise IdentityError(
                "SNAPSHOT_AMBIGUO",
                "Mais de um snapshot corresponde à tentativa aprovada.",
            )
        if not rows:
            code, reason = (
                "SNAPSHOT_INDISPONIVEL",
                "Não há snapshot da tentativa aprovada nem captura registrada.",
            )
            if capture and capture["estado"] in {"PENDENTE", "CAPTURANDO"}:
                code, reason = (
                    "CAPTURA_PENDENTE",
                    "Captura das configurações originais em andamento.",
                )
            elif capture and capture["estado"] == "ERRO":
                code, reason = (
                    "CAPTURA_ERRO",
                    capture.get("ultimo_erro") or "A captura das configurações falhou.",
                )
            elif capture and capture["estado"] == "CONCLUIDO":
                code, reason = (
                    "SNAPSHOT_INSUFICIENTE",
                    "Captura concluída sem snapshot correspondente à origem aprovada.",
                )
            raise IdentityError(
                code,
                reason,
            )
        row = rows[0]
        result["snapshot_id"] = row["id"]
        try:
            content = decode_snapshot(row)
        except Exception as error:
            raise IdentityError("SNAPSHOT_INSUFICIENTE", str(error)) from error
        plugin = content["plugin_info"]
        values = normalize(content["job_info"], plugin, content["metadata"])
        if not values["RenderWidth"] or not values["RenderHeight"]:
            raise IdentityError(
                "SNAPSHOT_INSUFICIENTE",
                "Resolução original não comprovada no snapshot.",
            )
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

        # Reusing approved outputs does not require reproducing their scene.
        if original == target:
            validate_output_identity(image, plugin.get("RenderOutput", ""))
            try:
                evidence = file_check(plugin, content["job_info"]["Frames"], original)
            except Exception as error:
                raise IdentityError("ARQUIVOS_RENDER_INVALIDOS", str(error)) from error
            result.update(
                decision="RESOLUCAO_ATENDIDA",
                files=evidence,
                files_checked=len(evidence),
                scene_validation="NAO_NECESSARIA",
                reason="Saída principal e elementos aprovados conferidos na resolução necessária. Reprodução da cena dispensada.",
            )
            return result

        # A completed approved EF may satisfy the need even if its smaller source
        # files or MAX are no longer available. Validate the final files directly.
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
            # An approved render alone cannot prove which of its attempts produced
            # the final files. Keep the same authoritative approval rules.
            ef_attempt = select_approved_attempt(ef_render, attempts)
            if ef_attempt["deadline_job_id"] != request["novo_job_id"]:
                continue
            plan = json.loads(request.get("plano_json") or "{}")
            if (plan.get("width"), plan.get("height")) != target:
                continue
            ef_plugin = {
                **plan.get("outputs", {}),
                **{k: plugin[k] for k in ("Padding", "RemovePadding") if k in plugin},
            }
            validate_output_identity(image, ef_plugin.get("RenderOutput", ""))
            try:
                evidence = file_check(
                    ef_plugin,
                    plan.get("frames") or content["job_info"]["Frames"],
                    target,
                    required=plan.get("required_outputs"),
                )
            except Exception as error:
                raise IdentityError("ARQUIVOS_RENDER_INVALIDOS", str(error)) from error
            result.update(
                decision="RESOLUCAO_ATENDIDA",
                files=evidence,
                files_checked=len(evidence),
                scene_validation="NAO_NECESSARIA",
                reason="Render EF aprovado, da mesma origem e com arquivos reais conferidos.",
            )
            return result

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
        try:
            evidence = file_check(plugin, content["job_info"]["Frames"], original)
        except Exception as error:
            raise IdentityError("ARQUIVOS_RENDER_INVALIDOS", str(error)) from error
        result["files_checked"] = len(evidence)
        result["files"] = evidence
        unresolved = [
            r
            for r in renders
            if r.get("status_id") == image["status_id"]
            and r.get("finalidade", "PRODUCAO") != "ALTA_MANUAL"
            and not r.get("excluido_em")
            and r["status"] not in {"Aprovado", "Reprovado"}
        ]
        if unresolved:
            raise ValueError(
                "Registro EF existente sem conclusão ou vínculo seguro. Revisar antes de solicitar outro render."
            )
        # Only a new render requires an accessible, historically matching MAX.
        if files is not None:
            latest = latest_max(files)
            result["latest_max"] = {
                k: latest.get(k) for k in ("id", "nome_arquivo", "caminho", "funcao_id")
            }
            result["latest_max"]["criado_em"] = str(latest.get("criado_em") or "")
            if render["idrender_alta"] not in {
                r["idrender_alta"] for r in current_renders(renders, latest)
            }:
                raise IdentityError(
                    "MAX_DIVERGENTE",
                    "O último MAX não pertence à revisão aprovada identificada.",
                )
            result["approved_scene"] = plugin.get("SceneFile") or content.get(
                "metadata", {}
            ).get("primary_scene")
            result["scene_evidence"] = verify_scene(content, latest, check=scene_check)
            result["max_correspondence"] = "HASH_HISTORICO_CONFERIDO"
        if row["estado"] != "CAPTURADO":
            raise IdentityError(
                "SNAPSHOT_INSUFICIENTE",
                "Snapshot incompleto; configuração indispensável requer revisão.",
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
        code = getattr(error, "code", "CONFIGURACAO_INCONSISTENTE")
        if isinstance(error, FileNotFoundError) or isinstance(
            error.__cause__, FileNotFoundError
        ):
            code = "MAX_NAO_LOCALIZADO"
        elif isinstance(error, PermissionError) or isinstance(
            error.__cause__, PermissionError
        ):
            code = "MAX_INACESSIVEL"
        result.update(
            decision="IMPEDIMENTO",
            reason=str(error),
            blocker_code=code,
            manual_max_allowed=getattr(error, "manual_scene_required", False),
        )
    return result


def classify_delivery(dataset, *, file_check=check_outputs):
    results = []
    for image in dataset["images"]:
        image_id = image["imagem_id"]
        rows = {
            key: [r for r in dataset[key] if r["imagem_id"] == image_id]
            for key in ("renders", "attempts", "snapshots", "requests")
        }
        if "files" in dataset:
            rows["files"] = [f for f in dataset["files"] if f["imagem_id"] == image_id]
        rows["captures"] = [
            c for c in dataset.get("captures", []) if c["imagem_id"] == image_id
        ]
        results.append(classify_image(image, **rows, file_check=file_check))
    return {
        "delivery": dataset["delivery"],
        "read_only": True,
        "summary": dict(Counter(r["decision"] for r in results)),
        "images": results,
    }
