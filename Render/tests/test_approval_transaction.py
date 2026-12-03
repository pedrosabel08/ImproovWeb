"""Opt-in integration against a disposable LOCAL MySQL/MariaDB instance.

FLOW_APPROVAL_LOCAL_TEST=1 FLOW_APPROVAL_TEST_PORT=<local port>
python -B -m unittest discover -s Render/tests -p test_approval_transaction.py -v

Never loads .env, never contacts Deadline, never starts a server. Creates and drops
only a random flow_approval_test_<hex> schema on literal loopback.
"""
from contextlib import contextmanager
import json
import logging
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import unittest
import uuid

RENDER = Path(__file__).resolve().parents[1]
ROOT = RENDER.parent
sys.path.insert(0, str(RENDER))

PHP_APPROVE = r'''<?php
if (PHP_SAPI !== 'cli' || getenv('FLOW_APPROVAL_LOCAL_TEST') !== '1') exit(90);
$schema = getenv('FLOW_APPROVAL_TEST_SCHEMA');
if (!preg_match('/^flow_approval_test_[a-f0-9]{32}$/D', $schema)) exit(91);
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$conn = new mysqli('127.0.0.1', 'root', getenv('FLOW_APPROVAL_TEST_PASSWORD') ?: '', $schema, (int)getenv('FLOW_APPROVAL_TEST_PORT'));
$conn->set_charset('utf8mb4');
require getenv('FLOW_APPROVAL_TEST_RENDER_DIR') . '/deadline_flow.php';
$renderId = (int)getenv('FLOW_APPROVAL_TEST_RENDER_ID');
$conn->begin_transaction();
try {
    // Same surrounding transaction and ordering as Render/ajax.php approval.
    $conn->query("UPDATE render_alta SET status='Aprovado' WHERE idrender_alta={$renderId}");
    $result = deadline_flow_approve_locked($conn, $renderId);
    $inside = $conn->query("SELECT status,tentativa_aprovada_id FROM render_alta WHERE idrender_alta={$renderId}")->fetch_assoc();
    if (getenv('FLOW_APPROVAL_TEST_ROLLBACK') === '1') $conn->rollback();
    else $conn->commit();
    echo json_encode(['result'=>$result,'inside'=>$inside], JSON_THROW_ON_ERROR);
} catch (Throwable $error) {
    $conn->rollback();
    file_put_contents('php://stderr', $error->getMessage());
    exit(1);
}
'''


class LocalDatabase:
    def __init__(self, connection):
        self.connection = connection

    @contextmanager
    def transaction(self, dict_rows=True):
        import pymysql
        try:
            with self.connection.cursor(pymysql.cursors.DictCursor if dict_rows else pymysql.cursors.Cursor) as cursor:
                yield cursor
            self.connection.commit()
        except Exception:
            self.connection.rollback()
            raise


