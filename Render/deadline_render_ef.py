"""Manual EF requests, consumed by the existing continuous Deadline worker.

The source scene is never opened or saved. A new, initially suspended Job owns
its own auxiliary copy; only that new Job receives the EF output and resolution.
"""

from __future__ import annotations

import hashlib
import json
import logging
import ntpath
import os
import re
import subprocess
import tempfile
import shutil
import uuid
from pathlib import Path

from deadline_client import parse_output
from deadline_domain import state_from_deadline, valid_job_id
from deadline_nas_submission import NasSubmission, destination


def ensure_smb_destination_ready(destination: str, logger=None) -> None:
    """Create the UNC destination and verify write, rename, and delete access."""
    log = logger or logging.getLogger(__name__)
    probe_id = uuid.uuid4().hex
    probe_path = os.path.join(destination, f".flow-ef-write-{probe_id}.tmp")
    renamed_path = os.path.join(destination, f".flow-ef-write-{probe_id}.renamed")
    operation = "criar a pasta"
    failed_with: OSError | None = None

    log.info("EF SMB directory creation started", extra={"destination": destination})
    try:
        # exist_ok handles a concurrent creator without a check-then-create race.
        os.makedirs(destination, exist_ok=True)
        log.info(
            "EF SMB directory created or found",
            extra={"destination": destination},
        )

        operation = "criar e gravar o arquivo temporário de validação"
        with open(probe_path, "xb") as probe:
            probe.write(b"Flow EF SMB write check\n")

        operation = "renomear o arquivo temporário de validação"
        os.rename(probe_path, renamed_path)

        operation = "excluir o arquivo temporário de validação"
        os.unlink(renamed_path)
        log.info(
            "EF SMB write validation completed",
            extra={"destination": destination},
        )
    except OSError as exc:
        failed_with = exc
        log.exception(
            "EF SMB destination operation failed",
            extra={"destination": destination, "operation": operation},
        )
        legacy_hint = (
            " A pasta EF existente pode ter uma ACL legada criada via SFTP."
            if isinstance(exc, PermissionError)
            else ""
        )
        raise RuntimeError(
            f"Falha ao {operation} no destino SMB '{destination}'.{legacy_hint} "
            "O Job não será submetido."
        ) from exc
    finally:
        # If creation, writing, or rename failed, remove whichever UUID probe
        # path exists. Never mask the original failure with a cleanup failure.
        for path in (probe_path, renamed_path):
            try:
                os.unlink(path)
            except FileNotFoundError:
                pass
            except OSError:
                log.exception(
                    "EF SMB validation file cleanup failed",
                    extra={"destination": destination, "probe_path": path},
                )
                if failed_with is None:
                    raise


def plugin_info(data: dict) -> dict[str, str]:
    raw = data.get("PluginInfoDictionary", "")
    if isinstance(raw, list):
        raw = ",".join(raw)
    return dict(
        part.split("=", 1)
        for part in re.split(r",(?=[A-Za-z_][A-Za-z0-9_]*=)", str(raw))
        if "=" in part
    )


