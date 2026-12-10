from __future__ import annotations

import json
import re
import hashlib
from datetime import datetime, timedelta

from deadline_domain import (
    AGUARDANDO_JOB,
    ENCERRADA,
    EM_ANDAMENTO,
    EM_APROVACAO,
    EXCLUSAO_PENDENTE,
    OPERATIONAL_STATES,
    transition_allowed,
    valid_job_id,
)

QUEUE_PENDING = "PENDENTE"
QUEUE_RUNNING = "PROCESSANDO"
QUEUE_DONE = "CONCLUIDO"
QUEUE_FAILED = "ERRO"


def build_observation_plan(
    previous_status: str,
    target_status: str,
    previous_fingerprint: str | None,
    fingerprint: str,
) -> dict:
    """Decide, sem efeitos colaterais, se a observacao exige processamento."""
    state_changed = previous_status != target_status
    first_observation = previous_fingerprint is None
    snapshot_changed = first_observation or previous_fingerprint != fingerprint
    process_preview = target_status == "EM_APROVACAO" and (
        state_changed or snapshot_changed
    )
    return {
        "state_changed": state_changed,
        "first_observation": first_observation,
        "snapshot_changed": snapshot_changed,
        "process": state_changed or process_preview,
        "process_preview": process_preview,
        "process_post": state_changed and target_status == "EM_APROVACAO",
        "send_notifications": state_changed,
        "state_event_key": f"{previous_status}->{target_status}",
    }


