"""Opt-in actual MySQL queue lifecycle, always in a disposable schema."""
import json
import os
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
from concurrent.futures import Future
import unittest
import threading
from concurrent.futures import ThreadPoolExecutor

import test_ef_database as legacy
from test_snapshots import fixture
from deadline_ef_automatic import AutomaticEF, Reader
from deadline_snapshots import SnapshotStore, digest, normalize
from deadline_render_ef import RenderEF


@unittest.skipUnless(os.getenv('FLOW_EF_DATABASE_TESTS')=='1','isolated MySQL opt-in')
class AutomaticDatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        legacy.DatabaseTests.setUpClass.__func__(cls)
        with cls.db.cursor() as c:
            c.execute((cls.root/'sql/2026-12-03_render_ef_complementos.sql').read_text())
            for sql in (cls.root/'sql/2026-12-02_render_ef_automatic.sql').read_text().split(';'):
                if sql.strip():c.execute(sql)
            c.execute('ALTER TABLE imagens_cliente_obra ADD substatus_id INT')
            c.execute('ALTER TABLE imagens_cliente_obra ADD tipo_imagem VARCHAR(100) NULL')
            c.execute('ALTER TABLE obra ADD status_obra INT DEFAULT 0')
            c.execute('ALTER TABLE render_alta ADD job_folder TEXT')
            c.execute('ALTER TABLE render_alta MODIFY idrender_alta INT NOT NULL AUTO_INCREMENT, ADD data DATETIME, ADD previa_jpg TEXT')
            c.execute('ALTER TABLE render_tentativas ADD deadline_job_name VARCHAR(255),ADD vinculado_em DATETIME,ADD encerrado_em DATETIME')
            c.execute('CREATE TABLE render_tentativa_eventos (tentativa_id BIGINT UNSIGNED,tipo VARCHAR(50),chave VARCHAR(120),dados_json LONGTEXT,UNIQUE KEY(tentativa_id,tipo,chave))')
            c.execute("CREATE TABLE colaborador (idcolaborador INT PRIMARY KEY,nome_colaborador VARCHAR(100),ativo INT)")
            c.execute("INSERT INTO colaborador VALUES (38,'Flow',1)")
            c.execute('CREATE TABLE usuario (idusuario INT,idcolaborador INT,nivel_acesso INT,ativo INT)')
            c.execute('INSERT INTO usuario VALUES (1,7,1,1)')
            c.execute('CREATE TABLE deadline_comandos (id INT,deadline_job_id CHAR(24),tipo VARCHAR(40),status VARCHAR(40))')
            c.execute("CREATE TABLE entregas (id INT PRIMARY KEY,obra_id INT,status_id INT,created_at DATETIME,arquivada INT DEFAULT 0,em_hold INT DEFAULT 0,status VARCHAR(50))")
            c.execute('CREATE TABLE entregas_itens (id INT PRIMARY KEY,entrega_id INT,imagem_id INT)')

    @classmethod
    def tearDownClass(cls): legacy.DatabaseTests.tearDownClass.__func__(cls)
    inspection_db=legacy.DatabaseTests.inspection_db
    api=legacy.DatabaseTests.api

    def setUp(self):
        with self.db.cursor() as c:
            c.execute('DELETE FROM render_ef_complementos')
            c.execute('DELETE FROM render_ef_preparacoes')
            c.execute('DELETE FROM render_tentativa_eventos')
            c.execute('UPDATE render_ef_solicitacoes SET render_ef_id=NULL')
            c.execute('DELETE FROM render_alta WHERE idrender_alta>10')
        legacy.DatabaseTests.setUp(self)
        with self.db.cursor() as c:
            c.execute('DELETE FROM entregas_itens');c.execute('DELETE FROM entregas')
            c.execute('UPDATE imagens_cliente_obra SET tipo_imagem=NULL')
            c.execute("INSERT INTO entregas VALUES (395,10,9,'2026-12-02',0,0,'Pendente')")
            c.execute('INSERT INTO entregas_itens VALUES (1,395,10)')
            c.execute("UPDATE colaborador SET nome_colaborador='Flow'")
            c.execute('SELECT * FROM render_tentativas WHERE render_id=10');cols=[d[0] for d in c.description];attempt=dict(zip(cols,c.fetchone()))
        content=fixture();content.update(attempt_id=attempt['id'],job_id=attempt['deadline_job_id']);content['auxiliaries']=[]
        content['plugin_info']={k:v.replace('QA_TEST','QA10') if isinstance(v,str) else v for k,v in content['plugin_info'].items()}
        content['plugin_info'].update(RenderWidth='1920',RenderHeight='1080')
        content['plugin_info']['SceneFile'] = r'Z:\2026\QA10\scene.max'
        content['scene_evidence'] = {'path': content['plugin_info']['SceneFile'], 'fingerprint': {'size':100,'sha256':'1'*64}}
        db=self.inspection_db();db.close=lambda:None
        SnapshotStore(db).commit(attempt,{'content':content,'sha256':digest(content),'normalized':normalize(content['job_info'],content['plugin_info'],content['metadata']),'origin':'DEADLINE_ATIVO','state':'CAPTURADO'})
        self.worker=SimpleNamespace(database=db,settings=SimpleNamespace(worker_id='test-auto'),logger=Mock(),client=Mock(),business=Mock())
        self.reader=Reader(db);self.automatic=AutomaticEF(self.worker)
        self.env=patch.dict(os.environ,{'DEADLINE_EF_AUTO_DELIVERY_IDS':'395','DEADLINE_EF_AUTO_ACTIVATED_AT':'','DEADLINE_EF_SNAPSHOT_ENABLED':'1'});self.env.start();self.addCleanup(self.env.stop)

    def analyze(self,selected=True):
        with patch('deadline_ef_automatic.classify_image', wraps=__import__('deadline_ef_classifier').classify_image) as classifier, patch('deadline_ef_classifier.check_outputs'):
            # Explicitly inject only NAS output validation. All DB decisions remain real.
            from deadline_ef_classifier import classify_image
            classifier.side_effect=lambda image,**kw:classify_image(image,**kw,file_check=lambda *a,**k:[],scene_check=lambda *a:{'size':100,'sha256':'1'*64,'mtime_ns':1})
            with patch('deadline_ef_automatic.select_scene',return_value=(101,{'path':r'\\192.168.0.250\clientes\2026\QA10\scene.max','fingerprint':{'size':100,'sha256':'1'*64,'mtime_ns':1}})) as scene:
                if not selected:
                    classifier.side_effect=lambda image,**kw:{'decision':'IMPEDIMENTO','manual_max_allowed':True,'reason':'Aguardando seleção manual do MAX','snapshot_id':self.reader.rows('SELECT id FROM render_job_snapshots')[0]['id'],'render_origem_id':10,'tentativa_id':self.reader.rows('SELECT id FROM render_tentativas WHERE render_id=10')[0]['id'],'deadline_job_id':'d'*24}
                self.automatic.analyze(self.worker.database,self.reader,{'entrega_id':395,'item_id':1},38)

    def test_planta_humanizada_is_hidden_and_revalidation_rejects_it(self):
        from deadline_ef_automatic import validate_delivery_context
        self.analyze()
        with self.db.cursor() as c:
            c.execute("UPDATE imagens_cliente_obra SET tipo_imagem=' Planta Humanizada ' WHERE idimagens_cliente_obra=10")
        self.assertEqual(self.api({'endpoint':'preparations'})['items'], [])
        with self.worker.database.transaction() as cursor:
            with self.assertRaises(RuntimeError):
                validate_delivery_context(cursor, {'imagem_id': 10, 'responsavel_ef_id': 38})

    def test_positive_preparation_queue_and_authorization_audit(self):
        self.analyze();self.analyze()
        rows=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')
        self.assertEqual(len(rows),1);req=rows[0]
        self.assertEqual(req['responsavel_ef_id'],38);self.assertIsNone(req['arquivo_confirmado_por']);self.assertIsNone(req['confirmado_por'])
        ef=RenderEF(self.worker);completed=Future();completed.set_result({'size':100,'sha256':'1'*64,'mtime_ns':1});ef.file_pool=Mock();ef.file_pool.submit.return_value=completed
        self.assertTrue(ef.process_one())
        with self.db.cursor() as c:c.execute("UPDATE render_ef_solicitacoes SET atualizado_em=NOW()-INTERVAL 10 SECOND WHERE id=%s",(req['id'],))
        self.assertTrue(ef.process_one())
        req=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE id=%s',(req['id'],))[0]
        self.assertEqual(req['status'],'PRONTO',req['mensagem'])
        listed=self.api({'endpoint':'preparations'})
        self.assertEqual(listed['status'],'sucesso',listed)
        self.assertEqual(listed['items'][0]['estado'],'PRONTO')
        self.worker.client.run.assert_not_called()
        with self.db.cursor() as c:c.execute("UPDATE deadline_workers SET detalhes='{\"snapshot_flow_enabled\":true,\"ef_submit_enabled\":true}'")
        import hashlib
        result=self.api({'action':'confirm','render_id':10,'request_id':req['id'],'plan_hash':hashlib.sha256(req['plano_json'].encode()).hexdigest()})
        self.assertEqual(result['status'],'sucesso',result)
        authorized=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE id=%s',(req['id'],))[0]
        self.assertEqual(authorized['confirmado_por'],7);self.assertEqual(authorized['responsavel_ef_id'],38)
        self.assertEqual(authorized['status'],'EXECUTAR_V2')
        # Full existing execute path, with external Deadline and NAS checks mocked.
        from deadline_repository import DeadlineRepository
        self.worker.repository=DeadlineRepository(self.worker.database,Mock())
        self.worker.process_first_render=Mock()
        def fake_submit(request,plan,context):
            ef.revalidate_nas(request,plan)
            ef.update(request,'SUBMETENDO','Submissão isolada simulada',novo_job_id='e'*24)
            return 'e'*24
        ef.submit=Mock(side_effect=fake_submit)
        ef.validate=Mock(return_value=(SimpleNamespace(success=True,output='mock'),{'Status':'Suspended'}))
        ef.command=Mock()
        self.worker.client.get_job.return_value=(SimpleNamespace(success=True,output='mock'),{'Status':'Active'})
        self.worker.client.get_tasks.return_value=(SimpleNamespace(success=True),{})
        with patch.dict(os.environ,{'DEADLINE_EF_SUBMIT_ENABLED':'1'}),patch('deadline_nas_submission.assert_scene_access',return_value={'size':100,'sha256':'1'*64,'mtime_ns':1}):
            self.assertTrue(ef.process_one())
        final=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE id=%s',(req['id'],))[0]
        self.assertEqual(final['status'],'CONCLUIDO',final['mensagem'])
        complements=self.reader.rows('SELECT * FROM render_ef_complementos WHERE solicitacao_id=%s',(req['id'],))
        self.assertEqual(len(complements),1)
        payload=json.loads(complements[0]['payload_json'])
        self.assertEqual(payload['actor'],7)
        self.assertEqual(payload['owner'],38)
        self.assertEqual(payload['fingerprint']['sha256'],'1'*64)
        self.assertEqual(complements[0]['atribuicao_status'],'PENDENTE')
        self.assertEqual(complements[0]['arquivo_status'],'PENDENTE')
        owner=self.reader.rows('SELECT responsavel_id,status FROM render_alta WHERE idrender_alta=%s',(final['render_ef_id'],))[0]
        self.assertEqual(owner['responsavel_id'],38)
        self.assertEqual(owner['status'],'Não iniciado')
        self.assertEqual(self.reader.rows('SELECT responsavel_id FROM render_alta WHERE idrender_alta=10')[0]['responsavel_id'],7)
        ef.submit.assert_called_once();self.worker.process_first_render.assert_called_once()

    def test_archived_delivery_invalidates_only_unapproved_preparation(self):
        self.analyze()
        from deadline_ef_automatic import validate_delivery_context
        req=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')[0]
        with self.db.cursor() as c:c.execute('UPDATE entregas SET arquivada=1 WHERE id=395')
        with self.worker.database.transaction() as c:
            with self.assertRaisesRegex(RuntimeError,'vínculo'):validate_delivery_context(c,req)
        self.automatic.invalidate(self.reader,'FROM entregas_itens ei WHERE 0=1',[])
        self.assertEqual(self.reader.rows('SELECT status FROM render_ef_solicitacoes WHERE id=%s',(req['id'],))[0]['status'],'CANCELADO')

    def test_cycle_detects_delivery_and_restart_is_idempotent(self):
        with patch('deadline_db.Database',return_value=self.worker.database),patch.object(self.automatic,'analyze',wraps=self.automatic.analyze) as analyze,patch('deadline_ef_automatic.classify_image',return_value={'decision':'IMPEDIMENTO','manual_max_allowed':True,'reason':'snapshot sem hash','snapshot_id':self.reader.rows('SELECT id FROM render_job_snapshots')[0]['id'],'render_origem_id':10,'deadline_job_id':'d'*24,'tentativa_id':self.reader.rows('SELECT id FROM render_tentativas WHERE render_id=10')[0]['id']}):
            self.automatic.cycle();self.assertEqual(analyze.call_count,1)
            restarted=AutomaticEF(self.worker);restarted.cycle()
        self.assertEqual(len(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')),1)

    def test_manual_max_partial_cancel_and_no_recreation(self):
        self.analyze(selected=False)
        req=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')[0]
        self.assertEqual(req['status'],'AGUARDANDO_MAX')
        result=self.api({'action':'cancel','render_id':10,'request_id':req['id']});self.assertEqual(result['status'],'sucesso',result)
        self.analyze();self.assertEqual(len(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')),1)
        result=self.api({'action':'reprocess','render_id':10,'request_id':req['id']})
        self.assertEqual(result['status'],'sucesso',result)
        self.assertEqual(result['request']['status'],'AGUARDANDO_MAX')

    def test_missing_flow_blocks_without_request(self):
        from classify_ef import delivery_dataset
        with patch('deadline_ef_automatic.classify_image',return_value={'decision':'NECESSITA_RENDER','reason':'need','snapshot_id':1}):
            self.automatic.analyze(self.worker.database,self.reader,{'entrega_id':395,'item_id':1},None)
        self.assertEqual(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10'),[])
        self.assertIn('Flow',self.reader.rows('SELECT * FROM render_ef_preparacoes')[0]['mensagem'])

    def test_dispensed_has_zero_writes(self):
        before=self.reader.rows('SELECT * FROM render_alta')
        for decision in ['RESOLUCAO_ATENDIDA','RENDER_EXISTENTE']:
            with patch('deadline_ef_automatic.classify_image',return_value={'decision':decision}):
                self.automatic.analyze(self.worker.database,self.reader,{'entrega_id':395,'item_id':1},38)
        self.assertEqual(self.reader.rows('SELECT * FROM render_ef_preparacoes'),[])
        self.assertEqual(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10'),[])
        self.assertEqual(self.reader.rows('SELECT * FROM render_alta'),before)

    def high_snapshot(self):
        snapshot=self.reader.rows('SELECT * FROM render_job_snapshots')[0]
        content=json.loads(snapshot['conteudo_json'])
        content['plugin_info'].update(RenderWidth='5000',RenderHeight='2813')
        content.pop('scene_evidence',None)
        with self.db.cursor() as c:
            c.execute('UPDATE render_job_snapshots SET conteudo_json=%s,conteudo_sha256=%s WHERE id=%s',
                      (json.dumps(content),digest(content),snapshot['id']))

    def test_high_real_classifier_has_zero_business_writes_and_logs_result(self):
        self.high_snapshot()
        tables=('render_alta','render_tentativas','render_ef_solicitacoes','imagens_cliente_obra','funcao_imagem')
        before={t:self.reader.rows('SELECT * FROM '+t) for t in tables}
        with patch('deadline_ef_classifier.verify_scene',side_effect=AssertionError('MAX must not be read')) as scene:
            self.analyze();self.analyze()
        scene.assert_not_called()
        self.assertEqual({t:self.reader.rows('SELECT * FROM '+t) for t in tables},before)
        self.assertEqual(self.reader.rows('SELECT * FROM render_ef_preparacoes'),[])
        self.worker.logger.info.assert_called()
        self.worker.client.run.assert_not_called()

    def test_reprocessing_high_closes_old_blocker_and_request_without_duplicates(self):
        self.analyze(selected=False)
        preparation=self.reader.rows('SELECT * FROM render_ef_preparacoes')[0]
        request=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')[0]
        audit=[{'actor':7,'attempt_id':request['origem_tentativa_id'],'evidence':'Resolução manual anterior preservada.'}]
        with self.db.cursor() as c:
            c.execute("UPDATE render_ef_preparacoes SET auditoria_json=%s,reprocessar=1 WHERE id=%s",(json.dumps(audit),preparation['id']))
        self.high_snapshot()
        tables=('render_alta','render_tentativas','imagens_cliente_obra','funcao_imagem')
        before={t:self.reader.rows('SELECT * FROM '+t) for t in tables}
        with patch('deadline_ef_classifier.verify_scene',side_effect=AssertionError('MAX must not be read')) as scene:
            self.analyze();self.analyze()
        scene.assert_not_called()
        rows=self.reader.rows('SELECT * FROM render_ef_preparacoes')
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]['estado'],'DISPENSADO')
        self.assertFalse(rows[0]['reprocessar'])
        self.assertEqual(json.loads(rows[0]['auditoria_json']),audit)
        requests=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')
        self.assertEqual(len(requests),1)
        self.assertEqual(requests[0]['status'],'CANCELADO')
        self.assertFalse(requests[0]['novo_job_id'])
        self.assertEqual({t:self.reader.rows('SELECT * FROM '+t) for t in tables},before)
        self.assertEqual(self.api({'endpoint':'preparations'})['items'],[])
        self.worker.client.run.assert_not_called()

    def test_dispense_does_not_cancel_authorized_submitted_or_uncertain_request(self):
        self.analyze()
        request=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')[0]
        self.high_snapshot()
        for protection in ('confirmado_em','submissao_iniciada_em','novo_job_id'):
            with self.subTest(protection=protection):
                with self.db.cursor() as c:
                    c.execute("UPDATE render_ef_solicitacoes SET status='PRONTO',confirmado_em=NULL,submissao_iniciada_em=NULL,novo_job_id=NULL WHERE id=%s",(request['id'],))
                    if protection=='novo_job_id': c.execute('UPDATE render_ef_solicitacoes SET novo_job_id=%s WHERE id=%s',('e'*24,request['id']))
                    elif protection=='confirmado_em': c.execute('UPDATE render_ef_solicitacoes SET confirmado_em=NOW() WHERE id=%s',(request['id'],))
                    else: c.execute('UPDATE render_ef_solicitacoes SET submissao_iniciada_em=NOW() WHERE id=%s',(request['id'],))
                    c.execute('UPDATE render_ef_preparacoes SET reprocessar=1 WHERE imagem_id=10')
                before=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE id=%s',(request['id'],))[0]
                self.analyze()
                self.assertEqual(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE id=%s',(request['id'],))[0],before)
                self.assertEqual(len(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')),1)
                self.worker.client.run.assert_not_called()

    def test_manual_and_automatic_preparation_share_image_reservation(self):
        import uuid
        with ThreadPoolExecutor(max_workers=2) as pool:
            automatic=pool.submit(self.analyze)
            manual=pool.submit(self.api,{'action':'prepare','render_id':10,'origin':'NAS','file_id':101,'client_key':str(uuid.uuid4()),'file_confirmed':'1'})
            automatic.result();response=manual.result()
        self.assertEqual(response['status'],'sucesso',response)
        self.assertEqual(len(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')),1)

    def test_multiple_worker_instances_share_database_advisory_lock(self):
        import pymysql
        from deadline_db import Database
        entered=threading.Event();release=threading.Event()
        def make_db(*args):
            db=Database(self.worker.settings,Mock())
            db.connection=pymysql.connect(**{**self.config,'autocommit':False})
            return db
        def pause_analysis(*args):entered.set();release.wait(5)
        second=AutomaticEF(self.worker)
        with patch('deadline_db.Database',side_effect=make_db),patch.object(self.automatic,'analyze',side_effect=pause_analysis) as first,patch.object(second,'analyze') as other,ThreadPoolExecutor(max_workers=1) as pool:
            future=pool.submit(self.automatic.cycle)
            try:
                self.assertTrue(entered.wait(5));second.cycle();other.assert_not_called()
            finally:release.set();future.result()
            first.assert_called_once()

    def test_new_ambiguous_approval_invalidates_unapproved_plan_without_guessing(self):
        self.analyze()
        req=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')[0]
        with self.db.cursor() as c:
            c.execute("INSERT INTO render_tentativas (render_id,imagem_id,status_id,numero_tentativa,deadline_job_id,ativa,status,motivo_encerramento) VALUES (10,10,3,2,%s,0,'APROVADA','APROVADA_NO_FLOW')",('f'*24,))
        self.analyze()
        old=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE id=%s',(req['id'],))[0]
        self.assertEqual(old['status'],'CANCELADO')
        self.assertEqual(len(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')),1)
        self.assertEqual(self.reader.rows("SELECT * FROM render_ef_preparacoes WHERE estado='IMPEDIMENTO'")[0]['solicitacao_id'],None)

    def test_failed_preflight_returns_to_review_without_submitting(self):
        self.analyze()
        req=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')[0]
        with self.db.cursor() as c:c.execute("UPDATE render_ef_solicitacoes SET status='EXECUTAR_V2',confirmado_por=7,confirmado_em=NOW() WHERE id=%s",(req['id'],))
        ef=RenderEF(self.worker)
        with patch.object(ef,'execute',side_effect=RuntimeError('MAX alterado depois da autorização')):
            self.assertTrue(ef.process_one())
        result=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE id=%s',(req['id'],))[0]
        self.assertEqual(result['status'],'ERRO');self.assertIsNone(result['confirmado_em'])
        self.assertIsNone(result['submissao_iniciada_em']);self.worker.client.run.assert_not_called()
        listed=self.api({'endpoint':'preparations'})
        self.assertEqual(listed['items'][0]['estado'],'IMPEDIMENTO')

    def test_ambiguous_attempt_resolution_is_explicit_and_audited(self):
        self.resolution_reprocessing(high=False)

    def test_resolved_high_resolution_retires_blocker_across_context_hash(self):
        self.resolution_reprocessing(high=True)

    def resolution_reprocessing(self, high):
        with self.db.cursor() as c:
            c.execute('ALTER TABLE render_alta ADD tentativa_aprovada_id BIGINT UNSIGNED NULL')
            c.execute("INSERT INTO cargo VALUES (1,'Gerente')");c.execute('INSERT INTO usuario_cargo VALUES (1,1)')
            c.execute("INSERT INTO render_tentativas (render_id,imagem_id,status_id,numero_tentativa,deadline_job_id,ativa,status,motivo_encerramento) VALUES (10,10,3,2,%s,0,'APROVADA','APROVADA_NO_FLOW')",('f'*24,))
        try:
            self.analyze()
            blocked=self.reader.rows("SELECT * FROM render_ef_preparacoes WHERE estado='IMPEDIMENTO'")[0]
            attempt=self.reader.rows('SELECT id FROM render_tentativas WHERE render_id=10 ORDER BY numero_tentativa')[0]['id']
            response=self.api({'endpoint':'preparations','action':'resolve','id':blocked['id'],'attempt_id':attempt,'evidence':'Artefato aprovado e conferido manualmente na homologação isolada.'})
            self.assertEqual(response['status'],'sucesso',response)
            self.assertEqual(self.reader.rows('SELECT tentativa_aprovada_id FROM render_alta WHERE idrender_alta=10')[0]['tentativa_aprovada_id'],attempt)
            audit=self.reader.rows('SELECT auditoria_json FROM render_ef_preparacoes WHERE id=%s',(blocked['id'],))[0]['auditoria_json']
            self.assertEqual(json.loads(audit)[0]['actor'],7)
            candidates=self.api({'endpoint':'preparations','action':'candidates','id':blocked['id']})
            self.assertEqual(candidates['status'],'sucesso',candidates)
            self.assertEqual([int(c['id']) for c in candidates['items']],[attempt])
            self.assertEqual(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10'),[])
            if high:
                snapshot=self.reader.rows('SELECT * FROM render_job_snapshots')[0]
                content=json.loads(snapshot['conteudo_json']);content['plugin_info'].update(RenderWidth='5000',RenderHeight='2813')
                content.pop('scene_evidence',None)
                with self.db.cursor() as c:
                    c.execute('UPDATE render_job_snapshots SET conteudo_json=%s,conteudo_sha256=%s WHERE id=%s',(json.dumps(content),digest(content),snapshot['id']))
            self.analyze()
            preparations=self.reader.rows('SELECT * FROM render_ef_preparacoes ORDER BY id')
            self.assertEqual(len(preparations),2)
            self.assertNotEqual(preparations[0]['contexto_sha256'],preparations[1]['contexto_sha256'])
            self.assertEqual(preparations[0]['estado'],'INVALIDADO')
            self.assertTrue(all(not p['reprocessar'] for p in preparations))
            self.assertEqual(json.loads(preparations[1]['auditoria_json']),json.loads(audit))
            self.assertEqual(preparations[1]['estado'],'DISPENSADO' if high else 'EM_PREPARACAO')
            self.analyze()
            self.assertEqual(len(self.reader.rows('SELECT * FROM render_ef_preparacoes')),2)
            self.assertEqual(len(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')),0 if high else 1)
            visible=self.api({'endpoint':'preparations'})['items']
            self.assertEqual(len(visible),0 if high else 1)
            if not high:
                request=self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10')[0]
                # Explicit reprocessing keeps the approved pointer/audit and never
                # creates two active requests, even when replacing a prepared plan.
                with self.db.cursor() as c:c.execute("UPDATE render_ef_solicitacoes SET status='PRONTO' WHERE id=%s",(request['id'],))
                response=self.api({'endpoint':'preparations','action':'reprocess','id':preparations[1]['id']})
                self.assertEqual(response['status'],'sucesso',response)
                self.analyze();self.analyze()
                self.assertEqual(len(self.reader.rows('SELECT * FROM render_ef_solicitacoes WHERE imagem_id=10 AND operacao_ativa_imagem IS NOT NULL')),1)
                self.assertEqual(self.reader.rows('SELECT tentativa_aprovada_id FROM render_alta WHERE idrender_alta=10')[0]['tentativa_aprovada_id'],attempt)
        finally:
            with self.db.cursor() as c:
                c.execute('ALTER TABLE render_alta DROP COLUMN tentativa_aprovada_id')
                c.execute('DELETE FROM usuario_cargo');c.execute('DELETE FROM cargo')


if __name__=='__main__':unittest.main()
