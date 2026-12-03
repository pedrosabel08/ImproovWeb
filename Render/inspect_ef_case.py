"""Bounded, read-only EF investigation. Keeps raw evidence outside the web root."""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from database_config import database_config
from classify_ef import read_only_snapshot
from deadline_snapshots import decode_snapshot
import pymysql


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", type=int, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    if args.output.resolve().is_relative_to(root):
        parser.error("Evidence must be outside the web root.")
    connection = pymysql.connect(
        **database_config(),
        cursorclass=pymysql.cursors.DictCursor,
        connect_timeout=15,
        read_timeout=30
    )
    try:
        with read_only_snapshot(connection) as reader:
            data = {
                "image": reader.rows(
                    "SELECT * FROM imagens_cliente_obra WHERE idimagens_cliente_obra=%s",
                    (args.image,),
                )
            }
            data["files"] = reader.rows(
                "SELECT al.*,fi.funcao_id FROM arquivo_log al JOIN funcao_imagem fi ON fi.idfuncao_imagem=al.funcao_imagem_id WHERE fi.imagem_id=%s ORDER BY al.criado_em DESC,al.id DESC",
                (args.image,),
            )
            for key, table in [
                ("renders", "render_alta"),
                ("attempts", "render_tentativas"),
                ("snapshots", "render_job_snapshots"),
                ("preparations", "render_ef_preparacoes"),
                ("requests", "render_ef_solicitacoes"),
            ]:
                data[key] = reader.rows(
                    "SELECT * FROM " + table + " WHERE imagem_id=%s", (args.image,)
                )
            data["stages"] = reader.rows("SELECT * FROM status_imagem")
        args.output.write_text(
            json.dumps(data, default=str, ensure_ascii=False, indent=2), encoding="utf8"
        )
        print(
            json.dumps(
                {
                    "output": str(args.output),
                    "counts": {k: len(v) for k, v in data.items()},
                },
                ensure_ascii=False,
            )
        )
    finally:
        connection.close()


if __name__ == "__main__":
    main()
