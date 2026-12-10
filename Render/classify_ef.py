"""Explicit CLI homologation only. No scheduler hook, preparation or Deadline calls."""

from __future__ import annotations
import argparse
import hashlib
import json
from contextlib import contextmanager
from pathlib import Path
import sys

from deadline_ef_classifier import classify_delivery
from deadline_snapshots import decode_snapshot


class ReadOnlyReader:
    def __init__(self, connection):
        self.connection = connection

    def rows(self, sql, params=()):
        if not sql.lstrip().upper().startswith(("SELECT ", "SHOW ")):
            raise ValueError("O classificador aceita somente consultas de leitura.")
        with self.connection.cursor() as cursor:
            cursor.execute(sql, params)
            return list(cursor.fetchall())


@contextmanager
def read_only_snapshot(connection):
    # Read-only is enforced by MySQL as well as the query wrapper.
    with connection.cursor() as cursor:
        cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        cursor.execute("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY")
    try:
        yield ReadOnlyReader(connection)
    finally:
        connection.rollback()


def delivery_dataset(reader, delivery_id):
    deliveries = reader.rows("SELECT * FROM entregas WHERE id=%s", (delivery_id,))
    if len(deliveries) != 1:
        raise ValueError("Entrega indisponível.")
    delivery = deliveries[0]
    stages = reader.rows(
        "SELECT nome_status FROM status_imagem WHERE idstatus=%s",
        (delivery["status_id"],),
    )
    if not stages or stages[0]["nome_status"].strip().upper() != "EF":
        raise ValueError("A entrega selecionada não é EF.")
    images = reader.rows(
        """SELECT ei.id entrega_item_id,i.idimagens_cliente_obra imagem_id,
        i.imagem_nome,i.tipo_imagem,i.status_id,i.substatus_id,i.obra_id,s.nome_status,o.nomenclatura
        FROM entregas_itens ei JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=ei.imagem_id
        JOIN obra o ON o.idobra=i.obra_id JOIN status_imagem s ON s.idstatus=i.status_id
        WHERE ei.entrega_id=%s ORDER BY ei.id""",
        (delivery_id,),
    )
    if any(i["obra_id"] != delivery["obra_id"] for i in images):
        raise ValueError("Item de entrega vinculado a outra obra.")
    return image_dataset(reader, images, delivery=delivery)


def image_dataset(reader, images, *, delivery=None):
    """The same technical dataset for a delivery or explicitly selected images."""
    data = {"delivery": delivery, "images": images}
    ids = tuple(i["imagem_id"] for i in images)
    for key, table in [
        ("renders", "render_alta"),
        ("attempts", "render_tentativas"),
        ("snapshots", "render_job_snapshots"),
        ("requests", "render_ef_solicitacoes"),
        ("captures", "render_job_snapshot_capturas"),
    ]:
        data[key] = (
            reader.rows(
                "SELECT * FROM "
                + table
                + " WHERE imagem_id IN ("
                + ",".join(["%s"] * len(ids))
                + ")",
                ids,
            )
            if ids
            else []
        )
    stages = {
        s["idstatus"]: s["nome_status"]
        for s in reader.rows("SELECT idstatus,nome_status FROM status_imagem")
    }
    for render in data["renders"]:
        render["stage_name"] = stages.get(render.get("status_id"), "")
    data["files"] = (
        reader.rows(
            "SELECT al.*,fi.imagem_id,fi.funcao_id FROM arquivo_log al JOIN funcao_imagem fi ON fi.idfuncao_imagem=al.funcao_imagem_id WHERE fi.imagem_id IN ("
            + ",".join(["%s"] * len(ids))
            + ")",
            ids,
        )
        if ids
        else []
    )
    return data


def fingerprint_dataset(data):
    return hashlib.sha256(
        json.dumps(data, sort_keys=True, default=str, ensure_ascii=False).encode()
    ).hexdigest()


