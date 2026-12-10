"""Explicit high-resolution requests: local fixtures, no database or farm writes."""
import copy
import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import test_ef_identity as identity
from test_snapshots import fixture, record, request
from deadline_ef_automatic import AutomaticEF, context_hash
from deadline_ef_classifier import classify_image
from deadline_ef_identity import select_approved_render
from deadline_nas_submission import snapshot_plan
from deadline_render_ef import RenderEF
from deadline_snapshots import digest


class ManualHighTests(unittest.TestCase):
    def data(self, width=1920, height=1080):
        image, groups = identity.CurrentIdentityTests().data(width, height)
        image.update(nome_status='R02', status_id=5)
        groups['renders'][0].update(stage_name='R02', status_id=5)
        groups['attempts'][0]['status_id'] = 5
        groups['files'][0].update(nome_arquivo='final-IMG-ALT-R02.max', caminho=groups['files'][0]['caminho'].replace('R03', 'R02'))
        row = groups['snapshots'][0]
        content = json.loads(row['conteudo_json'])
        content['plugin_info']['SceneFile'] = content['plugin_info']['SceneFile'].replace('R03', 'R02')
        content['scene_evidence']['path'] = content['plugin_info']['SceneFile']
        row.update(conteudo_json=json.dumps(content), conteudo_sha256=digest(content))
        return image, groups

    def classify(self, image, groups, **kwargs):
        return classify_image(image, **groups, manual=kwargs.pop('manual', True),
                              file_check=kwargs.pop('file_check', Mock(return_value=[])),
                              scene_check=kwargs.pop('scene_check', Mock(return_value={'sha256':'1'*64,'size':100})), **kwargs)

    def test_r02_is_only_eligible_when_explicitly_manual_without_delivery(self):
        image, groups = self.data()
        before = copy.deepcopy((image, groups))
        self.assertEqual(self.classify(image, groups, manual=False)['decision'], 'IMPEDIMENTO')
        result = self.classify(image, groups)
        self.assertEqual(result['decision'], 'NECESSITA_RENDER', result)
        self.assertEqual(result['revision'], 'R02')
        self.assertNotIn('entrega_id', image)
        self.assertEqual((image, groups), before)

    def test_manual_preserves_approved_attempt_and_snapshot_requirements(self):
        for fault, code in [('snapshot', 'SNAPSHOT_INDISPONIVEL'), ('corrupt', 'SNAPSHOT_INSUFICIENTE'), ('attempt', 'APROVACAO_INCONSISTENTE')]:
            image, groups = self.data()
            if fault == 'snapshot': groups['snapshots'] = []
            elif fault == 'corrupt': groups['snapshots'][0]['conteudo_sha256'] = '0'*64
            else: groups['renders'][0]['tentativa_aprovada_id'] = 999
            result = self.classify(image, groups)
            self.assertEqual(result['decision'], 'IMPEDIMENTO', (fault, result))
            self.assertEqual(result['blocker_code'], code, (fault, result))

    def test_changed_max_is_blocked_but_high_outputs_skip_max_checks(self):
        image, groups = self.data()
        changed = Mock(return_value={'sha256':'2'*64,'size':100})
        self.assertEqual(self.classify(image, groups, scene_check=changed)['blocker_code'], 'MAX_ALTERADO_APOS_APROVACAO')
        image, groups = self.data(5000, 2813)
        scene = Mock(side_effect=AssertionError('Resolution reuse must precede MAX'))
        outputs = Mock(return_value=[{'width':5000,'height':2813}])
        self.assertEqual(self.classify(image, groups, scene_check=scene, file_check=outputs)['decision'], 'RESOLUCAO_ATENDIDA')
        scene.assert_not_called()
        outputs.assert_called_once()

    def test_duplicate_manual_or_automatic_request_is_shared(self):
        for origin in ('AUTOMATICA', 'MANUAL_ALTA', 'MANUAL'):
            image, groups = self.data()
            groups['requests'].append({'id':30,'render_origem_id':10,'origem_tentativa_id':1,'snapshot_id':1,
                                       'preparacao_origem':origin,'status':'SNAPSHOT_PREPARAR','novo_job_id':None})
            result = self.classify(image, groups)
            self.assertEqual(result['decision'], 'RENDER_EXISTENTE', result)
            self.assertEqual(result['existing_request_ids'], [30])

    def add_approved_manual(self, groups):
        groups['renders'].append(dict(groups['renders'][0], idrender_alta=20, finalidade='ALTA_MANUAL', tentativa_aprovada_id=2))
        groups['attempts'].append(dict(groups['attempts'][0], id=2, render_id=20, deadline_job_id='b'*24))
        groups['requests'].append({'id':30,'render_origem_id':10,'origem_tentativa_id':1,'snapshot_id':1,
            'preparacao_origem':'MANUAL_ALTA','status':'CONCLUIDO','novo_job_id':'b'*24,'render_ef_id':20,
            'plano_json':json.dumps({'width':5000,'height':2813,'frames':'0','outputs':{'RenderOutput':r'M:\QA_TEST\ALTA_MANUAL\unique\final-R02..exr'},'required_outputs':['RenderOutput']})})

    def test_later_ef_reuses_approved_manual_same_version_and_checks_files(self):
        image, groups = self.data()
        self.add_approved_manual(groups)
        image.update(nome_status='EF', status_id=9)
        scene = Mock(side_effect=AssertionError('Approved high files do not need MAX replay'))
        outputs = Mock(return_value=[{'width':5000,'height':2813}])
        result = self.classify(image, groups, manual=False, scene_check=scene, file_check=outputs)
        self.assertEqual(result['decision'], 'RESOLUCAO_ATENDIDA', result)
        self.assertIn('ALTA_MANUAL', outputs.call_args.args[0]['RenderOutput'])
        outputs.assert_called_once()
        scene.assert_not_called()
        outputs.side_effect = ValueError('Output missing')
        self.assertEqual(self.classify(image, groups, manual=False, file_check=outputs)['blocker_code'], 'ARQUIVOS_RENDER_INVALIDOS')

    def test_later_ef_cannot_reuse_after_new_approved_revision_or_attempt(self):
        for fault in ('revision', 'attempt'):
            image, groups = self.data()
            self.add_approved_manual(groups)
            image.update(nome_status='EF', status_id=9)
            if fault == 'attempt':
                groups['renders'][0]['tentativa_aprovada_id'] = 3
                groups['attempts'].append(dict(groups['attempts'][0], id=3, deadline_job_id='c'*24))
            else:
                groups['renders'].append(dict(groups['renders'][0], idrender_alta=30, stage_name='R03', tentativa_aprovada_id=3))
                groups['attempts'].append(dict(groups['attempts'][0], id=3, render_id=30, deadline_job_id='c'*24))
            self.assertNotEqual(self.classify(image, groups, manual=False)['decision'], 'RESOLUCAO_ATENDIDA', fault)

    def test_manual_is_not_a_new_productive_approval_or_context_change(self):
        image, groups = self.data()
        identity = context_hash(image, groups['renders'], groups['attempts'], groups['files'])
        self.add_approved_manual(groups)
        groups['renders'][-1]['stage_name'] = 'R99'
        self.assertEqual(select_approved_render(groups['renders'], groups['attempts'], groups['requests'])['idrender_alta'], 10)
        self.assertEqual(context_hash(image, groups['renders'], groups['attempts'], groups['files']), identity)
        self.assertNotEqual(context_hash({**image,'preparacao_origem':'MANUAL_ALTA'}, groups['renders'], groups['attempts'], groups['files']), identity)

    def test_productive_stage_move_does_not_change_manual_source_identity(self):
        image, groups = self.data()
        image.update(preparacao_origem='MANUAL_ALTA', etapa_solicitada_id=5)
        before = context_hash(image, groups['renders'], groups['attempts'], groups['files'])
        image.update(status_id=9, nome_status='EF')
        groups['renders'].append(dict(groups['renders'][0], idrender_alta=50, status_id=9, stage_name='EF', status='Não iniciado'))
        self.assertEqual(context_hash(image, groups['renders'], groups['attempts'], groups['files']), before)

    def plan(self, token='11111111-1111-4111-8111-111111111111', name='Imagem QA', width=1920, height=1080, origin='MANUAL_ALTA'):
        content = fixture()
        content['auxiliaries'] = []
        content['plugin_info'].update(RenderWidth=str(width), RenderHeight=str(height), RenderOutput=r'M:\QA_TEST\R02\QA_TEST Living_R02..exr')
        content['plugin_info'] = {k:v for k,v in content['plugin_info'].items() if not k.startswith('RenderElementOutputFilename')}
        req = request()
        req.update(preparacao_origem=origin, submissao_uuid=token, selecao_automatica_json=json.dumps({'fingerprint':{'sha256':'1'*64,'size':100},'revision':'R02'}), etapa_solicitada_id=5, etapa_solicitada_nome='R02')
        return snapshot_plan(content, record(content), req, {'imagem_id':10,'imagem_nome':name,'nomenclatura':'QA_TEST'}, r'\\192.168.0.250\clientes\2026\QA_TEST\final.max', {'sha256':'1'*64,'size':100}, {'edge':5000})

    def test_storage_preserves_source_name_revision_and_is_unique_per_request(self):
        plan = self.plan()
        self.assertIn(r'\ALTA_MANUAL\QA_TEST Living_R02_', plan['destination'])
        self.assertNotIn('\\EF\\', plan['destination'])
        self.assertTrue(plan['outputs']['RenderOutput'].endswith('QA_TEST Living_R02..exr'))
        self.assertIn('_ALTA_', plan['job_name'])
        self.assertEqual(plan['source_revision'], 'R02')
        self.assertEqual(plan['etapa_solicitada_nome'], 'R02')
        other = self.plan('22222222-2222-4222-8222-222222222222')
        self.assertNotEqual(plan['destination'], other['destination'])
        self.assertEqual(plan['source_info'], other['source_info'])

    def test_manual_keeps_fotomontage_and_larger_source_resolution(self):
        for name, width, height in [('Fotomontagem',1920,1080), ('Imagem QA',8000,6000)]:
            plan = self.plan(name=name,width=width,height=height)
            self.assertEqual((plan['width'],plan['height']), (width,height))

    def test_legacy_manual_plan_remains_in_ef_storage(self):
        plan = self.plan(origin='MANUAL')
        self.assertIn('\\EF\\', plan['destination'])
        self.assertNotIn('\\ALTA_MANUAL\\', plan['destination'])

    def test_manual_cannot_submit_without_explicit_human_authorization(self):
        ef = RenderEF(Mock())
        ef.submit = Mock()
        with self.assertRaisesRegex(RuntimeError, 'humana'):
            ef.execute({'preparacao_origem':'MANUAL_ALTA','plano_json':'{}'})
        ef.submit.assert_not_called()

    def test_auto_disabled_cycle_only_consumes_explicit_manual_selections(self):
        worker = SimpleNamespace(settings=Mock(),logger=Mock())
        auto = AutomaticEF(worker)
        reader = Mock()
        reader.rows.side_effect = [[{'exists':1}], [{'exists':1}], [{'acquired':1}], [{'exists':1}], []]
        auto.manual_cycle = Mock()
        auto.analyze = Mock()
        with patch.dict(os.environ, {'DEADLINE_EF_AUTO_ENABLED':'0'}), patch('deadline_db.Database') as db, patch('deadline_ef_automatic.Reader', return_value=reader):
            auto.cycle()
        auto.manual_cycle.assert_called_once_with(db.return_value, reader)
        auto.analyze.assert_not_called()
        self.assertFalse(any('FROM entregas e' in call.args[0] for call in reader.rows.call_args_list))

    def test_monitor_updates_only_technical_record_even_after_productive_stage_move(self):
        import deadline_monitor as monitor
        cursor = Mock()
        cursor.fetchone.side_effect = [(20,10,5,'Não iniciado',None), (30,)]
        with patch.object(monitor,'deadline_status_to_legacy',return_value={'Name':'QA_TEST Living_R02_ALTA_11111111-1111-4111-8111-111111111111','Complete':'Yes','Active':'false'}), patch.object(monitor,'log_and_print'), patch.object(monitor,'find_responsavel_id') as owner, patch.object(monitor,'upload_previews_once') as previews, patch('deadline_output.validate_completed') as outputs:
            result = monitor.process_deadline_job(cursor, deadline_job_id='b'*24, job_data={'Status':'Completed'}, error_info=(False,''), attempt_context={'id':2,'render_id':20,'finalidade':'ALTA_MANUAL'}, processing_plan={'state_changed':True})
        self.assertTrue(result)
        outputs.assert_called_once()
        owner.assert_not_called()
        previews.assert_not_called()
        writes = [call.args[0] for call in cursor.execute.call_args_list if call.args[0].lstrip().startswith(('UPDATE','INSERT','DELETE'))]
        self.assertEqual(len(writes), 1)
        self.assertIn("finalidade='ALTA_MANUAL'", writes[0])
        self.assertNotIn('pos_producao', writes[0])
        self.assertNotIn('imagens_cliente_obra', writes[0])


if __name__ == '__main__':
    unittest.main()
