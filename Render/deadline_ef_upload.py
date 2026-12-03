"""Upload MAX bytes to the existing VPS intake; runs inside DeadlineWorker only."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import hmac
import json
import os
import time
from urllib.parse import urlparse
import uuid

import requests

from deadline_scene import assert_scene_access, nas_scene_path


def upload(row, *, post=requests.post, check=assert_scene_access):
    url = os.getenv("FLOW_EF_UPLOAD_URL", "")
    secret = os.getenv("FLOW_EF_UPLOAD_SECRET", "")
    parsed = urlparse(url)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or not parsed.path.endswith("/upload_enqueue.php")
        or len(secret) < 32
    ):
        raise RuntimeError(
            "Configure FLOW_EF_UPLOAD_URL HTTPS e FLOW_EF_UPLOAD_SECRET com ao menos 32 caracteres."
        )
    payload = json.loads(row["payload_json"])
    path = nas_scene_path(payload["source"])
    fp = payload["fingerprint"]
    actual = check(path)
    if any(actual[k] != fp[k] for k in ("size", "sha256", "mtime_ns")):
        raise RuntimeError(
            "MAX alterado desde a identificação para submissão; envio impedido."
        )
    boundary = "FlowEF" + uuid.uuid4().hex
    head = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="arquivo_final"; filename="scene.max"\r\nContent-Type: application/octet-stream\r\n\r\n'
    ).encode()
    tail = f"\r\n--{boundary}--\r\n".encode()
    stamp = str(int(time.time()))
    identity = str(row["solicitacao_id"])
    signature = hmac.new(
        secret.encode(), f'{identity}.{stamp}.{fp["sha256"]}'.encode(), hashlib.sha256
    ).hexdigest()

    def body():
        yield head
        digest = hashlib.sha256()
        size = 0
        before = os.stat(path)
        with open(path, "rb") as source:
            for block in iter(lambda: source.read(4 * 1024 * 1024), b""):
                digest.update(block)
                size += len(block)
                yield block
        after = os.stat(path)
        if (
            size != fp["size"]
            or digest.hexdigest() != fp["sha256"]
            or after.st_mtime_ns != fp["mtime_ns"]
            or (before.st_size, before.st_mtime_ns)
            != (after.st_size, after.st_mtime_ns)
        ):
            raise RuntimeError(
                "MAX mudou durante o envio; upload incompleto descartado."
            )
        yield tail

    class MultipartBody:
        def __len__(self):
            return len(head) + fp["size"] + len(tail)

        def __iter__(self):
            return body()

    response = post(
        url,
        data=MultipartBody(),
        headers={
            "Content-Type": "multipart/form-data; boundary=" + boundary,
            "Content-Length": str(len(head) + fp["size"] + len(tail)),
            "X-Flow-EF-Request": identity,
            "X-Flow-EF-Time": stamp,
            "X-Flow-EF-Signature": signature,
        },
        timeout=(15, 900),
        allow_redirects=False,
    )
    response.raise_for_status()
    data = response.json()
    if data.get("status") != "sucesso" or int(data.get("solicitacao_id", 0)) != int(
        identity
    ):
        raise RuntimeError("Recebimento do MAX na VPS não confirmado.")


class EFUpload:
    def __init__(self, worker):
        self.worker = worker
        self.pool = None
        self.future = None
        self.next_run = 0

    def tick(self):
        if (self.future and not self.future.done()) or time.monotonic() < self.next_run:
            return
        self.next_run = time.monotonic() + 30
        if self.pool is None:
            self.pool = ThreadPoolExecutor(
                max_workers=1, thread_name_prefix="ef-upload"
            )
        self.future = self.pool.submit(self.cycle)

    def cycle(self):
        from deadline_db import Database

        db = Database(self.worker.settings, self.worker.logger)
        locked = False
        try:
            with db.transaction() as c:
                c.execute(
                    "SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='render_ef_complementos'"
                )
                if not c.fetchone():
                    return
                c.execute("SELECT GET_LOCK('flow_ef_upload',0) AS acquired")
                locked = bool(c.fetchone()["acquired"])
                if not locked:
                    return
                c.execute(
                    "SELECT c.* FROM render_ef_complementos c JOIN render_ef_solicitacoes s ON s.id=c.solicitacao_id WHERE s.render_ef_id IS NOT NULL AND s.novo_job_id IS NOT NULL AND c.arquivo_status='PENDENTE' AND c.staged_path IS NULL AND c.envio_tentar_em<=NOW() ORDER BY c.envio_tentar_em LIMIT 1"
                )
                row = c.fetchone()
                if not row:
                    return
                c.execute(
                    "UPDATE render_ef_complementos SET envio_tentar_em=NOW()+INTERVAL 5 MINUTE WHERE solicitacao_id=%s",
                    (row["solicitacao_id"],),
                )
            try:
                upload(row)
            except Exception as exc:
                with db.transaction() as c:
                    message = str(exc)[:2000]
                    c.execute(
                        "UPDATE render_ef_complementos SET arquivo_erro=%s WHERE solicitacao_id=%s AND staged_path IS NULL AND arquivo_status='PENDENTE'",
                        (message, row["solicitacao_id"]),
                    )
                    if row.get("arquivo_erro") != message:
                        c.execute(
                            "INSERT INTO render_ef_eventos (solicitacao_id,etapa,status,mensagem) VALUES (%s,'ARQUIVO_EF','ERRO',%s)",
                            (row["solicitacao_id"], message),
                        )
                self.worker.logger.exception(
                    "EF MAX upload failed; submitted render preserved",
                    extra={"request_id": row["solicitacao_id"]},
                )
        except Exception:
            self.worker.logger.exception(
                "EF upload queue unavailable; monitoring continues"
            )
        finally:
            if locked:
                try:
                    with db.transaction() as c:
                        c.execute("SELECT RELEASE_LOCK('flow_ef_upload')")
                except Exception:
                    pass
            db.close()