def diagnose_approvals(reader):
    renders = reader.rows(
        """SELECT r.* FROM render_alta r WHERE r.status='Aprovado' AND r.excluido_em IS NULL
        AND (SELECT COUNT(*) FROM render_tentativas rt WHERE rt.render_id=r.idrender_alta
        AND rt.imagem_id=r.imagem_id AND rt.deadline_job_id IS NOT NULL
        AND (rt.status='APROVADA' OR rt.motivo_encerramento='APROVADA_NO_FLOW')
        AND (r.deadline_job_id IS NULL OR r.deadline_job_id='' OR r.deadline_job_id=rt.deadline_job_id))>1
        ORDER BY r.idrender_alta"""
    )
    diagnostic = []
    for render in renders:
        attempts = reader.rows(
            """SELECT * FROM render_tentativas WHERE render_id=%s AND imagem_id=%s
            AND deadline_job_id IS NOT NULL AND (status='APROVADA' OR motivo_encerramento='APROVADA_NO_FLOW')""",
            (render["idrender_alta"], render["imagem_id"]),
        )
        candidates = [
            a
            for a in attempts
            if not render.get("deadline_job_id")
            or render["deadline_job_id"] == a["deadline_job_id"]
        ]
        snapshots = reader.rows(
            "SELECT * FROM render_job_snapshots WHERE imagem_id=%s",
            (render["imagem_id"],),
        )
        evidence = []
        for attempt in candidates:
            saved = [s for s in snapshots if s["tentativa_id"] == attempt["id"]]
            states = []
            for snapshot in saved:
                try:
                    decode_snapshot(snapshot)
                    states.append(
                        {
                            "id": snapshot["id"],
                            "integrity": True,
                            "state": snapshot["estado"],
                        }
                    )
                except Exception as error:
                    states.append(
                        {"id": snapshot["id"], "integrity": False, "error": str(error)}
                    )
            evidence.append(
                {
                    "attempt_id": attempt["id"],
                    "job_id": attempt["deadline_job_id"],
                    "status": attempt["status"],
                    "reason": attempt["motivo_encerramento"],
                    "snapshots": states,
                }
            )
        diagnostic.append(
            {
                "render_id": render["idrender_alta"],
                "image_id": render["imagem_id"],
                "approved_pointer": render.get("tentativa_aprovada_id"),
                "candidates": evidence,
                "regularization": "REVISÃO_HUMANA_COM_EVIDÊNCIA; não escolher por data, não apagar histórico",
            }
        )
    return {
        "renders": len(diagnostic),
        "images": len({r["image_id"] for r in diagnostic}),
        "records": diagnostic,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--delivery", type=int, required=True)
    parser.add_argument("--diagnose-approvals", action="store_true")
    parser.add_argument(
        "--output",
        type=Path,
        help="Arquivo JSON local; nenhum resultado é salvo no banco.",
    )
    args = parser.parse_args()
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
    from database_config import database_config
    import pymysql

    connection = pymysql.connect(
        **database_config(),
        cursorclass=pymysql.cursors.DictCursor,
        autocommit=False,
        connect_timeout=15,
        read_timeout=30,
    )
    try:
        with read_only_snapshot(connection) as reader:
            observed = reader.rows("SELECT NOW() observed_at")[0]["observed_at"]
            data = delivery_dataset(reader, args.delivery)
            result = classify_delivery(data)
            result["observed_at_database"] = observed
            result["data_sha256_before"] = fingerprint_dataset(data)
            if args.diagnose_approvals:
                result["approval_diagnostic"] = diagnose_approvals(reader)
        # Independent fresh transaction: background workers may legitimately change states.
        with read_only_snapshot(connection) as reader:
            after = delivery_dataset(reader, args.delivery)
            result["data_sha256_after"] = fingerprint_dataset(after)
        result["tracked_rows_unchanged"] = (
            result["data_sha256_before"] == result["data_sha256_after"]
        )
    finally:
        connection.close()
    serialized = json.dumps(result, indent=2, ensure_ascii=False, default=str)
    if args.output:
        args.output.write_text(serialized + "\n", encoding="utf-8")
    print(
        json.dumps(
            {
                "delivery": args.delivery,
                "summary": result["summary"],
                "tracked_rows_unchanged": result["tracked_rows_unchanged"],
                "output": str(args.output) if args.output else None,
            },
            ensure_ascii=False,
        )
        if args.output
        else serialized
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
