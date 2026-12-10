"""Current final scene and approved revision, without selecting approval by date."""

import ntpath
import re


class IdentityError(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def revision(value):
    found = re.findall(
        r"(?:^|[^A-Z0-9])(R\d{2,}|P\d{2,})(?=$|[^A-Z0-9])", str(value).upper()
    )
    return found[-1] if found else None


def latest_max(files):
    valid = [
        f
        for f in files
        if f.get("funcao_id") in (4, 6, 9)
        and f.get("status") in ("concluido", "atualizado", "finalizado")
        and str(f.get("nome_arquivo", "")).lower().endswith(".max")
        and f.get("tipo") == "IMG"
        and f.get("caminho")
    ]
    if not valid:
        raise IdentityError(
            "MAX_NAO_LOCALIZADO",
            "Arquivo MAX final válido não localizado no arquivo_log.",
        )
    return max(valid, key=lambda f: (str(f.get("criado_em") or ""), int(f["id"])))


def current_renders(renders, latest=None):
    approved = [
        r for r in renders if r["status"] == "Aprovado" and not r.get("excluido_em")
        and r.get("finalidade", "PRODUCAO") != "ALTA_MANUAL"
    ]
    if latest:
        stage = revision(latest["nome_arquivo"])
        if stage:
            approved_stages = [
                r.get("stage_name", "").upper()
                for r in approved
                if re.fullmatch(r"R\d{2,}", r.get("stage_name", "").upper())
            ]
            if (
                stage.startswith("R")
                and approved_stages
                and max(int(s[1:]) for s in approved_stages) > int(stage[1:])
            ):
                raise IdentityError(
                    "MAX_DIVERGENTE",
                    "O último MAX registrado pertence a uma revisão anterior à aprovação atual.",
                )
            # Missing or conflicting revision evidence must not silently choose old work.
            approved = [r for r in approved if r.get("stage_name", "").upper() == stage]
    if not approved:
        raise IdentityError(
            "RENDER_APROVADO_NAO_LOCALIZADO",
            (
                "Render aprovado da revisão do último MAX não localizado."
                if latest
                else "Render aprovado disponível não localizado para a imagem."
            ),
        )
    return approved


def approved_version_renders(renders):
    """Identify approval from Flow stages, independently of available scene files."""
    approved = current_renders(renders)
    revisions = [(r, revision(r.get("stage_name", ""))) for r in approved]
    versioned = [(r, s) for r, s in revisions if s]
    if versioned:
        current = max((s[0] == "R", int(s[1:])) for _, s in versioned)
        return [r for r, s in versioned if (s[0] == "R", int(s[1:])) == current]
    # Unknown legacy stages remain ambiguous; dates/IDs never prove approval.
    return approved


def select_approved_render(renders, attempts, requests):
    """Provenance may disambiguate only a request bound to the actual approval."""
    from deadline_approval import select_approved_attempt

    approved = approved_version_renders(renders)
    if len(approved) == 1:
        return approved[0]
    referenced = []
    for render in approved:
        try:
            attempt = select_approved_attempt(render, attempts)
        except RuntimeError:
            continue
        if any(
            r.get("render_origem_id") == render["idrender_alta"]
            and r.get("origem_tentativa_id") == attempt["id"]
            and r.get("status") not in {"CANCELADO", "ERRO"}
            for r in requests
        ):
            referenced.append(render)
    if len(referenced) != 1:
        raise IdentityError(
            "AMBIGUIDADE_VERSAO_APROVADA",
            "Há múltiplos renders aprovados da mesma revisão; a origem exige conferência.",
        )
    return referenced[0]


def scene_reference(content, latest):
    scene = content["plugin_info"].get("SceneFile") or content.get("metadata", {}).get(
        "primary_scene"
    )
    if not scene:
        raise IdentityError(
            "SNAPSHOT_INSUFICIENTE",
            "Snapshot sem identificação da cena utilizada na aprovação.",
        )
    # Flow renames uploads using its stage. The contributor's R08 can legitimately
    # become R03 on Flow; neither equal nor different basenames prove provenance.
    if not str(scene).lower().endswith(".max"):
        raise IdentityError(
            "SNAPSHOT_INSUFICIENTE", "Snapshot sem referência MAX válida."
        )
    return scene


def verify_scene(content, latest, check=None):
    from deadline_scene import nas_scene_path, assert_scene_access

    scene = scene_reference(content, latest)
    path = nas_scene_path(latest["caminho"])
    actual = (check or assert_scene_access)(path)
    saved = content.get("scene_evidence") or {}
    source = (
        scene
        if ntpath.dirname(scene)
        else ntpath.join(content.get("metadata", {}).get("auxiliary_path", ""), scene)
    )
    if saved.get("path") and ntpath.normcase(
        ntpath.normpath(saved["path"])
    ) == ntpath.normcase(ntpath.normpath(source)):
        proofs = [saved.get("fingerprint") or {}]
    elif (
        saved.get("path")
        and ntpath.dirname(scene)
        and ntpath.normcase(nas_scene_path(saved["path"]))
        == ntpath.normcase(nas_scene_path(scene))
    ):
        proofs = [saved.get("fingerprint") or {}]
    else:
        proofs = [
            a
            for a in content.get("auxiliaries", [])
            if a.get("name", "").casefold() == ntpath.basename(scene).casefold()
        ]
    if len(proofs) != 1 or not proofs[0].get("sha256") or proofs[0].get("size") is None:
        # A retained job auxiliary can disprove equivalence today. It cannot replace
        # historical snapshot proof to authorize an automatic submission if equal.
        meta = content.get("metadata", {})
        auxiliary_root = meta.get("auxiliary_path", "")
        primary = meta.get("primary_scene", "")
        job = content.get("job_id", "")
        if (
            re.fullmatch(r"[a-fA-F0-9]{24}", str(job))
            and meta.get("job_id") == job
            and auxiliary_root.startswith("\\\\")
            and ntpath.basename(ntpath.normpath(auxiliary_root)) == job
            and ntpath.basename(primary) == primary
            and primary.lower().endswith(".max")
            and not any(
                p in (".", "..") for p in auxiliary_root.replace("/", "\\").split("\\")
            )
        ):
            from deadline_scene import fingerprint

            try:
                retained = fingerprint(ntpath.join(auxiliary_root, primary))
            except (OSError, RuntimeError, ValueError):
                pass
            else:
                if (actual["sha256"], actual["size"]) != (
                    retained["sha256"],
                    retained["size"],
                ):
                    raise IdentityError(
                        "MAX_DIVERGENTE",
                        "O conteúdo do último MAX registrado difere da cópia da cena preservada no Job aprovado; a renomeação do upload não é usada como critério de divergência.",
                    )
        error = IdentityError(
            "SNAPSHOT_INSUFICIENTE",
            "Snapshot sem hash histórico do MAX; não é possível descartar alteração após a aprovação.",
        )
        error.manual_scene_required = True
        raise error
    if (actual["sha256"], actual["size"]) != (proofs[0]["sha256"], proofs[0]["size"]):
        same_reference = (
            ntpath.basename(scene).casefold() == ntpath.basename(path).casefold()
        )
        raise IdentityError(
            "MAX_ALTERADO_APOS_APROVACAO" if same_reference else "MAX_DIVERGENTE",
            "O conteúdo SHA-256 do MAX difere da cena preservada no render aprovado.",
        )
    return {
        "path": path,
        "fingerprint": actual,
        "snapshot_scene_sha256": proofs[0]["sha256"],
    }
