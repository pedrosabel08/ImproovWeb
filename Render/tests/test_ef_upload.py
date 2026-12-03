import hashlib
import hmac
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import requests
from deadline_ef_upload import upload
from deadline_scene import fingerprint


class UploadTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.scene = Path(self.temp.name)/'scene.max'
        self.scene.write_bytes(b'synthetic approved MAX')
        self.fp = fingerprint(str(self.scene))
        self.row = {'solicitacao_id': 17, 'payload_json': json.dumps({'source':r'\\192.168.0.250\clientes\2026\QA\scene.max','fingerprint':self.fp})}
        env = patch.dict(os.environ, {'FLOW_EF_UPLOAD_URL':'https://flow.example/flow/ImproovWeb/upload_enqueue.php','FLOW_EF_UPLOAD_SECRET':'s'*48})
        env.start(); self.addCleanup(env.stop)
        mapper = patch('deadline_ef_upload.nas_scene_path',return_value=str(self.scene))
        mapper.start(); self.addCleanup(mapper.stop)

    def test_streaming_multipart_and_signed_existing_intake(self):
        def post(url, **kw):
            prepared = requests.Request('POST',url,data=kw['data'],headers=kw['headers']).prepare()
            self.assertNotIn('Transfer-Encoding',prepared.headers)
            body = b''.join(kw['data'])
            self.assertEqual(len(body),int(kw['headers']['Content-Length']))
            self.assertIn(self.scene.read_bytes(),body)
            self.assertIn(b'name="arquivo_final"',body)
            self.assertFalse(kw['allow_redirects'])
            stamp = kw['headers']['X-Flow-EF-Time']
            expected = hmac.new(b's'*48,f'17.{stamp}.{self.fp["sha256"]}'.encode(),hashlib.sha256).hexdigest()
            self.assertEqual(kw['headers']['X-Flow-EF-Signature'],expected)
            return Mock(json=lambda:{'status':'sucesso','solicitacao_id':17})
        upload(self.row,post=post,check=fingerprint)

    def test_changed_source_rejected_before_http(self):
        self.scene.write_bytes(b'changed source')
        post = Mock()
        with self.assertRaisesRegex(RuntimeError,'alterado'):
            upload(self.row,post=post,check=fingerprint)
        post.assert_not_called()

    def test_missing_source(self):
        self.scene.unlink()
        with self.assertRaises(FileNotFoundError):
            upload(self.row,post=Mock(),check=fingerprint)

    def test_source_changes_midstream_never_sends_closing_boundary(self):
        def post(url,**kw):
            iterator = iter(kw['data']); next(iterator); next(iterator)
            self.scene.write_bytes(b'changed during stream')
            with self.assertRaisesRegex(RuntimeError,'mudou'):
                next(iterator)
            raise RuntimeError('partial HTTP upload')
        with self.assertRaisesRegex(RuntimeError,'partial HTTP'):
            upload(self.row,post=post,check=fingerprint)

    def test_failed_vps_response_not_confirmed(self):
        with self.assertRaisesRegex(RuntimeError,'não confirmado'):
            upload(self.row,post=Mock(return_value=Mock(json=lambda:{'status':'erro'})),check=fingerprint)

    def test_https_and_secret_required(self):
        for env in [{'FLOW_EF_UPLOAD_URL':'http://flow.example/upload_enqueue.php'},{'FLOW_EF_UPLOAD_SECRET':'short'}]:
            with patch.dict(os.environ,env),self.assertRaisesRegex(RuntimeError,'Configure'):
                upload(self.row,post=Mock(),check=fingerprint)


if __name__ == '__main__': unittest.main()