@unittest.skipUnless(os.getenv('FLOW_APPROVAL_LOCAL_TEST') == '1', 'Opt-in disposable local DB required')
class ApprovalTransactionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import pymysql
        # Fixed loopback host; no imported production settings.
        cls.port = int(os.environ['FLOW_APPROVAL_TEST_PORT'])
        if not 1024 <= cls.port <= 65535:
            raise RuntimeError('Explicit unprivileged local test port required')
        cls.php = os.getenv('FLOW_APPROVAL_TEST_PHP') or shutil.which('php') or r'C:\xampp\php\php.exe'
        cls.connection = pymysql.connect(host='127.0.0.1', port=cls.port, user='root', password=os.getenv('FLOW_APPROVAL_TEST_PASSWORD',''),
                                        charset='utf8mb4', autocommit=False,
                                        cursorclass=pymysql.cursors.DictCursor,
                                        connect_timeout=3, read_timeout=10, write_timeout=10)
        cls.schema = 'flow_approval_test_' + uuid.uuid4().hex
        if not re.fullmatch(r'flow_approval_test_[a-f0-9]{32}', cls.schema):
            raise RuntimeError('Unsafe test schema')
        with cls.connection.cursor() as cursor:
            cursor.execute(f'CREATE DATABASE `{cls.schema}` CHARACTER SET utf8mb4')
            cursor.execute(f'USE `{cls.schema}`')
            cursor.execute('CREATE TABLE imagens_cliente_obra (idimagens_cliente_obra INT PRIMARY KEY) ENGINE=InnoDB')
            cursor.execute('CREATE TABLE status_imagem (idstatus INT PRIMARY KEY) ENGINE=InnoDB')
            cursor.execute('CREATE TABLE render_alta (idrender_alta INT PRIMARY KEY,imagem_id INT,status_id INT,status VARCHAR(255),deadline_job_id VARCHAR(64),excluido_em DATETIME,data DATETIME,responsavel_id INT) ENGINE=InnoDB')
            baseline = (ROOT / 'sql/2026-07-13_deadline_continuous_worker.sql').read_text(encoding='utf-8').split('\nSET\n', 1)[0]
            cls.run_sql(cursor, baseline)
            cls.run_sql(cursor, (ROOT / 'sql/2026-12-02_render_approved_attempt.sql').read_text(encoding='utf-8'))
            cursor.execute('CREATE TABLE snapshot_fixture (id INT PRIMARY KEY,tentativa_id BIGINT UNSIGNED,sha256 CHAR(64),FOREIGN KEY(tentativa_id) REFERENCES render_tentativas(id) ON DELETE RESTRICT) ENGINE=InnoDB')
            cursor.execute('INSERT INTO imagens_cliente_obra VALUES (10),(20)')
            cursor.execute('INSERT INTO status_imagem VALUES (2)')
            cursor.execute("ALTER TABLE status_imagem ADD nome_status VARCHAR(30) NOT NULL DEFAULT 'R00'")
        cls.connection.commit()

    @staticmethod
    def run_sql(cursor, source):
        source = '\n'.join(line for line in source.splitlines() if not line.lstrip().startswith('--'))
        for statement in source.split(';'):
            if statement.strip():
                cursor.execute(statement)

    @classmethod
    def tearDownClass(cls):
        try:
            with cls.connection.cursor() as cursor:
                cursor.execute(f'DROP DATABASE `{cls.schema}`')
        finally:
            cls.connection.close()

    def fixture(self, render_id, image=10, job=None, manual=False):
        with self.connection.cursor() as cursor:
            cursor.execute("INSERT INTO render_alta (idrender_alta,imagem_id,status_id,status,deadline_job_id) VALUES (%s,%s,2,'Em aprovação',%s)", (render_id,image,job))
            cursor.execute("INSERT INTO render_tentativas (render_id,imagem_id,status_id,numero_tentativa,deadline_job_id,status,ativa) VALUES (%s,%s,2,1,%s,%s,1)", (render_id,image,job,'CONCLUIDA_MANUALMENTE' if manual else 'EM_APROVACAO'))
            attempt_id = cursor.lastrowid
            cursor.execute("INSERT INTO snapshot_fixture VALUES (%s,%s,%s)", (render_id,attempt_id,'f'*64))
        self.connection.commit()
        return attempt_id

    def approve(self, render_id, rollback=False):
        env = dict(os.environ, FLOW_APPROVAL_TEST_SCHEMA=self.schema,
                   FLOW_APPROVAL_TEST_RENDER_DIR=str(RENDER),
                   FLOW_APPROVAL_TEST_RENDER_ID=str(render_id),
                   FLOW_APPROVAL_TEST_ROLLBACK='1' if rollback else '0')
        result = subprocess.run([self.php], input=PHP_APPROVE, text=True, capture_output=True,
                                env=env, timeout=10, check=True)
        return json.loads(result.stdout)

    def row(self, sql, params=()):
        # End the previous repeatable-read view before checking PHP's commit.
        self.connection.commit()
        with self.connection.cursor() as cursor:
            cursor.execute(sql, params)
            return cursor.fetchone()

    def test_approval_and_delete_preserve_pointer_and_history(self):
        from deadline_repository import DeadlineRepository
        attempt = self.fixture(101, job='a'*24)
        result = self.approve(101)
        self.assertEqual(int(result['inside']['tentativa_aprovada_id']), attempt)
        self.assertEqual(self.row('SELECT tentativa_aprovada_id FROM render_alta WHERE idrender_alta=101')['tentativa_aprovada_id'], attempt)
        command_id = result['result']['command']['id']
        with self.connection.cursor() as cursor:
            cursor.execute("UPDATE deadline_comandos SET status='PROCESSANDO',bloqueado_por='isolated-test' WHERE id=%s", (command_id,))
        self.connection.commit()
        repository = DeadlineRepository(LocalDatabase(self.connection), logging.getLogger('isolated-approval'))
        self.assertTrue(repository.finish_delete(command_id, 'isolated-test', 'fixture-only; no Deadline command executed'))
        row = self.row('SELECT tentativa_aprovada_id,deadline_job_id FROM render_alta WHERE idrender_alta=101')
        self.assertEqual(row['tentativa_aprovada_id'], attempt)
        self.assertIsNone(row['deadline_job_id'])
        self.assertEqual(self.row('SELECT status,motivo_encerramento FROM render_tentativas WHERE id=%s', (attempt,)), {'status':'ENCERRADA','motivo_encerramento':'APROVADA_NO_FLOW'})
        self.assertEqual(self.row('SELECT sha256 FROM snapshot_fixture WHERE id=101')['sha256'], 'f'*64)
        self.assertEqual(self.approve(101)['result']['tentativa_id'], attempt)
        self.assertEqual(self.row('SELECT COUNT(*) total FROM render_tentativas WHERE render_id=101')['total'], 1)

    def test_rollback_reverts_pointer_status_attempt_and_queue(self):
        attempt = self.fixture(102, job='b'*24)
        result = self.approve(102, rollback=True)
        self.assertEqual(int(result['inside']['tentativa_aprovada_id']), attempt)
        row = self.row('SELECT status,tentativa_aprovada_id FROM render_alta WHERE idrender_alta=102')
        self.assertEqual(row, {'status':'Em aprovação','tentativa_aprovada_id':None})
        self.assertEqual(self.row('SELECT status,ativa FROM render_tentativas WHERE id=%s', (attempt,)), {'status':'EM_APROVACAO','ativa':1})
        self.assertEqual(self.row('SELECT COUNT(*) total FROM deadline_comandos WHERE render_id=102')['total'], 0)

    def test_manual_approval_without_job_keeps_same_identity(self):
        attempt = self.fixture(103, manual=True)
        self.assertEqual(self.approve(103)['result']['tentativa_id'], attempt)
        self.assertEqual(self.approve(103)['result']['tentativa_id'], attempt)
        self.assertEqual(self.row('SELECT tentativa_aprovada_id FROM render_alta WHERE idrender_alta=103')['tentativa_aprovada_id'], attempt)
        self.assertEqual(self.row('SELECT COUNT(*) total FROM render_tentativas WHERE render_id=103')['total'], 1)
        self.assertEqual(self.row('SELECT COUNT(*) total FROM deadline_comandos WHERE render_id=103')['total'], 0)

    def test_composite_foreign_key_rejects_other_render_or_image(self):
        import pymysql
        attempt = self.fixture(104, job='c'*24)
        self.fixture(105, image=20, job='d'*24)
        with self.connection.cursor() as cursor:
            with self.assertRaises(pymysql.err.IntegrityError):
                cursor.execute('UPDATE render_alta SET tentativa_aprovada_id=%s WHERE idrender_alta=105', (attempt,))
        self.connection.rollback()
        self.approve(104)
        with self.connection.cursor() as cursor:
            with self.assertRaises(pymysql.err.IntegrityError):
                cursor.execute('UPDATE render_alta SET imagem_id=20 WHERE idrender_alta=104')
        self.connection.rollback()

    def test_inconsistent_attempt_image_rolls_back_entire_approval(self):
        attempt = self.fixture(106, job='e'*24)
        # Legacy corruption is possible before the new pointer is populated:
        # attempt.image and render.image each reference valid images independently.
        with self.connection.cursor() as cursor:
            cursor.execute('UPDATE render_tentativas SET imagem_id=20 WHERE id=%s', (attempt,))
        self.connection.commit()
        with self.assertRaises(subprocess.CalledProcessError) as caught:
            self.approve(106)
        self.assertIn('mesmo render e imagem', caught.exception.stderr)
        self.assertEqual(self.row('SELECT status,tentativa_aprovada_id FROM render_alta WHERE idrender_alta=106'), {'status':'Em aprovação','tentativa_aprovada_id':None})
        self.assertEqual(self.row('SELECT status,ativa FROM render_tentativas WHERE id=%s', (attempt,)), {'status':'EM_APROVACAO','ativa':1})
        self.assertEqual(self.row('SELECT COUNT(*) total FROM deadline_comandos WHERE render_id=106')['total'], 0)


if __name__ == '__main__':
    unittest.main()
