"""Manual-high integration against disposable schemas; all NAS/Deadline IO is mocked."""

import json
import os
from concurrent.futures import ThreadPoolExecutor
import unittest
from unittest.mock import Mock, patch

import test_ef_auto_database as automatic
from deadline_ef_automatic import AutomaticEF
from deadline_ef_classifier import classify_image
from deadline_repository import DeadlineRepository
from deadline_snapshots import SnapshotStore, digest, normalize


@unittest.skipUnless(os.getenv("FLOW_EF_DATABASE_TESTS") == "1", "isolated MySQL opt-in")
class ManualHighDatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        automatic.AutomaticDatabaseTests.setUpClass.__func__(cls)
        with cls.db.cursor() as c:
            c.execute("ALTER TABLE render_tentativas ADD criado_em DATETIME,ADD iniciado_em DATETIME,ADD concluido_em DATETIME,ADD reprovado_em DATETIME,ADD atualizado_em DATETIME")
            for statement in (cls.root / "sql/2026-12-02_render_approved_attempt.sql").read_text(encoding="utf-8").split(";"):
                if statement.strip():
                    c.execute(statement)
            # Match the real schema's legacy production uniqueness before migration.
            c.execute("ALTER TABLE render_alta ADD UNIQUE KEY idx_imagem_status(imagem_id,status_id)")
            c.execute("ALTER TABLE render_alta ADD CONSTRAINT fk_manual_test_image FOREIGN KEY (imagem_id) REFERENCES imagens_cliente_obra(idimagens_cliente_obra)")
            migration = "\n".join(line for line in (cls.root / "sql/2026-12-10_render_manual_alta.sql").read_text(encoding="utf-8").splitlines() if not line.lstrip().startswith("--"))
            for statement in migration.split(";"):
                if statement.strip():
                    c.execute(statement)
            c.execute("INSERT INTO status_imagem VALUES (4,'R02')")

    @classmethod
    def tearDownClass(cls):
        automatic.AutomaticDatabaseTests.tearDownClass.__func__(cls)

    inspection_db = automatic.AutomaticDatabaseTests.inspection_db
    api = automatic.AutomaticDatabaseTests.api

    def setUp(self):
        automatic.AutomaticDatabaseTests.setUp(self)
        with self.db.cursor() as c:
            c.execute("DELETE FROM entregas_itens")
            c.execute("DELETE FROM entregas")
            c.execute("DELETE FROM arquivo_log WHERE id=101")
            c.execute("INSERT INTO arquivo_log VALUES (101,10,'scene.max',%s,'concluido','IMG',NOW(),100,7)", (r"Z:\2026\QA10\scene.max",))
            c.execute("UPDATE imagens_cliente_obra SET status_id=4,substatus_id=2 WHERE idimagens_cliente_obra=10")
            c.execute("UPDATE render_alta SET status_id=4,status='Aprovado',finalidade='PRODUCAO' WHERE idrender_alta=10")
            c.execute("UPDATE render_tentativas SET status_id=4 WHERE render_id=10")
        self.flag = patch.dict(os.environ, {"DEADLINE_EF_AUTO_ENABLED": "0"})
        self.flag.start()
        self.addCleanup(self.flag.stop)

    def enqueue(self, ids=(10,), **extra):
        return self.api({"endpoint": "manual-high", "action": "enqueue", "image_ids": json.dumps(ids), **extra})

    def preparation(self):
        return self.reader.rows("SELECT * FROM render_ef_preparacoes WHERE imagem_id=10 ORDER BY id DESC")[0]

    def analyze_manual(self, *, scene=None):
        scene = scene or (lambda *a: {"size": 100, "sha256": "1" * 64, "mtime_ns": 1})
        with patch("deadline_ef_automatic.classify_image", side_effect=lambda image, **kw: classify_image(
            image, **kw, file_check=lambda *a, **options: [], scene_check=scene
        )):
            self.automatic.analyze_manual(self.worker.database, self.reader, self.preparation())

    def test_r02_is_not_automatically_discovered_without_explicit_request(self):
        with patch("deadline_db.Database", return_value=self.worker.database), patch.object(self.automatic, "analyze") as analyze:
            self.automatic.cycle()
        analyze.assert_not_called()
        self.assertEqual(self.reader.rows("SELECT * FROM render_ef_preparacoes"), [])
        self.assertEqual(self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10"), [])

    def test_manual_r02_without_delivery_uses_same_queue_and_records_actor(self):
        response = self.enqueue()
        self.assertEqual(response["status"], "sucesso", response)
        self.assertTrue(response["results"][0]["ok"], response)
        self.analyze_manual()
        prep = self.preparation()
        self.assertEqual(prep["estado"], "EM_PREPARACAO", prep["mensagem"])
        req = self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE id=%s", (prep["solicitacao_id"],))[0]
        self.assertEqual(req["preparacao_origem"], "MANUAL_ALTA")
        self.assertEqual(req["criado_por"], 7)
        self.assertEqual(req["etapa_solicitada_nome"], "R02")
        self.assertIsNone(req["entrega_id"])
        self.assertIsNone(req["confirmado_em"])
        self.assertEqual(req["status"], "SNAPSHOT_PREPARAR")
        self.assertEqual(self.reader.rows("SELECT * FROM entregas"), [])
        self.worker.client.run.assert_not_called()

    def test_duplicate_manual_selection_has_one_preparation_and_one_operation(self):
        first = self.enqueue()
        second = self.enqueue()
        self.assertEqual(first["results"][0]["id"], second["results"][0]["id"])
        self.assertTrue(second["results"][0]["existing"])
        self.analyze_manual()
        self.analyze_manual()
        self.assertEqual(len(self.reader.rows("SELECT * FROM render_ef_preparacoes WHERE imagem_id=10")), 1)
        self.assertEqual(len(self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10")), 1)

    def test_multiple_images_reports_partial_results_and_enforces_permissions(self):
        result = self.enqueue((10, 2, 9999))
        self.assertEqual(result["status"], "sucesso", result)
        self.assertEqual([r["ok"] for r in result["results"]], [True, False, False])
        denied = self.enqueue((10,), actor=99)
        self.assertFalse(denied["results"][0]["ok"])
        self.assertIn("permiss", denied["results"][0]["message"])

    def test_multiple_authorized_images_and_duplicate_ids_enqueue_once_per_image(self):
        with self.db.cursor() as c:
            c.execute("INSERT INTO funcao_imagem VALUES (21,2,7,4)")
        result = self.enqueue((10, 2, 10))
        self.assertEqual([r["ok"] for r in result["results"]], [True, True], result)
        self.assertEqual(len(self.reader.rows("SELECT * FROM render_ef_preparacoes")), 2)

    def test_concurrent_manual_enqueues_are_serialized_by_image_lock(self):
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda _: self.enqueue(), range(2)))
        self.assertTrue(all(r["results"][0]["ok"] for r in responses), responses)
        self.assertEqual(len({r["results"][0]["id"] for r in responses}), 1)
        self.assertEqual(len(self.reader.rows("SELECT * FROM render_ef_preparacoes")), 1)

    def test_concurrent_manual_enqueue_and_ef_analysis_reserve_one_job(self):
        with self.db.cursor() as c:
            c.execute("UPDATE imagens_cliente_obra SET status_id=9 WHERE idimagens_cliente_obra=10")
            c.execute("INSERT INTO entregas VALUES (395,10,9,'2026-12-02',0,0,'Pendente')")
            c.execute("INSERT INTO entregas_itens VALUES (1,395,10)")
        with patch("deadline_ef_automatic.classify_image", side_effect=lambda image, **kw: classify_image(
            image, **kw, file_check=lambda *a, **k: [], scene_check=lambda *a: {"size": 100, "sha256": "1" * 64}
        )):
            with ThreadPoolExecutor(max_workers=2) as pool:
                manual = pool.submit(self.enqueue)
                auto = pool.submit(self.automatic.analyze, self.worker.database, self.reader, {"entrega_id": 395, "item_id": 1}, 38)
                self.assertTrue(manual.result()["results"][0]["ok"])
                auto.result()
            for prep in self.reader.rows("SELECT * FROM render_ef_preparacoes WHERE preparacao_origem='MANUAL_ALTA'"):
                self.automatic.analyze_manual(self.worker.database, self.reader, prep)
        self.assertEqual(len(self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10")), 1)
        self.worker.client.run.assert_not_called()

    def test_worker_consumes_explicit_manual_selection_with_automation_disabled(self):
        self.enqueue()
        with patch("deadline_db.Database", return_value=self.worker.database), patch.object(self.automatic, "analyze") as auto, patch("deadline_ef_automatic.classify_image", side_effect=lambda image, **kw: classify_image(
            image, **kw, file_check=lambda *a, **k: [], scene_check=lambda *a: {"size": 100, "sha256": "1" * 64}
        )):
            self.automatic.cycle()
        auto.assert_not_called()
        self.assertEqual(len(self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10")), 1)

    def test_stage_advance_to_ef_keeps_manual_origin_and_preserves_current_image(self):
        from deadline_ef_lifecycle import validate_current_source
        from deadline_render_ef import RenderEF
        self.enqueue()
        self.analyze_manual()
        first = self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10")[0]
        with self.db.cursor() as c:
            c.execute("UPDATE imagens_cliente_obra SET status_id=9 WHERE idimagens_cliente_obra=10")
        self.analyze_manual()
        req = self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10")[0]
        self.assertEqual(req["id"], first["id"])
        self.assertNotEqual(req["status"], "CANCELADO")
        with self.worker.database.transaction() as cursor:
            validate_current_source(cursor, req)
        context = RenderEF(self.worker).context(req)
        self.assertEqual(context["status_id"], 9)
        with self.db.cursor() as c:
            c.execute("UPDATE render_ef_solicitacoes SET status='PROCESSANDO',novo_job_id=%s,worker_id='test-auto' WHERE id=%s", ("e" * 24, req["id"]))
        req = self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE id=%s", (req["id"],))[0]
        bound = DeadlineRepository(self.worker.database, Mock()).bind_ef_submission(req, context, {"destination": r"\\192.168.0.250\renders2\QA10\ALTA_MANUAL\isolated", "job_name": "QA10_R02_ALTA_MANUAL"})
        self.assertEqual(bound["status_id"], 4)
        self.assertEqual(self.reader.rows("SELECT status_id FROM imagens_cliente_obra WHERE idimagens_cliente_obra=10")[0]["status_id"], 9)
        self.assertEqual(self.reader.rows("SELECT status FROM render_alta WHERE idrender_alta=10")[0]["status"], "Aprovado")

    def test_manual_high_rejects_invalid_csrf(self):
        response = self.enqueue(csrf="invalid")
        self.assertEqual(response["status"], "erro", response)
        self.assertEqual(self.reader.rows("SELECT * FROM render_ef_preparacoes"), [])

    def test_modified_max_records_blocker_without_request(self):
        self.enqueue()
        self.analyze_manual(scene=lambda *a: {"size": 101, "sha256": "2" * 64})
        prep = self.preparation()
        self.assertEqual(prep["estado"], "IMPEDIMENTO")
        self.assertEqual(json.loads(prep["evidencia_json"])["blocker_code"], "MAX_ALTERADO_APOS_APROVACAO")
        self.assertIsNone(prep["solicitacao_id"])

    def test_missing_snapshot_records_blocker_without_request(self):
        with self.db.cursor() as c:
            c.execute("DELETE FROM render_job_snapshots WHERE imagem_id=10")
        self.enqueue()
        self.analyze_manual()
        prep = self.preparation()
        self.assertEqual(prep["estado"], "IMPEDIMENTO")
        self.assertIn("SNAPSHOT", json.loads(prep["evidencia_json"])["blocker_code"])
        self.assertIsNone(prep["solicitacao_id"])

    def make_source_high(self):
        row = self.reader.rows("SELECT * FROM render_job_snapshots WHERE imagem_id=10")[0]
        content = json.loads(row["conteudo_json"])
        content["plugin_info"].update(RenderWidth="5000", RenderHeight="2813")
        with self.db.cursor() as c:
            c.execute("UPDATE render_job_snapshots SET conteudo_json=%s,conteudo_sha256=%s WHERE id=%s", (json.dumps(content), digest(content), row["id"]))
            c.execute("DELETE FROM arquivo_log WHERE id=101")

    def test_high_resolution_dispenses_before_any_scene_access(self):
        self.make_source_high()
        self.enqueue()
        scene = Mock(side_effect=AssertionError("Scene must not be accessed for approved high outputs"))
        self.analyze_manual(scene=scene)
        scene.assert_not_called()
        prep = self.preparation()
        self.assertEqual(prep["estado"], "DISPENSADO", prep["mensagem"])
        self.assertEqual(json.loads(prep["evidencia_json"])["decision"], "RESOLUCAO_ATENDIDA")
        self.assertIsNone(prep["solicitacao_id"])

    def test_repeated_explicit_dispense_preserves_history_without_context_collision(self):
        self.make_source_high()
        self.enqueue()
        self.analyze_manual()
        first = self.preparation()
        self.assertEqual(first["estado"], "DISPENSADO")
        self.enqueue()
        self.analyze_manual()
        self.assertEqual(self.preparation()["estado"], "DISPENSADO")
        self.assertEqual(self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10"), [])

    def test_manual_discard_restore_and_reprocess_without_delivery_preserve_audit(self):
        self.enqueue()
        self.analyze_manual()
        prep = self.preparation()
        original = self.reader.rows("SELECT * FROM render_alta WHERE idrender_alta=10")[0]
        for action in ("discard", "restore", "reprocess"):
            response = self.api({"endpoint": "preparations", "action": action, "id": prep["id"]})
            self.assertEqual(response["status"], "sucesso", response)
            current = self.preparation()
            if action == "discard":
                self.assertEqual(current["estado"], "DESCARTADO")
                self.assertEqual(current["reprocessar"], 0)
                discarded = self.api({"endpoint": "preparations", "view": "discarded"})
                self.assertTrue(any(int(row["id"]) == prep["id"] for row in discarded["items"]), discarded)
            else:
                self.assertEqual(current["reprocessar"], 1)
                self.analyze_manual()
                self.assertEqual(self.preparation()["estado"], "EM_PREPARACAO")
                self.assertEqual(self.preparation()["reprocessar"], 0)
        requests = self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10 ORDER BY id")
        self.assertEqual(len(requests), 3)
        self.assertEqual(sum(row["operacao_ativa_imagem"] is not None for row in requests), 1)
        actions = [event["action"] for event in json.loads(self.preparation()["auditoria_json"])]
        self.assertTrue(all(action in actions for action in ("manual_request", "discard", "restore", "reprocess")), actions)
        self.assertEqual(self.reader.rows("SELECT * FROM entregas"), [])
        self.assertEqual(self.reader.rows("SELECT * FROM render_alta WHERE idrender_alta=10")[0], original)

    def test_manual_history_retains_dispense_evidence_after_leaving_pending_queue(self):
        self.make_source_high()
        self.enqueue()
        self.analyze_manual()
        prep = self.preparation()
        queue = self.api({"endpoint": "preparations"})
        self.assertEqual(queue["status"], "sucesso", queue)
        self.assertFalse(any(int(row["id"]) == prep["id"] for row in queue["items"]))
        history = self.api({"endpoint": "preparations", "view": "manual_history"})
        self.assertEqual(history["status"], "sucesso", history)
        item = next(row for row in history["items"] if int(row["id"]) == prep["id"])
        self.assertEqual(item["estado"], "DISPENSADO")
        self.assertEqual(item["preparacao_origem"], "MANUAL_ALTA")
        self.assertEqual(item["evidence"]["decision"], "RESOLUCAO_ATENDIDA")
        self.assertEqual(item["evidence"]["scene_validation"], "NAO_NECESSARIA")
        self.assertEqual(int(item["criado_por"]), 7)
        self.assertEqual(item["etapa_solicitada_nome"], "R02")
        self.assertTrue(item["audit"])

    def test_bind_creates_separate_technical_render_preserving_production_and_outbox(self):
        self.enqueue()
        self.analyze_manual()
        prep = self.preparation()
        req = self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE id=%s", (prep["solicitacao_id"],))[0]
        original = self.reader.rows("SELECT * FROM render_alta WHERE idrender_alta=10")[0]
        image = self.reader.rows("SELECT * FROM imagens_cliente_obra WHERE idimagens_cliente_obra=10")[0]
        functions = self.reader.rows("SELECT * FROM funcao_imagem ORDER BY idfuncao_imagem")
        with self.db.cursor() as c:
            c.execute("UPDATE render_ef_solicitacoes SET status='PROCESSANDO',novo_job_id=%s,worker_id='test-auto' WHERE id=%s", ("e" * 24, req["id"]))
        req = self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE id=%s", (req["id"],))[0]
        plan = {"destination": r"\\192.168.0.250\renders2\QA10\ALTA_MANUAL\isolated", "job_name": "QA10_R02_ALTA_MANUAL", "snapshot_id": req["snapshot_id"], "approved_attempt_id": req["origem_tentativa_id"]}
        repo = DeadlineRepository(self.worker.database, Mock())
        attempt = repo.bind_ef_submission(req, {"status_id": 4}, plan)
        self.assertNotEqual(attempt["render_id"], 10)
        technical = self.reader.rows("SELECT * FROM render_alta WHERE idrender_alta=%s", (attempt["render_id"],))[0]
        self.assertEqual(technical["finalidade"], "ALTA_MANUAL")
        self.assertEqual(technical["status_id"], 4)
        self.assertEqual(self.reader.rows("SELECT * FROM render_alta WHERE idrender_alta=10")[0], original)
        self.assertEqual(self.reader.rows("SELECT * FROM imagens_cliente_obra WHERE idimagens_cliente_obra=10")[0], image)
        self.assertEqual(self.reader.rows("SELECT * FROM funcao_imagem ORDER BY idfuncao_imagem"), functions)
        self.assertEqual(self.reader.rows("SELECT * FROM render_ef_complementos"), [])
        active = [a for a in repo.active_attempts() if a["id"] == attempt["id"]]
        self.assertEqual(len(active), 1)
        self.assertEqual(active[0]["status"], "VINCULADA")
        self.assertEqual(active[0]["finalidade"], "ALTA_MANUAL")
        req["render_ef_id"] = attempt["render_id"]
        self.assertEqual(repo.bind_ef_submission(req, {"status_id": 4}, plan)["id"], attempt["id"])

    def test_simultaneous_manual_and_automatic_share_one_reservation(self):
        self.enqueue()
        self.analyze_manual()
        req = self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10")[0]
        with self.db.cursor() as c:
            c.execute("UPDATE imagens_cliente_obra SET status_id=9 WHERE idimagens_cliente_obra=10")
            c.execute("INSERT INTO entregas VALUES (395,10,9,'2026-12-02',0,0,'Pendente')")
            c.execute("INSERT INTO entregas_itens VALUES (1,395,10)")
        automatic.AutomaticDatabaseTests.analyze(self)
        self.assertEqual(len(self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10")), 1)
        auto = self.reader.rows("SELECT * FROM render_ef_preparacoes WHERE preparacao_origem='AUTOMATICA'")[0]
        self.assertEqual(auto["solicitacao_id"], req["id"], auto)
        self.assertEqual(auto["estado"], "EM_PREPARACAO")

    def test_migration_preserves_legacy_and_production_uniqueness(self):
        import pymysql
        old = self.reader.rows("SELECT preparacao_origem,etapa_solicitada_id FROM render_ef_solicitacoes WHERE id IN (1,2) ORDER BY id")
        self.assertEqual([r["preparacao_origem"] for r in old], ["MANUAL", "MANUAL"])
        self.assertTrue(all(r["etapa_solicitada_id"] is None for r in old))
        with self.db.cursor() as c:
            with self.assertRaises(pymysql.IntegrityError):
                c.execute("INSERT INTO render_alta (imagem_id,status_id,responsavel_id,status) VALUES (10,4,7,'Aprovado')")
            c.execute("INSERT INTO render_alta (imagem_id,status_id,responsavel_id,status,finalidade) VALUES (10,4,7,'Aprovado','ALTA_MANUAL')")
            c.execute("INSERT INTO render_alta (imagem_id,status_id,responsavel_id,status,finalidade) VALUES (10,4,7,'Aprovado','ALTA_MANUAL')")

    def completed_manual_high(self):
        self.enqueue()
        self.analyze_manual()
        req = self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10")[0]
        source = self.reader.rows("SELECT * FROM render_job_snapshots WHERE id=%s", (req["snapshot_id"],))[0]
        content = json.loads(source["conteudo_json"])
        plan = {"destination": r"\\192.168.0.250\renders2\QA10\ALTA_MANUAL\isolated", "job_name": "QA10_R02_ALTA_MANUAL", "snapshot_id": req["snapshot_id"], "approved_attempt_id": req["origem_tentativa_id"],
                "old_width": 1920, "old_height": 1080, "width": 5000, "height": 2813, "frames": "0", "required_outputs": ["RenderOutput"],
                "outputs": {"RenderOutput": r"\\192.168.0.250\renders2\QA10\ALTA_MANUAL\isolated\approved_R02.png"}}
        with self.db.cursor() as c:
            c.execute("UPDATE render_ef_solicitacoes SET status='PROCESSANDO',novo_job_id=%s,worker_id='test-auto',plano_json=%s WHERE id=%s", ("e" * 24, json.dumps(plan), req["id"]))
        req = self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE id=%s", (req["id"],))[0]
        bound = DeadlineRepository(self.worker.database, Mock()).bind_ef_submission(req, {"status_id": 4}, plan)
        content.update(attempt_id=bound["id"], job_id="e" * 24)
        content["plugin_info"].update(plan["outputs"], RenderWidth="5000", RenderHeight="2813")
        SnapshotStore(self.worker.database).commit(bound, {"content": content, "sha256": digest(content),
            "normalized": normalize(content["job_info"], content["plugin_info"], content["metadata"]), "origin": "DEADLINE_ATIVO", "state": "CAPTURADO"})
        with self.db.cursor() as c:
            c.execute("UPDATE render_tentativas SET status='APROVADA',motivo_encerramento='APROVADA_NO_FLOW',ativa=0,encerrado_em=NOW() WHERE id=%s", (bound["id"],))
            c.execute("UPDATE render_alta SET status='Aprovado',tentativa_aprovada_id=%s WHERE idrender_alta=%s", (bound["id"], bound["render_id"]))
            c.execute("UPDATE render_ef_solicitacoes SET status='CONCLUIDO' WHERE id=%s", (req["id"],))
            c.execute("UPDATE imagens_cliente_obra SET status_id=9 WHERE idimagens_cliente_obra=10")
            c.execute("INSERT INTO entregas VALUES (395,10,9,'2026-12-02',0,0,'Pendente')")
            c.execute("INSERT INTO entregas_itens VALUES (1,395,10)")
        return req, bound

    def test_later_ef_delivery_reuses_approved_manual_high_exact_origin(self):
        req, bound = self.completed_manual_high()
        seen = []
        scene = Mock(side_effect=AssertionError("Reuse must not open the MAX"))
        def files(plugin, frames, resolution, **options):
            seen.append((plugin["RenderOutput"], tuple(resolution)))
            return [{"path": plugin["RenderOutput"], "width": resolution[0], "height": resolution[1]}]
        with patch("deadline_ef_automatic.classify_image", side_effect=lambda image, **kw: classify_image(
            image, **kw, file_check=files, scene_check=scene
        )):
            self.automatic.analyze(self.worker.database, self.reader, {"entrega_id": 395, "item_id": 1}, 38)
        self.assertEqual(seen, [(r"\\192.168.0.250\renders2\QA10\ALTA_MANUAL\isolated\approved_R02.png", (5000, 2813))])
        scene.assert_not_called()
        auto = self.reader.rows("SELECT * FROM render_ef_preparacoes WHERE preparacao_origem='AUTOMATICA'")[0]
        self.assertEqual(auto["estado"], "DISPENSADO", auto["mensagem"])
        self.assertEqual(json.loads(auto["evidencia_json"])["decision"], "RESOLUCAO_ATENDIDA")
        self.assertEqual(len(self.reader.rows("SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10")), 1)

    def test_new_revision_never_reuses_previous_manual_high(self):
        self.completed_manual_high()
        with self.db.cursor() as c:
            c.execute("INSERT INTO status_imagem VALUES (5,'R03') ON DUPLICATE KEY UPDATE nome_status='R03'")
            c.execute("INSERT INTO render_alta (imagem_id,status_id,responsavel_id,status) VALUES (10,5,7,'Aprovado')")
            source_id = c.lastrowid
            c.execute("INSERT INTO render_tentativas (render_id,imagem_id,status_id,numero_tentativa,deadline_job_id,ativa,status,motivo_encerramento) VALUES (%s,10,5,1,%s,0,'APROVADA','APROVADA_NO_FLOW')", (source_id, "f" * 24))
        automatic.AutomaticDatabaseTests.analyze(self)
        auto = self.reader.rows("SELECT * FROM render_ef_preparacoes WHERE preparacao_origem='AUTOMATICA'")[0]
        self.assertEqual(auto["estado"], "IMPEDIMENTO", auto)
        self.assertEqual(json.loads(auto["evidencia_json"])["render_origem_id"], source_id)
        self.assertNotEqual(json.loads(auto["evidencia_json"])["decision"], "RESOLUCAO_ATENDIDA")


if __name__ == "__main__":
    unittest.main()