def ef_resolution(width: int, height: int) -> tuple[int, int]:
    if width <= 0 or height <= 0:
        raise RuntimeError("A resolução original é inválida.")
    edge = max(width, height)
    # Nearest integer pixel, with .5 rounded up, for both orientations.
    return max(1, (width * 5000 + edge // 2) // edge), max(
        1, (height * 5000 + edge // 2) // edge
    )


def snapshot(info: dict) -> str:
    return hashlib.sha256(
        json.dumps(info, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()


def read_info(path: Path) -> dict[str, str]:
    raw = path.read_bytes()
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = raw.decode("utf-16")
    else:
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("cp1252")
    return dict(line.split("=", 1) for line in text.splitlines() if "=" in line)


def write_info(path: Path, values: dict) -> None:
    if any(
        not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", str(key))
        or any(c in str(value) for c in "\r\n\0")
        for key, value in values.items()
    ):
        raise ValueError("Configuração contém uma chave ou quebra de linha inválida.")
    path.write_text(
        "".join(f"{key}={value}\n" for key, value in values.items()), encoding="utf-8"
    )


def asset_base_script(plan: dict, phase="PreLoadScript", *, legacy=False) -> str:
    directories = {ntpath.dirname(plan["scene_path"])}

    def mxs_string(value):
        if any(ord(c) < 32 for c in value):
            raise ValueError("Caminho de dependência contém caracteres inválidos.")
        return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'

    script = (
        "\n".join(
            "sessionPaths.add #" + kind + " " + mxs_string(d)
            for d in sorted(directories)
            for kind in ("map", "xref")
        )
        + "\nsysInfo.currentdir = "
        + mxs_string(ntpath.dirname(plan["scene_path"]))
        + "\n"
    )
    original = plan.get("source_info", {}).get(phase, "")
    if legacy:
        if original:
            script += (
                "fileIn ((getFilenamePath (getSourceFileName())) + "
                + mxs_string(ntpath.basename(original))
                + ")\n"
            )
        return script
    if original:
        script += (
            "local flowOriginalResult = fileIn ((getFilenamePath (getSourceFileName())) + "
            + mxs_string(ntpath.basename(original))
            + ")\n"
            + "if flowOriginalResult == true then true else false\n"
        )
    else:
        script += "true\n"
    return "(\n" + script + ")\n"


class RenderEF(NasSubmission):
    def __init__(self, worker):
        self.worker = worker
        self.db = worker.database
        self.client = worker.client
        self.enabled = None
        self.file_checks = {}
        self.file_pool = None

    def command(self, args: list[str]) -> str:
        result = self.client.run(args)
        if not result.success or re.search(
            r"^(?:Error:|An Unexpected Error)", result.output, re.M
        ):
            self.worker.logger.error(
                "EF Deadline command failed",
                extra={"command": args[0], "result": result.output[-1500:]},
            )
            raise RuntimeError(
                f"O Deadline não concluiu a operação {args[0]}. Consulte o log do worker."
            )
        return result.output

    def update(
        self, request: dict, stage: str, message: str, status="PROCESSANDO", **fields
    ):
        allowed = {
            "plano_json",
            "novo_job_id",
            "render_ef_id",
            "snapshot_id",
            "origem_tentativa_id",
            "origem_job_id",
        }
        if set(fields) - allowed:
            raise ValueError("Unsupported EF request field")
        sets = ["etapa = %s", "mensagem = %s", "status = %s"] + [
            f"{k} = %s" for k in fields
        ]
        if stage == "SUBMETENDO":
            sets.append(
                "submissao_iniciada_em = COALESCE(submissao_iniciada_em, NOW())"
            )
        with self.db.transaction() as cursor:
            if (
                stage == "SUBMETENDO"
                and not request.get("novo_job_id")
                and not request.get("submissao_iniciada_em")
                and request.get("origem") == "NAS"
            ):
                from deadline_ef_lifecycle import validate_current_source

                validate_current_source(cursor, request)
            cursor.execute(
                f"UPDATE render_ef_solicitacoes SET {', '.join(sets)} WHERE id = %s AND worker_id = %s",
                (
                    stage,
                    message,
                    status,
                    *fields.values(),
                    request["id"],
                    self.worker.settings.worker_id,
                ),
            )
            if cursor.rowcount != 1:
                raise RuntimeError(
                    "A solicitação perdeu a reserva do worker. Nenhum novo envio será executado."
                )
            cursor.execute(
                "INSERT INTO render_ef_eventos (solicitacao_id, etapa, status, mensagem) VALUES (%s,%s,%s,%s)",
                (request["id"], stage, status, message),
            )
        request.update(etapa=stage, mensagem=message, status=status, **fields)
        if stage == "SUBMETENDO":
            request["submissao_iniciada_em"] = True
        self.worker.business.publish_render_update(
            "render.ef_progress",
            {
                "imagem_id": request["imagem_id"],
                "request_id": request["id"],
                "etapa": stage,
            },
        )

    def context(self, request: dict) -> dict:
        recovery = json.loads(request.get("plano_json") or "{}").get("recovery")
        if recovery:
            response, old_job = self.client.get_job(recovery["previous_job_id"])
            if (
                not response.success
                or str(old_job.get("Status", "")).lower() != "suspended"
                or str(old_job.get("RenderingChunks", "")) != "0"
            ):
                raise RuntimeError(
                    "Job EF anterior não está comprovadamente suspenso e sem renderização."
                )
        with self.db.transaction() as cursor:
            cursor.execute(
                """SELECT r.job_folder, r.imagem_id, r.excluido_em,
                i.imagem_nome, i.status_id, i.tipo_imagem, s.nome_status, o.nomenclatura, o.status_obra, r.status AS origem_status, r.responsavel_id, r.deadline_job_id
                FROM render_alta r JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = r.imagem_id
                JOIN obra o ON o.idobra=i.obra_id
                JOIN status_imagem s ON s.idstatus = i.status_id WHERE r.idrender_alta = %s""",
                (request["render_origem_id"],),
            )
            context = cursor.fetchone()
            if (
                not context
                or int(context["imagem_id"]) != int(request["imagem_id"])
                or context["excluido_em"]
            ):
                raise RuntimeError("O render de origem mudou ou foi arquivado.")
            if request.get("preparacao_origem") != "MANUAL_ALTA" and str(context["nome_status"]).strip().upper() != "EF":
                raise RuntimeError(
                    "A imagem não está mais na etapa EF. O envio foi interrompido."
                )
            if request.get("preparacao_origem") == "MANUAL_ALTA" and (
                int(context.get("status_obra") or 0) != 0
                or str(context.get("tipo_imagem") or "").strip().casefold() == "planta humanizada"
            ):
                raise RuntimeError("A obra ou o tipo da imagem não permite esta preparação.")
            own_handoff = (
                request.get("novo_job_id")
                and context["deadline_job_id"] == request["novo_job_id"]
            )
            if context["origem_status"] != "Aprovado" and not own_handoff:
                raise RuntimeError(
                    "O render de origem precisa permanecer aprovado para enviar a alta."
                )
            actor = request.get("confirmado_por") or request.get("criado_por")
            technical_preparation = request.get(
                "preparacao_origem"
            ) == "AUTOMATICA" and not request.get("confirmado_em")
            if request.get("preparacao_origem") == "AUTOMATICA":
                from deadline_ef_automatic import validate_delivery_context

                validate_delivery_context(cursor, request)
            cursor.execute(
                """SELECT u.nivel_acesso,c.nome AS cargo FROM usuario u
                LEFT JOIN usuario_cargo uc ON uc.usuario_id=u.idusuario LEFT JOIN cargo c ON c.id=uc.cargo_id
                WHERE u.idcolaborador=%s AND u.ativo=1""",
                (actor,),
            )
            users = cursor.fetchall()
            manager = any(
                int(u.get("nivel_acesso") or 0) in {1, 5}
                or any(
                    t in str(u.get("cargo") or "").lower()
                    for t in ("gestor", "diretor", "gerente")
                )
                for u in users
            )
            if not users and not technical_preparation:
                raise RuntimeError(
                    "O usuário responsável pela solicitação não está mais ativo."
                )
            if (
                not technical_preparation
                and not manager
                and int(context.get("responsavel_id") or 0) != int(actor or 0)
            ):
                cursor.execute(
                    "SELECT idfuncao_imagem FROM funcao_imagem WHERE imagem_id=%s AND colaborador_id=%s AND funcao_id IN (4,6) LIMIT 1",
                    (request["imagem_id"], actor),
                )
                if not cursor.fetchone():
                    raise RuntimeError(
                        "O usuário não tem mais permissão para enviar render desta imagem."
                    )
            cursor.execute(
                """SELECT id FROM deadline_comandos WHERE deadline_job_id = %s
                AND tipo = 'DELETE_JOB' AND status IN ('PENDENTE', 'PROCESSANDO') LIMIT 1""",
                (request["origem_job_id"],),
            )
            if cursor.fetchone():
                raise RuntimeError(
                    "A exclusão anterior desse Job ainda está em andamento. Aguarde sua conclusão e tente novamente."
                )
            cursor.execute(
                """SELECT r.*, rt.id, rt.deadline_job_id, rt.status AS tentativa_status
                FROM render_alta r LEFT JOIN render_tentativas rt ON rt.render_id = r.idrender_alta AND rt.ativa = 1
                WHERE r.imagem_id = %s AND r.status_id = %s""",
                (request["imagem_id"], (request.get("etapa_solicitada_id") or context["status_id"]) if request.get("preparacao_origem") == "MANUAL_ALTA" else context["status_id"]),
            )
            candidates = cursor.fetchall()
            if request.get("preparacao_origem") == "MANUAL_ALTA":
                candidates = [r for r in candidates if r.get("idrender_alta") == request.get("render_ef_id")]
            else:
                candidates = [r for r in candidates if r.get("finalidade", "PRODUCAO") != "ALTA_MANUAL"]
            existing = candidates[0] if candidates else None
            if (
                request.get("preparacao_origem") == "AUTOMATICA"
                and existing
                and existing["idrender_alta"] != request.get("render_ef_id")
                and not (
                    request.get("novo_job_id")
                    and existing.get("deadline_job_id") == request["novo_job_id"]
                )
            ):
                raise RuntimeError(
                    "Registro EF preexistente. Preservado sem alterar responsável ou submeter outro Job."
                )
            if (
                existing
                and existing["deadline_job_id"]
                and existing["tentativa_status"]
                in {
                    "VINCULADA",
                    "EM_ANDAMENTO",
                    "EM_APROVACAO",
                    "ERRO",
                    "EXCLUSAO_PENDENTE",
                }
                and existing["deadline_job_id"] != request.get("novo_job_id")
                and not (
                    recovery
                    and existing["id"] == recovery["previous_attempt_id"]
                    and existing["deadline_job_id"] == recovery["previous_job_id"]
                    and existing["tentativa_status"] == "ERRO"
                )
            ):
                raise RuntimeError(
                    "Já existe um render EF com Job vinculado para esta imagem. Nenhum Job duplicado foi criado."
                )
            if (
                existing
                and not existing["deadline_job_id"]
                and (
                    existing["id"]
                    and existing["tentativa_status"]
                    not in {
                        "AGUARDANDO_JOB",
                        "APROVADA",
                        "REPROVADA",
                        "REFAZENDO",
                        "ENCERRADA",
                        "CANCELADA",
                        "INCONSISTENTE",
                        "CONCLUIDA_MANUALMENTE",
                    }
                )
            ):
                raise RuntimeError(
                    "Já existe um render EF que não está aguardando um novo Job. Verifique esse registro antes de continuar."
                )
        context["submissao_uuid"] = request.get("submissao_uuid")
        return context

    def storage(self, context: dict, source: str, action: str) -> dict:
        php = os.getenv(
            "DEADLINE_PHP", r"C:\xampp\php\php.exe" if os.name == "nt" else "php"
        )
        result = subprocess.run(
            [php, str(Path(__file__).with_name("render_ef_storage.php"))],
            input=json.dumps(
                {
                    "source": source,
                    "image_name": context["imagem_nome"],
                    "action": action,
                    "submissao_uuid": context.get("submissao_uuid"),
                    "image_id": context.get("imagem_id"),
                }
            ),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=90,
            check=False,
        )
        try:
            data = json.loads(result.stdout)
        except (ValueError, TypeError):
            raise RuntimeError(
                "O armazenamento não retornou uma resposta válida. Verifique o PHP e o SFTP do worker."
            )
        if not data.get("ok") or result.returncode:
            raise RuntimeError(
                data.get("message") or "Não foi possível acessar a pasta dos renders."
            )
        return data

    def source(self, request: dict) -> tuple[dict, dict, list[str]]:
        if request.get("origem") == "NAS":
            return self.revalidate_nas(request, json.loads(request["plano_json"]))
        data = parse_output(
            self.command(["-GetDeletedJob", request["origem_job_id"], "True"])
        )
        if (
            not data
            or (data.get("ID") or data.get("JobId")) != request["origem_job_id"]
        ):
            raise RuntimeError(
                "O Job original não foi encontrado entre os Jobs deletados do Deadline. Nada foi recuperado ou submetido."
            )
        if str(data.get("PluginName") or data.get("JobPlugin", "")).lower() != "3dsmax":
            raise RuntimeError("O Job de origem não usa o plugin 3ds Max.")
        if str(data.get("IsBeingPurged", "")).lower() == "true":
            raise RuntimeError(
                "O Job original está sendo removido definitivamente pelo Deadline. O envio foi interrompido."
            )
        with tempfile.TemporaryDirectory(prefix="flow_ef_source_") as temp:
            job_path, plugin_path, meta_path = (
                Path(temp) / name for name in ("job.job", "plugin.job", "metadata.json")
            )
            self.command(
                [
                    "-ExecuteScriptNoGui",
                    str(Path(__file__).with_name("deadline_ef_export.py")),
                    request["origem_job_id"],
                    str(job_path),
                    str(plugin_path),
                    str(meta_path),
                ]
            )
            data["_job_info"] = read_info(job_path)
            info = read_info(plugin_path)
            metadata = json.loads(meta_path.read_text(encoding="utf-8"))
            folder = Path(metadata["auxiliary_path"])
            names = metadata["auxiliary_names"]
        keys = {k.lower(): k for k in info}
        if "renderwidth" not in keys or "renderheight" not in keys:
            raise RuntimeError(
                "As Plugin Info Keys de resolução não foram encontradas neste Job. Nenhuma chave será presumida ou criada."
            )
        # Only Jobs whose primary scene was actually submitted as an auxiliary.
        if info.get("SceneFile", "").strip():
            raise RuntimeError(
                "Este Job referencia uma cena externa em SceneFile. O envio foi bloqueado para garantir o uso do .max auxiliar original."
            )
        scene = str(data.get("PluginDataFileName", ""))
        if not scene.lower().endswith(".max") or ntpath.basename(scene) != scene:
            raise RuntimeError(
                "O arquivo .max auxiliar principal não foi identificado."
            )
        if scene not in names:
            raise RuntimeError(
                "O .max principal não está registrado entre os arquivos auxiliares."
            )
        files = []
        for name in names:
            if not name or ntpath.basename(name) != name:
                raise RuntimeError(
                    "A lista de arquivos auxiliares contém um caminho inválido."
                )
            path = folder / name
            if not path.is_file() or not os.access(path, os.R_OK):
                raise RuntimeError(
                    f"O arquivo auxiliar {name} não está disponível. O envio foi interrompido."
                )
            files.append(str(path))
        if (folder / scene).stat().st_size != int(data.get("PluginDataFileSize", 0)):
            raise RuntimeError(
                "O tamanho do .max não corresponde ao registrado no Job original."
            )
        return data, info, files

    def inspect(self, request: dict):
        if request.get("origem") == "NAS":
            return self.inspect_nas(request)
        self.update(
            request, "INSPECAO", "Buscando o Job deletado e conferindo a cena original."
        )
        context = self.context(request)
        data, info, files = self.source(request)
        from deadline_ef_rules import validate_output_identity

        validate_output_identity(context, info.get("RenderOutput", ""))
        keys = {k.lower(): k for k in info}
        wkey, hkey = keys["renderwidth"], keys["renderheight"]
        width, height = int(info[wkey]), int(info[hkey])
        new_w, new_h = ef_resolution(width, height)
        output = self.worker.business.extract_render_output(data, "")
        output_folder = self.worker.business.convert_deadline_render_path(output)
        source_folder = ntpath.normpath(context["job_folder"] or "")
        output_folder_norm = ntpath.normcase(ntpath.normpath(output_folder or ""))
        flow_folder_norm = ntpath.normcase(source_folder)
        flow_parent_norm = ntpath.normcase(ntpath.dirname(source_folder))
        if (
            not output_folder
            or not source_folder
            or output_folder_norm not in {flow_folder_norm, flow_parent_norm}
        ):
            raise RuntimeError(
                "A pasta registrada no Flow não corresponde à saída do Job original. Confira a origem antes de continuar."
            )
        self.update(
            request,
            "PASTA",
            "Conferindo a pasta anterior e o destino EF no armazenamento.",
        )
        destination = self.storage(context, source_folder, "inspect")["destination"]
        outputs = {
            key: ntpath.join(destination, ntpath.basename(value))
            for key, value in info.items()
            if value
            and (
                key == "RenderOutput"
                or re.fullmatch(r"RenderElementOutputFilename\d+", key)
            )
        }
        if "RenderOutput" not in outputs:
            raise RuntimeError(
                "A chave de saída principal não foi encontrada no Job original."
            )
        plan = {
            "origin": "JOB",
            "old_width": width,
            "old_height": height,
            "width": new_w,
            "height": new_h,
            "width_key": wkey,
            "height_key": hkey,
            "scene": data["PluginDataFileName"],
            "scene_size": int(data["PluginDataFileSize"]),
            "files": files,
            "source_folder": source_folder,
            "destination": destination,
            "job_name": re.sub(r"_EF$", "", context["imagem_nome"], flags=re.I) + "_EF",
            "camera": info.get("Camera", ""),
            "frames": str(data.get("Frames") or data.get("JobFrames", "")),
            "renderer": info.get("SubmittedRendererName", ""),
            "outputs": outputs,
            "required_outputs": list(outputs),
            "source_info": info,
            "plugin_overrides": {
                "IgnoreMissingExternalFiles": "1",
                "IgnoreMissingDLLs": "1",
                "IgnoreMissingUVWs": "1",
                "IgnoreMissingXREFs": "1",
            },
            "parameter_sources": {
                key: "Job anterior"
                for key in (
                    "camera",
                    "renderer",
                    "frames",
                    "Pool",
                    "Group",
                    "Priority",
                    "ChunkSize",
                    "max_version",
                )
            },
            "max_version": info.get("Version", ""),
            "snapshot": snapshot(info),
            "job_snapshot": snapshot(data["_job_info"]),
            "generic": {
                key: data[key]
                for key in ("Frames", "ChunkSize", "Pool", "Group", "Priority")
                if key in data
            },
            "rounding": width * 5000 % max(width, height) != 0
            or height * 5000 % max(width, height) != 0,
        }
        plan["parameter_sources"]["resolution"] = "Regra EF existente"
        self.update(
            request,
            "REVISAO",
            "Inspeção concluída. Confira a resolução e o destino antes de confirmar o envio.",
            status="PRONTO",
            plano_json=json.dumps(plan, ensure_ascii=False),
        )

    def submit(self, request: dict, plan: dict, context: dict) -> str:
        # No caller, UI or retry can bypass this deployment gate.
        if os.getenv("DEADLINE_EF_SUBMIT_ENABLED", "0") != "1":
            raise RuntimeError(
                "Submissão real desabilitada. Aguarde autorização para o teste controlado da farm."
            )
        from deadline_ef_rules import validate_output_identity

        validate_output_identity(
            context, plan.get("outputs", {}).get("RenderOutput", "")
        )
        source_data, info, files = self.source(request)
        if (
            snapshot(info) != plan["snapshot"]
            or files != plan["files"]
            or snapshot(source_data["_job_info"]) != plan["job_snapshot"]
        ):
            raise RuntimeError(
                "As configurações ou os arquivos da origem mudaram desde a inspeção. Faça uma nova conferência."
            )
        self.update(
            request, "CRIANDO_PASTA", "Criando a pasta EF e a subpasta desta imagem."
        )
        if plan.get("origin") != "NAS":
            storage_result = self.storage(context, plan["source_folder"], "inspect")
            if storage_result["destination"] != plan["destination"]:
                raise RuntimeError("O destino do armazenamento mudou desde a inspeção.")
        if os.path.isdir(plan["destination"]) and os.listdir(plan["destination"]):
            raise RuntimeError(
                "A pasta desta tentativa já contém arquivos. Nenhuma saída será sobrescrita."
            )
        self.worker.logger.info(
            "EF SFTP storage inspection completed",
            extra={"destination": plan["destination"]},
        )
        ensure_smb_destination_ready(plan["destination"], self.worker.logger)
        self.update(
            request,
            "CONFIGURACOES",
            "Copiando câmera, frame, renderer e configurações; ajustando resolução e saídas do novo EF.",
        )
        with tempfile.TemporaryDirectory(prefix="flow_render_ef_") as temp:
            job_path, plugin_path = (
                Path(temp) / "job_info.job",
                Path(temp) / "plugin_info.job",
            )
            job, plugin = dict(source_data["_job_info"]), dict(info)
            if plan.get("origin") == "NAS":
                from deadline_scene import fingerprint

                isolated = Path(temp) / plan["scene"]
                shutil.copyfile(plan["scene_path"], isolated)
                if (
                    fingerprint(str(isolated))["sha256"]
                    != plan["scene_fingerprint"]["sha256"]
                ):
                    raise RuntimeError(
                        "A cena mudou durante a preparação. Nenhum Job foi submetido."
                    )
                files = [str(isolated), *files[1:]]
                # PreLoadScript is resolved relative to Deadline's job data dir.
                # Add every resolved relative asset directory, then the source base.
                for phase, name in [
                    ("PreLoadScript", "flow_asset_base_pre.ms"),
                    ("PostLoadScript", "flow_asset_base_post.ms"),
                ]:
                    asset_script = Path(temp) / name
                    asset_script.write_text(
                        asset_base_script(plan, phase), encoding="utf-8-sig"
                    )
                    files.append(str(asset_script))
                if len({ntpath.basename(f).casefold() for f in files}) != len(files):
                    raise RuntimeError(
                        "Arquivos auxiliares com nomes conflitantes. Submissão bloqueada."
                    )
            if any(plugin.get(k) != v for k, v in plan["source_info"].items()):
                raise RuntimeError(
                    "A exportação do Plugin Info não preservou todas as configurações da origem."
                )
            plugin.update(plan["outputs"])
            plugin.update(plan.get("plugin_overrides", {}))
            plugin[plan["width_key"]], plugin[plan["height_key"]] = str(
                plan["width"]
            ), str(plan["height"])
            job.update(Name=plan["job_name"], InitialStatus="Suspended")
            for key in list(job):
                if re.fullmatch(r"OutputDirectory\d+", key):
                    job[key] = plan["destination"]
                elif re.fullmatch(r"OutputFilename\d+", key) and ntpath.isabs(job[key]):
                    job[key] = ntpath.join(
                        plan["destination"], ntpath.basename(job[key])
                    )
            extra = 0
            while f"ExtraInfoKeyValue{extra}" in job:
                extra += 1
            job[f"ExtraInfoKeyValue{extra}"] = f"FlowRenderEFRequest={request['id']}"
            if request.get("submissao_uuid"):
                extra += 1
                while f"ExtraInfoKeyValue{extra}" in job:
                    extra += 1
                job[f"ExtraInfoKeyValue{extra}"] = (
                    f"FlowSubmissionUUID={request['submissao_uuid']}"
                )
            if plan.get("snapshot_id"):
                for value in (
                    "FlowJobType=HighResolution",
                    "FlowSnapshotID=" + str(plan["snapshot_id"]),
                ):
                    extra += 1
                    while f"ExtraInfoKeyValue{extra}" in job:
                        extra += 1
                    job[f"ExtraInfoKeyValue{extra}"] = value
            write_info(job_path, job)
            write_info(plugin_path, plugin)
            self.context(request)
            # Commit the intent before calling the external command. A timeout or
            # lost response must never trigger an automatic second submission.
            self.update(
                request,
                "SUBMETENDO",
                "Criando um novo Job suspenso com o .max auxiliar original.",
            )
            self.worker.logger.info(
                "EF Deadline submission started",
                extra={
                    "request_id": request["id"],
                    "destination": plan["destination"],
                },
            )
            result = self.client.run([str(job_path), str(plugin_path), *files])
            found = re.search(r"\bJobID=([a-fA-F0-9]{24})\b", result.output)
            if not found:
                self.update(
                    request,
                    "SUBMISSAO_INCERTA",
                    "O Deadline não confirmou o novo Job ID. Verifique o Monitor antes de qualquer novo envio. A solicitação não será reenviada automaticamente.",
                    status="ATENCAO",
                )
                self.reconcile_submission(request)
                return ""
            new_id = found.group(1)
            if not valid_job_id(new_id) or new_id == request["origem_job_id"]:
                raise RuntimeError("O Deadline não retornou um novo Job ID válido.")
            request["novo_job_id"] = new_id
            self.update(
                request,
                "VALIDANDO",
                "Novo Job criado e suspenso. Conferindo cena, resolução e todos os caminhos de saída.",
                novo_job_id=new_id,
            )
            return new_id

    def validate(self, request: dict, plan: dict) -> tuple:
        result, data = self.client.get_job(request["novo_job_id"])
        if not result.success:
            raise RuntimeError(
                "O novo Job não pôde ser consultado. Ele não será submetido novamente."
            )
        actual = plugin_info(data)
        if plan.get("origin") == "NAS" and "SceneFile" in actual:
            raise RuntimeError(
                "SceneFile presente no novo Job NAS; a cena auxiliar não pode ser garantida. Job permanecerá suspenso."
            )
        if any(
            data.get(key) != value for key, value in plan.get("generic", {}).items()
        ):
            raise RuntimeError(
                "Frames, divisão de tarefas, pool, grupo ou prioridade do novo Job não correspondem à origem."
            )
        expected = {
            **plan["source_info"],
            **plan["outputs"],
            **plan.get("plugin_overrides", {}),
            plan["width_key"]: str(plan["width"]),
            plan["height_key"]: str(plan["height"]),
        }
        mismatches = {
            key: {
                "expected": repr(value)[:500],
                "actual": repr(actual.get(key))[:500],
            }
            for key, value in expected.items()
            if actual.get(key) != value
        }
        if mismatches:
            self.worker.logger.error(
                "EF plugin configuration mismatch",
                extra={
                    "job_id": request["novo_job_id"],
                    "reason": json.dumps(mismatches, ensure_ascii=True),
                },
            )
            raise RuntimeError(
                "As configurações do novo Job não correspondem ao plano confirmado. "
                f"Chaves divergentes: {', '.join(mismatches)}. "
                "Verifique o Job no Monitor."
            )
        # NAS jobs include scripts, so Deadline may report the combined size of
        # all auxiliaries. Verify the actual scene size and SHA-256 below.
        if data.get("PluginDataFileName") != plan["scene"] or (
            plan.get("origin") != "NAS"
            and int(data.get("PluginDataFileSize", 0)) != plan["scene_size"]
        ):
            raise RuntimeError(
                "A cena auxiliar do novo Job não corresponde ao .max original."
            )
        folder = self.command(["-GetJobAuxiliaryPath", request["novo_job_id"]]).strip()
        scene = Path(folder) / plan["scene"]
        if not scene.is_file() or scene.stat().st_size != plan["scene_size"]:
            raise RuntimeError("O .max auxiliar não foi encontrado no novo Job.")
        if plan.get("origin") == "NAS":
            from deadline_scene import fingerprint
            from deadline_snapshots import SnapshotStore, decode_snapshot

            row = SnapshotStore(self.db).get(request["origem_job_id"])
            if (
                not row
                or row["id"] != plan["snapshot_id"]
                or row["conteudo_sha256"] != plan["snapshot_sha256"]
            ):
                raise RuntimeError(
                    "Snapshot histórico divergente. Job permanecerá suspenso."
                )
            decode_snapshot(row)
            for phase, name in [
                ("PreLoadScript", "flow_asset_base_pre.ms"),
                ("PostLoadScript", "flow_asset_base_post.ms"),
            ]:
                script = Path(folder) / name
                raw_script = script.read_bytes() if script.is_file() else None
                content = (
                    raw_script.decode("utf-8-sig").replace("\r\n", "\n")
                    if raw_script is not None
                    else None
                )
                if content == asset_base_script(plan, phase, legacy=True):
                    self.worker.logger.error(
                        "EF legacy asset script requires controlled recovery",
                        extra={
                            "job_id": request["novo_job_id"],
                            "reason": json.dumps(
                                {
                                    "script": name,
                                    "sha256": hashlib.sha256(raw_script).hexdigest(),
                                }
                            ),
                        },
                    )
                    raise RuntimeError(
                        "Script auxiliar anterior à correção: "
                        + name
                        + ". Recuperação controlada necessária; Job não será liberado."
                    )
                if content != asset_base_script(plan, phase):
                    raise RuntimeError(
                        "Script de resolução de dependências divergente. Job permanecerá suspenso."
                    )
            if fingerprint(str(scene))["sha256"] != plan["scene_fingerprint"]["sha256"]:
                raise RuntimeError(
                    "A cópia da cena no Deadline difere do .max confirmado."
                )
            for asset in plan.get("auxiliaries", []):
                copied = Path(folder) / asset["name"]
                if fingerprint(str(copied))["sha256"] != asset["sha256"]:
                    raise RuntimeError(
                        "Auxiliar divergente antes da liberação: " + asset["name"]
                    )
        return result, data

    def execute(self, request: dict):
        if request.get("preparacao_origem") in {"AUTOMATICA", "MANUAL_ALTA"} and (
            not request.get("confirmado_por") or not request.get("confirmado_em")
        ):
            raise RuntimeError("Autorização humana ausente; submissão bloqueada.")
        plan = json.loads(request["plano_json"])
        context = self.context(request)
        if request.get("submissao_iniciada_em") and not request.get("novo_job_id"):
            if not self.reconcile_submission(request):
                return
        fresh_submission = not request.get("novo_job_id")
        if fresh_submission:
            from deadline_ef_complements import require_schema

            require_schema(self.db)
            if not self.submit(request, plan, context):
                return
        job_result, data = self.validate(request, plan)
        if fresh_submission and str(data.get("Status", "")).lower() != "suspended":
            raise RuntimeError(
                "O novo Job não permaneceu suspenso durante a conferência. Verifique-o no Deadline Monitor antes de retomar."
            )
        if (
            not request.get("render_ef_id")
            and str(data.get("Status", "")).lower() != "suspended"
        ):
            raise RuntimeError(
                "O Job reconciliado não está suspenso. Intervenção operacional necessária antes de vincular."
            )
        self.update(
            request,
            "VINCULANDO",
            "Registrando o render EF e sua tentativa no fluxo padrão do worker.",
        )
        attempt = self.worker.repository.bind_ef_submission(request, context, plan)
        self.update(
            request,
            "LIBERANDO",
            "Registro EF confirmado. Liberando o mesmo novo Job para renderização.",
            render_ef_id=attempt["render_id"],
        )
        with self.db.transaction() as cursor:
            cursor.execute(
                "UPDATE render_alta SET job_folder = %s WHERE idrender_alta = %s AND deadline_job_id = %s",
                (plan["destination"], attempt["render_id"], request["novo_job_id"]),
            )
        self.context(request)
        _, data = self.validate(request, plan)
        if str(data.get("Status", "")).lower() == "suspended":
            if os.getenv("DEADLINE_EF_SUBMIT_ENABLED", "0") != "1":
                raise RuntimeError(
                    "Liberação real desabilitada; o mesmo Job permanecerá suspenso."
                )
            self.command(["-ResumeJob", request["novo_job_id"]])
        job_result, data = self.client.get_job(request["novo_job_id"])
        if not job_result.success or str(data.get("Status", "")).lower() not in {
            "active",
            "queued",
            "rendering",
            "pending",
            "completed",
        }:
            raise RuntimeError(
                "O Job EF foi registrado, mas o Deadline ainda não confirmou sua entrada na fila. Use Retomar para conferir o mesmo Job."
            )
        tasks_result, tasks = self.client.get_tasks(request["novo_job_id"])
        self.worker.process_first_render(
            attempt,
            job_result,
            data,
            tasks if tasks_result.success else {},
            state_from_deadline(data, tasks),
        )
        self.update(
            request,
            "CONCLUIDO",
            f"Render EF enviado. Novo Job {request['novo_job_id']}; status Deadline: {data.get('Status')}.",
            status="CONCLUIDO",
        )

    def reconcile_submission(self, request):
        if request.get("novo_job_id"):
            return True
        matches = self.client.find_submission(request["submissao_uuid"], request["id"])
        if len(matches) != 1:
            self.update(
                request,
                "SUBMISSAO_INCERTA",
                "A reconciliação não encontrou um único Job confirmado. A solicitação permanece reservada e não será reenviada.",
                status="ATENCAO",
            )
            return False
        self.update(
            request,
            "VALIDANDO",
            "Job localizado pelo identificador da submissão; validando o mesmo Job, sem novo envio.",
            novo_job_id=matches[0],
        )
        return True

    def process_one(self) -> bool:
        if self.enabled is None:
            with self.db.transaction() as cursor:
                cursor.execute(
                    "SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'render_ef_solicitacoes' AND COLUMN_NAME='submissao_uuid'"
                )
                self.enabled = bool(cursor.fetchone())
        if not self.enabled:
            return False
        with self.db.transaction() as cursor:
            # Stale executions stop for review, never blindly resubmit.
            cursor.execute(
                """UPDATE render_ef_solicitacoes SET status = CASE WHEN submissao_iniciada_em IS NULL AND novo_job_id IS NULL AND etapa NOT IN ('SUBMETENDO','SUBMISSAO_INCERTA') THEN 'ERRO' ELSE 'ATENCAO' END,
                mensagem = 'O processamento foi interrompido. Confira o Job no Monitor antes de retomar; nenhum novo envio automático será feito.'
                WHERE status = 'PROCESSANDO' AND atualizado_em < NOW() - INTERVAL 30 MINUTE"""
            )
            cursor.execute(
                """SELECT * FROM render_ef_solicitacoes WHERE status IN ('PENDENTE', 'INSPECIONAR', 'SNAPSHOT_PREPARAR', 'EXECUTAR', 'EXECUTAR_V2', 'CONFIGURER', 'RECONCILIAR')
                OR (status='SNAPSHOT_ARQUIVO' AND atualizado_em < NOW()-INTERVAL 5 SECOND)
                OR (status='SNAPSHOT_AGUARDAR' AND atualizado_em < NOW()-INTERVAL 15 SECOND)
                OR (status='ATENCAO' AND submissao_iniciada_em IS NOT NULL AND novo_job_id IS NULL
                    AND atualizado_em < NOW() - INTERVAL 1 MINUTE)
                ORDER BY id LIMIT 1 FOR UPDATE"""
            )
            request = cursor.fetchone()
            if not request:
                return False
            mode = request["status"]
            if mode == "ATENCAO":
                mode = "RECONCILIAR"
            cursor.execute(
                "UPDATE render_ef_solicitacoes SET status = 'PROCESSANDO', worker_id = %s WHERE id = %s",
                (self.worker.settings.worker_id, request["id"]),
            )
        request.update(worker_id=self.worker.settings.worker_id, status="PROCESSANDO")
        try:
            if mode in {
                "PENDENTE",
                "INSPECIONAR",
                "SNAPSHOT_PREPARAR",
                "SNAPSHOT_AGUARDAR",
                "SNAPSHOT_ARQUIVO",
            }:
                if request.get("origem") == "NAS":
                    self.context(request)
                    path = self.selected_scene(request)
                    self.inspect_nas(request)
                else:
                    self.inspect(request)
            elif mode == "CONFIGURER":
                self.configure_nas(request)
            elif mode == "RECONCILIAR":
                if self.reconcile_submission(request):
                    self.execute(request)
            else:
                self.execute(request)
        except Exception as exc:
            self.worker.logger.exception(
                "manual EF request failed",
                extra={
                    "request_id": request["id"],
                    "job_id": request.get("novo_job_id"),
                },
            )
            message = str(exc)
            self.file_checks.pop(request["id"], None)
            if mode == "CONFIGURER":
                self.update(request, "CONFIGURACAO", message, status="CONFIGURAR")
                return True
            if request.get("novo_job_id"):
                message += f" Job EF: {request['novo_job_id']}. Não será criado outro Job ao retomar."
            uncertain = bool(request.get("submissao_iniciada_em")) and not request.get(
                "novo_job_id"
            )
            if uncertain:
                message += " A submissão pode ter sido recebida pelo Deadline. Confira o Monitor antes de qualquer novo envio."
            self.update(
                request,
                request.get("etapa", "INSPECAO"),
                message,
                status="ATENCAO" if uncertain else "ERRO",
                novo_job_id=request.get("novo_job_id"),
            )
            if (
                request.get("preparacao_origem") in {"AUTOMATICA", "MANUAL_ALTA"}
                and not request.get("novo_job_id")
                and not request.get("submissao_iniciada_em")
                and request.get("confirmado_em")
            ):
                # Keep the user's authorization event, but require a new review
                # after failed preflight. No submitted/running job is touched.
                with self.db.transaction() as cursor:
                    cursor.execute(
                        "UPDATE render_ef_solicitacoes SET confirmado_por=NULL,confirmado_em=NULL WHERE id=%s AND worker_id=%s AND status='ERRO' AND novo_job_id IS NULL AND submissao_iniciada_em IS NULL",
                        (request["id"], self.worker.settings.worker_id),
                    )
                    cursor.execute(
                        "INSERT INTO render_ef_eventos (solicitacao_id,etapa,status,mensagem) VALUES (%s,'REVALIDACAO','ERRO','Autorização invalidada antes da submissão; necessária nova conferência.')",
                        (request["id"],),
                    )
        return True