class DeadlineRepository:
    def __init__(self, database, logger):
        self.database = database
        self.logger = logger

    def require_schema(self) -> None:
        with self.database.transaction() as cursor:
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS deadline_job_progress (
                    deadline_job_id CHAR(24) NOT NULL,
                    deadline_job_progress DECIMAL(6,2) NULL,
                    deadline_task_progress DECIMAL(6,2) NULL,
                    deadline_task_render_status TEXT NULL,
                    deadline_task_render_summary VARCHAR(255) NULL,
                    deadline_task_elapsed VARCHAR(64) NULL,
                    deadline_task_time_remaining VARCHAR(64) NULL,
                    deadline_estimated_time_remaining VARCHAR(64) NULL,
                    source_worker_id VARCHAR(255) NULL,
                    observed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                        ON UPDATE CURRENT_TIMESTAMP,
                    PRIMARY KEY (deadline_job_id),
                    INDEX idx_deadline_job_progress_observed (observed_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """)
            cursor.execute("""
                SELECT TABLE_NAME
                FROM INFORMATION_SCHEMA.TABLES
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME IN (
                      'render_tentativas', 'deadline_comandos',
                      'deadline_workers', 'render_tentativa_eventos', 'deadline_job_execution'
                  )
                """)
            tables = {row["TABLE_NAME"] for row in cursor.fetchall()}
            self.execution_cache_available = "deadline_job_execution" in tables
            cursor.execute("""
                SELECT COUNT(*) AS total
                FROM INFORMATION_SCHEMA.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'render_alta'
                  AND COLUMN_NAME = 'excluido_em'
                """)
            has_archive_column = int(cursor.fetchone()["total"]) == 1
            cursor.execute("""
                SELECT TABLE_NAME, COLUMN_NAME
                FROM INFORMATION_SCHEMA.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME IN (
                      'render_tentativas', 'deadline_comandos',
                      'deadline_workers', 'render_tentativa_eventos'
                  )
                """)
            columns = {
                (row["TABLE_NAME"], row["COLUMN_NAME"]) for row in cursor.fetchall()
            }
            cursor.execute("""
                SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE
                FROM INFORMATION_SCHEMA.STATISTICS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND INDEX_NAME IN (
                      'uniq_render_tentativa_ativa', 'uniq_deadline_job_id',
                      'uniq_comando_job_tipo', 'uniq_tentativa_evento'
                  )
                """)
            indexes = {
                (row["TABLE_NAME"], row["INDEX_NAME"], int(row["NON_UNIQUE"]))
                for row in cursor.fetchall()
            }
        expected = {
            "render_tentativas",
            "deadline_comandos",
            "deadline_workers",
            "render_tentativa_eventos",
        }
        missing = sorted(expected - tables)
        required_columns = {
            ("render_tentativas", "ativa_render_id"),
            ("render_tentativas", "deadline_job_id"),
            ("deadline_comandos", "bloqueado_por"),
            ("deadline_comandos", "disponivel_em"),
            ("deadline_workers", "ultimo_heartbeat"),
            ("render_tentativa_eventos", "chave"),
        }
        required_indexes = {
            ("render_tentativas", "uniq_render_tentativa_ativa", 0),
            ("render_tentativas", "uniq_deadline_job_id", 0),
            ("deadline_comandos", "uniq_comando_job_tipo", 0),
            ("render_tentativa_eventos", "uniq_tentativa_evento", 0),
        }
        missing_columns = sorted(required_columns - columns)
        missing_indexes = sorted(required_indexes - indexes)
        if missing or missing_columns or missing_indexes or not has_archive_column:
            details = list(missing)
            details.extend(f"{table}.{column}" for table, column in missing_columns)
            details.extend(f"{table}.{index}" for table, index, _ in missing_indexes)
            if not has_archive_column:
                details.append("render_alta.excluido_em")
            raise RuntimeError(
                "Migration do worker Deadline ausente ou incompleta: "
                + ", ".join(details)
            )

    def upsert_job_progress(
        self,
        job_id: str,
        aggregate_result,
        aggregate: dict,
        tasks_result,
        tasks: dict,
        worker_id: str,
    ) -> None:
        """Persist the latest Deadline progress read by the local worker."""
        aggregate_ok = bool(aggregate_result.success)
        tasks_ok = bool(tasks_result.success)
        with self.database.transaction() as cursor:
            cursor.execute(
                """
                INSERT INTO deadline_job_progress (
                    deadline_job_id, deadline_job_progress, deadline_task_progress,
                    deadline_task_render_status, deadline_task_render_summary,
                    deadline_task_elapsed, deadline_task_time_remaining,
                    deadline_estimated_time_remaining, source_worker_id
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                    deadline_job_progress = IF(%s, VALUES(deadline_job_progress), deadline_job_progress),
                    deadline_task_progress = IF(%s, VALUES(deadline_task_progress), deadline_task_progress),
                    deadline_task_render_status = IF(%s, VALUES(deadline_task_render_status), deadline_task_render_status),
                    deadline_task_render_summary = IF(%s, VALUES(deadline_task_render_summary), deadline_task_render_summary),
                    deadline_task_elapsed = IF(%s, VALUES(deadline_task_elapsed), deadline_task_elapsed),
                    deadline_task_time_remaining = IF(%s, VALUES(deadline_task_time_remaining), deadline_task_time_remaining),
                    deadline_estimated_time_remaining = IF(%s, VALUES(deadline_estimated_time_remaining), deadline_estimated_time_remaining),
                    source_worker_id = VALUES(source_worker_id), observed_at = CURRENT_TIMESTAMP
                """,
                (
                    job_id,
                    aggregate.get("job_progress") if aggregate_ok else None,
                    tasks.get("task_progress") if tasks_ok else None,
                    tasks.get("task_render_status") if tasks_ok else None,
                    tasks.get("task_render_summary") if tasks_ok else None,
                    tasks.get("task_elapsed") if tasks_ok else None,
                    tasks.get("task_time_remaining") if tasks_ok else None,
                    aggregate.get("estimated_time_remaining") if aggregate_ok else None,
                    worker_id,
                    aggregate_ok,
                    tasks_ok,
                    tasks_ok,
                    tasks_ok,
                    tasks_ok,
                    tasks_ok,
                    aggregate_ok,
                ),
            )

    def record_job_execution(self, job_id: str, job: dict, tasks: dict) -> None:
        if not getattr(self, "execution_cache_available", False):
            return
        raw = tasks.get("TaskStatus", [])
        statuses = [
            str(item).lower() for item in (raw if isinstance(raw, list) else [raw])
        ]
        job_status = str(job.get("Status") or job.get("JobStatus") or "").lower()
        if job_status in {
            "completed",
            "complete",
            "succeeded",
            "failed",
            "error",
            "suspended",
        }:
            state = {
                "complete": "completed",
                "succeeded": "completed",
                "error": "failed",
            }.get(job_status, job_status)
        elif "rendering" in statuses or job_status == "rendering":
            state = "rendering"
        elif "queued" in statuses or job_status in {"queued", "pending"}:
            state = "queued"
        else:
            state = "unknown"
        raw_workers = tasks.get("TaskSlaveName", [])
        workers = raw_workers if isinstance(raw_workers, list) else [raw_workers]
        active_workers = sorted(
            {
                worker
                for status, worker in zip(statuses, workers)
                if state == "rendering"
                and status == "rendering"
                and worker
                and worker not in {"-", "N/A"}
            }
        )
        with self.database.transaction() as cursor:
            cursor.execute(
                """INSERT INTO deadline_job_execution (deadline_job_id,execution_state,worker,observed_at)
                   VALUES (%s,%s,%s,NOW())
                   ON DUPLICATE KEY UPDATE execution_state=VALUES(execution_state),
                   worker=VALUES(worker),observed_at=VALUES(observed_at)""",
                (job_id, state, ", ".join(active_workers)[:255] or None),
            )

    def heartbeat(
        self, worker_id: str, hostname: str, pid: int, status: str, details: str = ""
    ) -> None:
        with self.database.transaction() as cursor:
            cursor.execute(
                """
                INSERT INTO deadline_workers
                    (worker_id, hostname, pid, versao, iniciado_em,
                     ultimo_heartbeat, status, detalhes)
                VALUES (%s, %s, %s, %s, NOW(), NOW(), %s, %s)
                ON DUPLICATE KEY UPDATE
                    hostname = VALUES(hostname),
                    pid = VALUES(pid),
                    versao = VALUES(versao),
                    iniciado_em = IF(
                        deadline_workers.status IN ('PARADO', 'ERRO'),
                        VALUES(iniciado_em),
                        deadline_workers.iniciado_em
                    ),
                    ultimo_heartbeat = NOW(),
                    status = VALUES(status),
                    detalhes = VALUES(detalhes)
                """,
                (worker_id, hostname, pid, "2.4", status, details[:65535]),
            )

    def reserve_command(self, worker_id: str) -> dict | None:
        with self.database.transaction() as cursor:
            cursor.execute(
                """
                SELECT *
                FROM deadline_comandos
                WHERE status = %s
                  AND disponivel_em <= NOW()
                  AND tentativas_execucao < max_tentativas
                ORDER BY prioridade ASC, id ASC
                LIMIT 1
                FOR UPDATE SKIP LOCKED
                """,
                (QUEUE_PENDING,),
            )
            command = cursor.fetchone()
            if not command:
                return None
            cursor.execute(
                """
                UPDATE deadline_comandos
                SET status = %s,
                    bloqueado_por = %s,
                    bloqueado_em = NOW(),
                    iniciado_em = COALESCE(iniciado_em, NOW()),
                    tentativas_execucao = tentativas_execucao + 1,
                    ultimo_erro = NULL
                WHERE id = %s AND status = %s
                """,
                (QUEUE_RUNNING, worker_id, command["id"], QUEUE_PENDING),
            )
            if cursor.rowcount != 1:
                return None
            command["status"] = QUEUE_RUNNING
            command["bloqueado_por"] = worker_id
            command["tentativas_execucao"] = int(command["tentativas_execucao"]) + 1
            return command

    def finish_delete(self, command_id: int, worker_id: str, output: str) -> bool:
        with self.database.transaction() as cursor:
            cursor.execute(
                """
                SELECT * FROM deadline_comandos WHERE id = %s
                """,
                (command_id,),
            )
            command = cursor.fetchone()
            if (
                not command
                or command["status"] != QUEUE_RUNNING
                or command["bloqueado_por"] != worker_id
            ):
                return False
            if command["render_id"]:
                cursor.execute(
                    "SELECT idrender_alta FROM render_alta WHERE idrender_alta = %s FOR UPDATE",
                    (command["render_id"],),
                )
                cursor.fetchone()
            if command["tentativa_id"]:
                cursor.execute(
                    "SELECT id FROM render_tentativas WHERE id = %s FOR UPDATE",
                    (command["tentativa_id"],),
                )
                cursor.fetchone()
            cursor.execute(
                """
                SELECT * FROM deadline_comandos
                WHERE id = %s AND status = %s AND bloqueado_por = %s
                FOR UPDATE
                """,
                (command_id, QUEUE_RUNNING, worker_id),
            )
            command = cursor.fetchone()
            if not command:
                return False
            cursor.execute(
                """
                UPDATE deadline_comandos
                SET status = %s, concluido_em = NOW(), atualizado_em = NOW(),
                    bloqueado_por = NULL, bloqueado_em = NULL, ultimo_erro = NULL
                WHERE id = %s
                """,
                (QUEUE_DONE, command_id),
            )
            if command["tentativa_id"]:
                cursor.execute(
                    """
                    UPDATE render_tentativas
                    SET status = %s, ativa = 0, encerrado_em = COALESCE(encerrado_em, NOW()),
                        motivo_encerramento = COALESCE(motivo_encerramento, 'DELETE_JOB_CONCLUIDO')
                    WHERE id = %s AND status = %s
                    """,
                    (ENCERRADA, command["tentativa_id"], EXCLUSAO_PENDENTE),
                )
            if command["render_id"]:
                cursor.execute(
                    """
                    UPDATE render_alta
                    SET deadline_job_id = NULL
                    WHERE idrender_alta = %s AND deadline_job_id = %s
                    """,
                    (command["render_id"], command["deadline_job_id"]),
                )
            self._insert_event_dict(
                cursor,
                command.get("tentativa_id"),
                "COMANDO",
                f"DELETE_JOB:{command_id}:CONCLUIDO",
                {"output": (output or "")[-2000:]},
            )
            return True

    def reschedule_command(
        self,
        command_id: int,
        worker_id: str,
        error: str,
        delay_seconds: int,
        dry_run: bool = False,
    ) -> bool:
        with self.database.transaction() as cursor:
            cursor.execute(
                """
                SELECT id, tentativa_id, tentativas_execucao, max_tentativas
                FROM deadline_comandos
                WHERE id = %s AND status = %s AND bloqueado_por = %s
                FOR UPDATE
                """,
                (command_id, QUEUE_RUNNING, worker_id),
            )
            command = cursor.fetchone()
            if not command:
                return False
            exhausted = int(command["tentativas_execucao"]) >= int(
                command["max_tentativas"]
            )
            target = QUEUE_FAILED if exhausted and not dry_run else QUEUE_PENDING
            available = datetime.now() + timedelta(seconds=max(1, delay_seconds))
            cursor.execute(
                """
                UPDATE deadline_comandos
                SET status = %s, disponivel_em = %s,
                    bloqueado_por = NULL, bloqueado_em = NULL,
                    ultimo_erro = %s,
                    tentativas_execucao = IF(%s = 1, GREATEST(tentativas_execucao - 1, 0), tentativas_execucao)
                WHERE id = %s
                """,
                (target, available, error[-65535:], 1 if dry_run else 0, command_id),
            )
            self._insert_event_dict(
                cursor,
                command.get("tentativa_id"),
                "COMANDO",
                f"DELETE_JOB:{command_id}:{target}:{command['tentativas_execucao']}",
                {"erro": error[-2000:], "dry_run": dry_run},
            )
            return True

    def recover_stale_commands(self, lock_timeout_seconds: int) -> int:
        cutoff = datetime.now() - timedelta(seconds=lock_timeout_seconds)
        with self.database.transaction() as cursor:
            cursor.execute(
                """
                UPDATE deadline_comandos
                SET status = %s, bloqueado_por = NULL, bloqueado_em = NULL,
                    disponivel_em = NOW(),
                    tentativas_execucao = GREATEST(tentativas_execucao - 1, 0),
                    ultimo_erro = CONCAT_WS('\n', ultimo_erro, 'LOCK_EXPIRADO_RECUPERADO')
                WHERE status = %s AND bloqueado_em < %s
                """,
                (QUEUE_PENDING, QUEUE_RUNNING, cutoff),
            )
            return cursor.rowcount

    def active_attempts(self) -> list[dict]:
        placeholders = ",".join(["%s"] * len(OPERATIONAL_STATES))
        with self.database.transaction() as cursor:
            cursor.execute(
                f"""
                SELECT rt.id AS id,
                       rt.render_id AS render_id,
                       rt.imagem_id AS imagem_id,
                       rt.status_id AS status_id,
                       rt.numero_tentativa AS numero_tentativa,
                       rt.deadline_job_id AS deadline_job_id,
                       rt.deadline_job_name AS deadline_job_name,
                       rt.status AS status,
                       rt.ativa AS ativa,
                       rt.motivo_encerramento AS motivo_encerramento,
                       rt.criado_em AS tentativa_criado_em,
                       rt.vinculado_em AS vinculado_em,
                       rt.iniciado_em AS iniciado_em,
                       rt.concluido_em AS concluido_em,
                       rt.reprovado_em AS reprovado_em,
                       rt.encerrado_em AS encerrado_em,
                       rt.atualizado_em AS tentativa_atualizado_em,
                       r.status AS flow_status,
                       r.deadline_job_id AS cache_job_id,
                       r.excluido_em AS render_excluido_em,
                       r.errors AS flow_errors,
                       r.*
                FROM render_tentativas rt
                JOIN render_alta r ON r.idrender_alta = rt.render_id
                WHERE rt.ativa = 1
                  AND rt.deadline_job_id IS NOT NULL
                  AND rt.status IN ({placeholders})
                  AND r.excluido_em IS NULL
                ORDER BY rt.id
                """,
                tuple(sorted(OPERATIONAL_STATES)),
            )
            return list(cursor.fetchall())

    def known_job_ids(self) -> set[str]:
        with self.database.transaction() as cursor:
            cursor.execute(
                "SELECT deadline_job_id FROM render_tentativas WHERE deadline_job_id IS NOT NULL"
            )
            return {str(row["deadline_job_id"]).strip() for row in cursor.fetchall()}

    @staticmethod
    def _name_prefix(job_name: str) -> str:
        match = re.match(r"^(\d+\.\s*[A-Za-z0-9]+_[A-Za-z0-9]+)", job_name or "")
        return match.group(1).replace(" ", "") if match else ""

    def discovery_candidates(self, job_id: str, job_name: str) -> list[dict]:
        if not valid_job_id(job_id) or not job_name:
            return []
        with self.database.transaction() as cursor:
            cursor.execute(
                """
                SELECT idimagens_cliente_obra
                FROM imagens_cliente_obra
                WHERE imagem_nome = %s
                """,
                (job_name,),
            )
            image_ids = [
                int(row["idimagens_cliente_obra"]) for row in cursor.fetchall()
            ]
            if not image_ids:
                prefix = self._name_prefix(job_name)
                if prefix:
                    cursor.execute(
                        """
                        SELECT idimagens_cliente_obra
                        FROM imagens_cliente_obra
                        WHERE REPLACE(imagem_nome, ' ', '') LIKE %s
                        """,
                        (prefix + "%",),
                    )
                    image_ids = [
                        int(row["idimagens_cliente_obra"]) for row in cursor.fetchall()
                    ]
            if not image_ids:
                return []
            placeholders = ",".join(["%s"] * len(image_ids))
            cursor.execute(
                f"""
                SELECT r.*, rt.id AS tentativa_id,
                       rt.render_id AS render_id,
                       rt.imagem_id AS imagem_id,
                       rt.status_id AS status_id,
                       rt.numero_tentativa, rt.criado_em AS tentativa_criada_em,
                       r.status AS flow_status
                FROM render_tentativas rt
                JOIN render_alta r ON r.idrender_alta = rt.render_id
                JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = rt.imagem_id
                WHERE rt.imagem_id IN ({placeholders})
                  AND rt.ativa = 1
                  AND rt.status = %s
                  AND rt.deadline_job_id IS NULL
                  AND r.excluido_em IS NULL
                  AND r.status_id = i.status_id
                """,
                (*image_ids, AGUARDANDO_JOB),
            )
            return [r for r in cursor.fetchall() if r.get("finalidade", "PRODUCAO") != "ALTA_MANUAL"]

    def discovery_target(self, job_id: str, job_name: str) -> dict:
        """Classifica um job desconhecido sem escolher imagem ambígua.

        O primeiro envio nasce no Deadline. Portanto, a ausência de tentativa
        aguardando só impede um reenvio; ela não impede a criação do primeiro
        render para a etapa atual da imagem.
        """
        if not valid_job_id(job_id) or not job_name:
            return {"outcome": "NO_IMAGE_MATCH"}

        with self.database.transaction() as cursor:
            cursor.execute(
                """
                SELECT rt.id AS tentativa_id
                FROM render_tentativas rt
                WHERE rt.deadline_job_id = %s
                LIMIT 1
                """,
                (job_id,),
            )

            if cursor.fetchone():
                return {"outcome": "JOB_ALREADY_KNOWN"}

            cursor.execute(
                """
                SELECT i.idimagens_cliente_obra AS imagem_id,
                    i.imagem_nome AS imagem_nome,
                    i.status_id AS status_id
                FROM imagens_cliente_obra i
                WHERE i.imagem_nome = %s
                """,
                (job_name,),
            )

            images = list(cursor.fetchall())

            if not images:
                prefix = self._name_prefix(job_name)

                if prefix:
                    cursor.execute(
                        """
                        SELECT i.idimagens_cliente_obra AS imagem_id,
                            i.imagem_nome AS imagem_nome,
                            i.status_id AS status_id
                        FROM imagens_cliente_obra i
                        WHERE REPLACE(i.imagem_nome, ' ', '') LIKE %s
                        """,
                        (prefix + "%",),
                    )

                    images = list(cursor.fetchall())

            if not images:
                return {"outcome": "NO_IMAGE_MATCH"}

            if len(images) != 1:
                return {
                    "outcome": "AMBIGUOUS_IMAGE",
                    "image_ids": [row["imagem_id"] for row in images],
                }

            image = dict(images[0])

            # Um reenvio pode pertencer a uma etapa anterior ao status atual
            # da imagem. Por isso a tentativa deve ser localizada pela imagem,
            # e não pelo render da etapa atual.
            cursor.execute(
                """
                SELECT r.*, rt.id AS tentativa_id,
                    rt.render_id AS render_id,
                    rt.imagem_id AS imagem_id,
                    rt.status_id AS status_id,
                    rt.numero_tentativa AS numero_tentativa,
                    rt.criado_em AS tentativa_criada_em
                FROM render_tentativas rt
                JOIN render_alta r ON r.idrender_alta=rt.render_id
                WHERE rt.imagem_id = %s
                AND rt.ativa = 1
                AND rt.status = %s
                AND rt.deadline_job_id IS NULL
                ORDER BY rt.id DESC
                """,
                (image["imagem_id"], AGUARDANDO_JOB),
            )

            waiting = [r for r in cursor.fetchall() if r.get("finalidade", "PRODUCAO") != "ALTA_MANUAL"]

            if len(waiting) == 1:
                return {
                    "outcome": "RESEND",
                    **dict(waiting[0]),
                }

            if len(waiting) > 1:
                return {
                    "outcome": "AMBIGUOUS_WAITING_ATTEMPT",
                    **image,
                    "attempt_ids": [row["tentativa_id"] for row in waiting],
                    "render_ids": [row["render_id"] for row in waiting],
                }

            # Sem tentativa aguardando, verifica se há render na etapa atual.
            cursor.execute(
                """
                SELECT r.*, r.idrender_alta AS render_id,
                    r.status AS flow_status,
                    r.deadline_job_id AS cache_job_id
                FROM render_alta r
                WHERE r.imagem_id = %s
                AND r.status_id = %s
                ORDER BY r.idrender_alta DESC
                """,
                (image["imagem_id"], image["status_id"]),
            )

            production = [r for r in cursor.fetchall() if r.get("finalidade", "PRODUCAO") != "ALTA_MANUAL"]
            render = production[0] if production else None

            if not render:
                return {
                    "outcome": "FIRST_RENDER",
                    **image,
                }

            return {
                "outcome": "NO_WAITING_ATTEMPT",
                **image,
                "render_id": render["render_id"],
            }

    def create_first_render(
        self, candidate: dict, job_id: str, job_name: str, initial_state: str
    ) -> dict:
        """Cria atomica e exclusivamente o primeiro render de uma etapa.

        A imagem e bloqueada antes da leitura de render_alta. Isso serializa
        descobertas concorrentes para a mesma imagem; a UNIQUE(imagem_id,
        status_id) continua sendo a ultima protecao contra escritores externos.
        """
        if not valid_job_id(job_id):
            return {"outcome": "NO_IMAGE_MATCH"}
        image_id = int(candidate["imagem_id"])
        expected_status_id = int(candidate["status_id"])
        with self.database.transaction() as cursor:
            cursor.execute(
                """
                SELECT rt.id AS tentativa_id
                FROM render_tentativas rt
                WHERE rt.deadline_job_id = %s
                LIMIT 1
                FOR UPDATE
                """,
                (job_id,),
            )
            if cursor.fetchone():
                return {"outcome": "JOB_ALREADY_KNOWN"}

            cursor.execute(
                """
                SELECT i.idimagens_cliente_obra AS imagem_id,
                       i.imagem_nome AS imagem_nome,
                       i.status_id AS status_id
                FROM imagens_cliente_obra i
                WHERE i.idimagens_cliente_obra = %s
                FOR UPDATE
                """,
                (image_id,),
            )
            image = cursor.fetchone()
            if not image or int(image["status_id"]) != expected_status_id:
                return {"outcome": "NO_IMAGE_MATCH"}

            cursor.execute(
                """
                SELECT r.*, r.idrender_alta AS render_id
                FROM render_alta r
                WHERE r.imagem_id = %s AND r.status_id = %s
                FOR UPDATE
                """,
                (image_id, expected_status_id),
            )
            if any(r.get("finalidade", "PRODUCAO") != "ALTA_MANUAL" for r in cursor.fetchall()):
                # Outro processo criou o render entre a leitura da descoberta
                # e este insert. O worker deve reclassificar como reenvio.
                return {"outcome": "RACE_RENDER_EXISTS"}

            cursor.execute(
                """
                SELECT fi.colaborador_id AS responsavel_id
                FROM funcao_imagem fi
                WHERE fi.imagem_id = %s AND fi.funcao_id IN (4, 6)
                ORDER BY fi.funcao_id DESC
                LIMIT 1
                """,
                (image_id,),
            )
            responsible = cursor.fetchone()
            responsible_id = responsible["responsavel_id"] if responsible else None

            try:
                cursor.execute(
                    """
                    INSERT INTO render_alta
                        (imagem_id, responsavel_id, status_id, status, data,
                         deadline_job_id)
                    VALUES (%s, %s, %s, 'Não iniciado', NOW(), %s)
                    """,
                    (image_id, responsible_id, expected_status_id, job_id),
                )
            except Exception as exc:
                # Escritores legados podem nao respeitar o lock da imagem. A
                # chave unica protege o banco; a proxima classificacao recarrega
                # o render vencedor sem escolher uma tentativa arbitrariamente.
                if "duplicate" in str(exc).lower():
                    return {"outcome": "RACE_RENDER_EXISTS"}
                raise
            render_id = int(cursor.lastrowid)
            started = initial_state == EM_ANDAMENTO
            completed = initial_state == EM_APROVACAO
            cursor.execute(
                """
                INSERT INTO render_tentativas
                    (render_id, imagem_id, status_id, numero_tentativa,
                     deadline_job_id, deadline_job_name, status, ativa,
                     vinculado_em, iniciado_em, concluido_em)
                VALUES (%s, %s, %s, 1, %s, %s, %s, 1, NOW(),
                        IF(%s, NOW(), NULL), IF(%s, NOW(), NULL))
                """,
                (
                    render_id,
                    image_id,
                    expected_status_id,
                    job_id,
                    job_name[:255],
                    initial_state,
                    started,
                    completed,
                ),
            )
            attempt_id = int(cursor.lastrowid)
            self._insert_event_dict(
                cursor,
                attempt_id,
                "VINCULO",
                job_id,
                {"job_name": job_name, "origem": "FIRST_RENDER_CREATED"},
            )
            return {
                "outcome": "FIRST_RENDER_CREATED",
                "id": attempt_id,
                "render_id": render_id,
                "imagem_id": image_id,
                "status_id": expected_status_id,
                "numero_tentativa": 1,
                "deadline_job_id": job_id,
                "deadline_job_name": job_name,
                "status": initial_state,
                "ativa": 1,
            }

    def bind_job(self, attempt_id: int, job_id: str, job_name: str) -> bool:
        if not valid_job_id(job_id):
            return False
        with self.database.transaction() as cursor:
            cursor.execute(
                "SELECT render_id FROM render_tentativas WHERE id = %s",
                (attempt_id,),
            )
            reference = cursor.fetchone()
            if not reference:
                return False
            cursor.execute(
                "SELECT * FROM render_alta WHERE idrender_alta = %s FOR UPDATE",
                (reference["render_id"],),
            )
            referenced_render = cursor.fetchone()
            if not referenced_render or referenced_render.get("finalidade", "PRODUCAO") == "ALTA_MANUAL":
                return False
            cursor.execute(
                "SELECT * FROM render_tentativas WHERE id = %s FOR UPDATE",
                (attempt_id,),
            )
            attempt = cursor.fetchone()
            if (
                not attempt
                or int(attempt["ativa"]) != 1
                or attempt["status"] != AGUARDANDO_JOB
                or attempt["deadline_job_id"]
            ):
                return False
            cursor.execute(
                "SELECT id FROM render_tentativas WHERE deadline_job_id = %s LIMIT 1 FOR UPDATE",
                (job_id,),
            )
            if cursor.fetchone():
                return False
            cursor.execute(
                """
                UPDATE render_tentativas
                SET deadline_job_id = %s, deadline_job_name = %s,
                    status = 'VINCULADA', vinculado_em = NOW()
                WHERE id = %s
                """,
                (job_id, job_name[:255], attempt_id),
            )
            cursor.execute(
                """
                UPDATE render_alta
                SET deadline_job_id = %s
                WHERE idrender_alta = %s
                """,
                (job_id, attempt["render_id"]),
            )
            self._insert_event_dict(
                cursor,
                attempt_id,
                "VINCULO",
                job_id,
                {"job_name": job_name},
            )
            return True

    def bind_ef_submission(self, request: dict, context: dict, plan: dict) -> dict:
        """Atomic EF handoff; previous attempts retain their Job IDs."""
        with self.database.transaction() as cursor:
            cursor.execute(
                "SELECT status_id FROM imagens_cliente_obra WHERE idimagens_cliente_obra=%s FOR UPDATE",
                (request["imagem_id"],),
            )
            image = cursor.fetchone()
            if not image or int(image["status_id"]) != int(context["status_id"]):
                raise RuntimeError(
                    "A etapa da imagem mudou; o Job permanecerá suspenso."
                )
            cursor.execute(
                "SELECT * FROM render_ef_solicitacoes WHERE id=%s FOR UPDATE",
                (request["id"],),
            )
            locked = cursor.fetchone()
            if (
                not locked
                or locked["status"] != "PROCESSANDO"
                or locked["novo_job_id"] != request["novo_job_id"]
                or locked["worker_id"] != request["worker_id"]
            ):
                raise RuntimeError("A reserva mudou; o Job permanecerá suspenso.")
            cursor.execute(
                "SELECT id FROM render_ef_solicitacoes WHERE imagem_id=%s AND id<>%s AND operacao_ativa_imagem IS NOT NULL LIMIT 1 FOR UPDATE",
                (request["imagem_id"], request["id"]),
            )
            if cursor.fetchone():
                raise RuntimeError("Existe outra submissão ativa para a imagem.")
            manual = request.get("preparacao_origem") == "MANUAL_ALTA"
            render_stage = (request.get("etapa_solicitada_id") or context["status_id"]) if manual else context["status_id"]
            if manual:
                cursor.execute(
                    "SELECT * FROM render_alta WHERE idrender_alta=%s AND imagem_id=%s AND finalidade='ALTA_MANUAL' FOR UPDATE",
                    (request.get("render_ef_id"), request["imagem_id"]),
                )
                render = cursor.fetchone()
            else:
                cursor.execute(
                    "SELECT * FROM render_alta WHERE imagem_id=%s AND status_id=%s FOR UPDATE",
                    (request["imagem_id"], context["status_id"]),
                )
                production = [r for r in cursor.fetchall() if r.get("finalidade", "PRODUCAO") != "ALTA_MANUAL"]
                if len(production) > 1:
                    raise RuntimeError("Registro produtivo ambíguo; nenhum vínculo foi alterado.")
                render = production[0] if production else None
            automatic_owner = None
            if request.get("preparacao_origem") == "AUTOMATICA":
                cursor.execute(
                    "SELECT idcolaborador FROM colaborador WHERE LOWER(TRIM(nome_colaborador))='flow' AND ativo=1"
                )
                owners = cursor.fetchall()
                if len(owners) != 1 or owners[0]["idcolaborador"] != request.get(
                    "responsavel_ef_id"
                ):
                    raise RuntimeError(
                        "Colaborador Flow não localizado de maneira inequívoca."
                    )
                automatic_owner = owners[0]["idcolaborador"]
                if render and render.get("deadline_job_id") != request.get(
                    "novo_job_id"
                ):
                    raise RuntimeError(
                        "Render EF preexistente: responsável e registro preservados; revisar antes de enviar."
                    )
            if not render:
                cursor.execute(
                    "SELECT responsavel_id FROM render_alta WHERE idrender_alta=%s",
                    (request["render_origem_id"],),
                )
                owner = cursor.fetchone()
                cursor.execute(
                    ("INSERT INTO render_alta (imagem_id,status_id,responsavel_id,status,data,finalidade) VALUES (%s,%s,%s,'Não iniciado',NOW(),'ALTA_MANUAL')" if manual else "INSERT INTO render_alta (imagem_id,status_id,responsavel_id,status,data) VALUES (%s,%s,%s,'Não iniciado',NOW())"),
                    (
                        request["imagem_id"],
                        render_stage,
                        (
                            automatic_owner
                            if automatic_owner is not None
                            else owner["responsavel_id"]
                        ),
                    ),
                )
                render = {"idrender_alta": cursor.lastrowid}
            render_id = render["idrender_alta"]
            cursor.execute(
                "SELECT * FROM render_tentativas WHERE render_id=%s AND ativa=1 FOR UPDATE",
                (render_id,),
            )
            active = cursor.fetchone()
            if active and active["deadline_job_id"] == request["novo_job_id"]:
                return active
            recovery = plan.get("recovery")
            if (
                recovery
                and active
                and active["id"] == recovery["previous_attempt_id"]
                and active["deadline_job_id"] == recovery["previous_job_id"]
                and active["status"] == "ERRO"
            ):
                cursor.execute(
                    "UPDATE render_tentativas SET ativa=0,status='ENCERRADA',encerrado_em=COALESCE(encerrado_em,NOW()),motivo_encerramento='RECUPERACAO_EF' WHERE id=%s AND ativa=1 AND status='ERRO'",
                    (active["id"],),
                )
                if cursor.rowcount != 1:
                    raise RuntimeError(
                        "Tentativa anterior mudou durante a recuperação."
                    )
                self._insert_event_dict(
                    cursor,
                    active["id"],
                    "RECUPERACAO_EF",
                    active["deadline_job_id"],
                    {
                        "solicitacao_id": request["id"],
                        "novo_job_id": request["novo_job_id"],
                    },
                )
                active = None
            if active and active["status"] in {
                "VINCULADA",
                "EM_ANDAMENTO",
                "EM_APROVACAO",
                "ERRO",
                "EXCLUSAO_PENDENTE",
            }:
                raise RuntimeError(
                    "Já existe uma tentativa EF ativa. O novo Job continuará suspenso."
                )
            if (
                active
                and active["status"] == "AGUARDANDO_JOB"
                and not active["deadline_job_id"]
            ):
                attempt_id = active["id"]
                cursor.execute(
                    "UPDATE render_tentativas SET deadline_job_id=%s,deadline_job_name=%s,status='VINCULADA',vinculado_em=NOW() WHERE id=%s",
                    (request["novo_job_id"], plan["job_name"], attempt_id),
                )
            else:
                if active:
                    cursor.execute(
                        "UPDATE render_tentativas SET ativa=0,encerrado_em=COALESCE(encerrado_em,NOW()) WHERE id=%s",
                        (active["id"],),
                    )
                cursor.execute(
                    "SELECT COALESCE(MAX(numero_tentativa),0)+1 AS numero FROM render_tentativas WHERE render_id=%s",
                    (render_id,),
                )
                number = cursor.fetchone()["numero"]
                cursor.execute(
                    """INSERT INTO render_tentativas (render_id,imagem_id,status_id,numero_tentativa,deadline_job_id,deadline_job_name,status,ativa,vinculado_em)
                    VALUES (%s,%s,%s,%s,%s,%s,'VINCULADA',1,NOW())""",
                    (
                        render_id,
                        request["imagem_id"],
                        render_stage,
                        number,
                        request["novo_job_id"],
                        plan["job_name"],
                    ),
                )
                attempt_id = cursor.lastrowid
            cursor.execute(
                "UPDATE render_alta SET deadline_job_id=%s,job_folder=%s,status='Não iniciado',excluido_em=NULL,previa_jpg=NULL,has_error=0,errors=NULL WHERE idrender_alta=%s",
                (request["novo_job_id"], plan["destination"], render_id),
            )
            self._insert_event_dict(
                cursor,
                attempt_id,
                "VINCULO",
                request["novo_job_id"],
                {
                    "origem": request["origem"],
                    "solicitacao_id": request["id"],
                    "submissao_uuid": request["submissao_uuid"],
                    "snapshot_id": plan.get("snapshot_id"),
                    "tentativa_aprovada_id": plan.get("approved_attempt_id"),
                },
            )
            from deadline_ef_complements import enqueue

            if not manual:
                enqueue(cursor, request, context, plan, render_id)
            cursor.execute(
                "UPDATE render_ef_solicitacoes SET render_ef_id=%s WHERE id=%s AND novo_job_id=%s",
                (render_id, request["id"], request["novo_job_id"]),
            )
            cursor.execute("SELECT * FROM render_tentativas WHERE id=%s", (attempt_id,))
            bound = cursor.fetchone()
            if manual:
                bound["finalidade"] = "ALTA_MANUAL"
            return bound

    def record_output_issue(self, attempt: dict, message: str):
        """Audits an output failure without advancing business/approval state."""
        message = "Saída aguardando validação: " + message[:1500]
        with self.database.transaction() as cursor:
            cursor.execute(
                """UPDATE render_alta r JOIN render_tentativas rt ON rt.render_id=r.idrender_alta
                SET r.has_error=1,r.errors=%s WHERE rt.id=%s AND rt.ativa=1 AND rt.deadline_job_id=%s
                AND r.deadline_job_id=%s AND r.excluido_em IS NULL""",
                (
                    message,
                    attempt["id"],
                    attempt["deadline_job_id"],
                    attempt["deadline_job_id"],
                ),
            )
            self._insert_event_dict(
                cursor,
                attempt["id"],
                "VALIDACAO_SAIDA",
                hashlib.sha256(message.encode()).hexdigest(),
                {"message": message},
            )

    def claim_event_tuple(
        self, cursor, attempt_id: int, event_type: str, key: str, data: dict
    ) -> bool:
        cursor.execute(
            """
            INSERT IGNORE INTO render_tentativa_eventos
                (tentativa_id, tipo, chave, dados_json)
            VALUES (%s, %s, %s, %s)
            """,
            (attempt_id, event_type, key[:120], json.dumps(data, ensure_ascii=False)),
        )
        return cursor.rowcount == 1

    @staticmethod
    def release_event_tuple(cursor, attempt_id: int, event_type: str, key: str) -> None:
        """Libera uma reserva somente quando a operacao externa falhou."""
        cursor.execute(
            """
            DELETE FROM render_tentativa_eventos
            WHERE tentativa_id = %s AND tipo = %s AND chave = %s
            """,
            (attempt_id, event_type, key[:120]),
        )

    def observe_deadline_state(
        self, attempt: dict, target: str, fingerprint: str
    ) -> dict | None:
        """Monta o plano de uma observacao sem confirma-la ainda.

        A confirmacao acontece junto da atualizacao do Render. Assim, uma perda de
        conexao no meio do processamento nao marca o job como ja processado e o
        proximo ciclo pode repeti-lo com seguranca.
        """
        with self.database.transaction() as cursor:
            cursor.execute(
                """
                SELECT rt.id AS tentativa_id,
                       rt.render_id AS render_id,
                       rt.status AS tentativa_status,
                       rt.deadline_job_id AS deadline_job_id,
                       rt.ativa AS tentativa_ativa
                FROM render_tentativas rt
                WHERE rt.id = %s
                  AND rt.render_id = %s
                  AND rt.deadline_job_id = %s
                  AND rt.ativa = 1
                FOR UPDATE
                """,
                (attempt["id"], attempt["render_id"], attempt["deadline_job_id"]),
            )
            current = cursor.fetchone()
            if not current:
                return None
            previous_status = str(current["tentativa_status"])
            if not transition_allowed(previous_status, target):
                return {
                    "ignored": True,
                    "previous_status": previous_status,
                    "target": target,
                }

            cursor.execute(
                """
                SELECT dados_json
                FROM render_tentativa_eventos
                WHERE tentativa_id = %s
                  AND tipo = 'OBSERVACAO_DEADLINE'
                  AND chave = 'ATUAL'
                FOR UPDATE
                """,
                (current["tentativa_id"],),
            )
            snapshot_row = cursor.fetchone()
            previous_fingerprint = None
            if snapshot_row and snapshot_row.get("dados_json"):
                try:
                    previous_fingerprint = json.loads(snapshot_row["dados_json"]).get(
                        "fingerprint"
                    )
                except (TypeError, ValueError, json.JSONDecodeError):
                    previous_fingerprint = None

            plan = build_observation_plan(
                previous_status, target, previous_fingerprint, fingerprint
            )
            plan.update(
                {
                    "ignored": False,
                    "attempt_id": current["tentativa_id"],
                    "previous_status": previous_status,
                    "target": target,
                }
            )
            return plan

    def confirm_deadline_observation(
        self, cursor, attempt: dict, target: str, fingerprint: str
    ) -> bool:
        """Confirma a observacao dentro da mesma transacao do efeito no Flow."""
        cursor.execute(
            """
            SELECT status, ativa, deadline_job_id
            FROM render_tentativas
            WHERE id = %s
            FOR UPDATE
            """,
            (attempt["id"],),
        )
        row = cursor.fetchone()
        if (
            not row
            or int(row[1]) != 1
            or str(row[2]) != str(attempt["deadline_job_id"])
        ):
            return False
        current = str(row[0])
        if not transition_allowed(current, target):
            return False
        cursor.execute(
            """
            UPDATE render_tentativas
            SET status = %s,
                iniciado_em = IF(%s = 'EM_ANDAMENTO', COALESCE(iniciado_em, NOW()), iniciado_em),
                concluido_em = IF(%s = 'EM_APROVACAO', COALESCE(concluido_em, NOW()), concluido_em)
            WHERE id = %s
            """,
            (target, target, target, attempt["id"]),
        )
        payload = json.dumps(
            {"fingerprint": fingerprint, "state": target}, ensure_ascii=False
        )
        cursor.execute(
            """
            INSERT INTO render_tentativa_eventos
                (tentativa_id, tipo, chave, dados_json)
            VALUES (%s, 'OBSERVACAO_DEADLINE', 'ATUAL', %s)
            ON DUPLICATE KEY UPDATE dados_json = VALUES(dados_json)
            """,
            (attempt["id"], payload),
        )
        return True

    def lock_attempt_context_tuple(self, cursor, attempt: dict) -> bool:
        """Usa a mesma ordem de locks do PHP: render e depois tentativa."""
        cursor.execute(
            "SELECT idrender_alta FROM render_alta WHERE idrender_alta = %s FOR UPDATE",
            (attempt["render_id"],),
        )
        if not cursor.fetchone():
            return False
        cursor.execute(
            """
            SELECT id
            FROM render_tentativas
            WHERE id = %s AND render_id = %s AND deadline_job_id = %s AND ativa = 1
            FOR UPDATE
            """,
            (attempt["id"], attempt["render_id"], attempt["deadline_job_id"]),
        )
        return cursor.fetchone() is not None

    def apply_observed_state_tuple(self, cursor, attempt: dict, target: str) -> bool:
        cursor.execute(
            """
            SELECT status, ativa, deadline_job_id
            FROM render_tentativas
            WHERE id = %s
            FOR UPDATE
            """,
            (attempt["id"],),
        )
        row = cursor.fetchone()
        if (
            not row
            or int(row[1]) != 1
            or str(row[2]) != str(attempt["deadline_job_id"])
        ):
            return False
        current = str(row[0])
        if not transition_allowed(current, target):
            self.logger.warning(
                "state transition refused",
                extra={
                    "routine": "sync",
                    "attempt_id": attempt["id"],
                    "current": current,
                    "target": target,
                },
            )
            return False
        cursor.execute(
            """
            UPDATE render_tentativas
            SET status = %s,
                iniciado_em = IF(%s = 'EM_ANDAMENTO', COALESCE(iniciado_em, NOW()), iniciado_em),
                concluido_em = IF(%s = 'EM_APROVACAO', COALESCE(concluido_em, NOW()), concluido_em)
            WHERE id = %s
            """,
            (target, target, target, attempt["id"]),
        )
        return True

    def reconcile(self) -> dict:
        results = {"cache_fixed": 0, "commands_created": 0, "multiple_active": []}
        with self.database.transaction() as cursor:
            cursor.execute("""
                SELECT render_id, COUNT(*) AS total
                FROM render_tentativas
                WHERE ativa = 1
                GROUP BY render_id
                HAVING COUNT(*) > 1
                """)
            results["multiple_active"] = [dict(row) for row in cursor.fetchall()]

            cursor.execute("""
                UPDATE render_alta r
                JOIN render_tentativas rt
                  ON rt.render_id = r.idrender_alta AND rt.ativa = 1
                SET r.deadline_job_id = rt.deadline_job_id
                WHERE rt.deadline_job_id IS NOT NULL
                  AND NOT (r.deadline_job_id <=> rt.deadline_job_id)
                """)
            results["cache_fixed"] = cursor.rowcount

            cursor.execute("""
                INSERT INTO deadline_comandos
                    (tipo, render_id, tentativa_id, imagem_id, deadline_job_id, status, prioridade)
                SELECT 'DELETE_JOB', rt.render_id, rt.id, rt.imagem_id,
                       rt.deadline_job_id, 'PENDENTE', 50
                FROM render_tentativas rt
                WHERE rt.status = 'EXCLUSAO_PENDENTE'
                  AND rt.deadline_job_id IS NOT NULL
                ON DUPLICATE KEY UPDATE
                    atualizado_em = deadline_comandos.atualizado_em
                """)
            results["commands_created"] = cursor.rowcount
        return results

    def mark_active_job_missing(self, attempt: dict) -> bool:
        """Marca somente desaparecimento explícito; falhas temporárias ficam intactas."""
        with self.database.transaction() as cursor:
            cursor.execute(
                "SELECT idrender_alta FROM render_alta WHERE idrender_alta = %s FOR UPDATE",
                (attempt["render_id"],),
            )
            if not cursor.fetchone():
                return False
            cursor.execute(
                """
                SELECT status, ativa, deadline_job_id, iniciado_em
                FROM render_tentativas
                WHERE id = %s
                FOR UPDATE
                """,
                (attempt["id"],),
            )
            current = cursor.fetchone()
            if (
                not current
                or int(current["ativa"]) != 1
                or str(current["deadline_job_id"]) != str(attempt["deadline_job_id"])
                or current["status"] not in OPERATIONAL_STATES
            ):
                return False
            cursor.execute(
                """
                SELECT id FROM deadline_comandos
                WHERE tentativa_id = %s
                  AND tipo = 'DELETE_JOB'
                  AND status IN ('PENDENTE', 'PROCESSANDO', 'CONCLUIDO')
                LIMIT 1
                """,
                (attempt["id"],),
            )
            if cursor.fetchone():
                return False
            reason = (
                "JOB_NUNCA_ENCONTRADO_APOS_VINCULO"
                if current["status"] == "VINCULADA" and not current["iniciado_em"]
                else "JOB_REMOVIDO_EXTERNAMENTE"
            )
            cursor.execute(
                """
                UPDATE render_tentativas
                SET status = 'INCONSISTENTE', motivo_encerramento = %s
                WHERE id = %s
                """,
                (reason, attempt["id"]),
            )
            cursor.execute(
                """
                UPDATE render_alta
                SET has_error = 1,
                    errors = CONCAT_WS('\n', errors, %s)
                WHERE idrender_alta = %s AND deadline_job_id = %s
                """,
                (reason, attempt["render_id"], attempt["deadline_job_id"]),
            )
            self._insert_event_dict(
                cursor,
                attempt["id"],
                "RECONCILIACAO",
                reason,
                {"deadline_job_id": attempt["deadline_job_id"]},
            )
            return True

    @staticmethod
    def _insert_event_dict(
        cursor, attempt_id, event_type: str, key: str, data: dict
    ) -> None:
        if not attempt_id:
            return
        cursor.execute(
            """
            INSERT IGNORE INTO render_tentativa_eventos
                (tentativa_id, tipo, chave, dados_json)
            VALUES (%s, %s, %s, %s)
            """,
            (attempt_id, event_type, key[:120], json.dumps(data, ensure_ascii=False)),
        )
