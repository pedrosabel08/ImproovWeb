"""Current-revision provenance regression scenarios; all filesystem checks injected."""
import copy
import json
import unittest
from unittest.mock import Mock, patch

from test_ef_classifier import fixtures
from deadline_ef_classifier import classify_image
from deadline_ef_identity import latest_max
from deadline_ef_automatic import context_hash, select_scene
from deadline_snapshots import digest


class CurrentIdentityTests(unittest.TestCase):
    def data(self, width=5000, height=2813):
        image, renders, attempts, snapshots, requests = fixtures(width, height)
        renders[0].update(stage_name='R03', tentativa_aprovada_id=1)
        content = json.loads(snapshots[0]['conteudo_json'])
        path = r'Z:\2026\QA_TEST\Final\R03\final-IMG-ALT-R03.max'
        content['plugin_info']['SceneFile'] = path
        content['scene_evidence'] = {'path': path, 'fingerprint': {'sha256':'1'*64,'size':100}}
        snapshots[0].update(conteudo_json=json.dumps(content), conteudo_sha256=digest(content))
        files = [{'id':200,'imagem_id':10,'funcao_id':6,'tipo':'IMG','status':'concluido',
                  'caminho':path,'nome_arquivo':'final-IMG-ALT-R03.max','criado_em':'2026-12-02'}]
        return image, dict(renders=renders, attempts=attempts, snapshots=snapshots, requests=requests, files=files)

    def classify(self, image, groups, **kwargs):
        return classify_image(image, **groups, file_check=kwargs.pop('file_check', lambda *a,**k:[{'width':5000,'height':2813}]),
                              scene_check=kwargs.pop('scene_check', lambda p:{'sha256':'1'*64,'size':100}), **kwargs)

    def test_historical_revisions_and_duplicate_upload_logs_do_not_block(self):
        image, groups = self.data()
        for i, stage in enumerate(('R00','R01','R02'), 20):
            groups['renders'].append(dict(groups['renders'][0], idrender_alta=i, stage_name=stage, tentativa_aprovada_id=None))
            groups['attempts'].append(dict(groups['attempts'][0], id=i, render_id=i))
            groups['files'].append(dict(groups['files'][0], id=i, criado_em='2026-08-01',nome_arquivo=f'final-{stage}.max'))
        groups['files'].append(dict(groups['files'][0], id=199, criado_em='2026-11-26'))
        result = self.classify(image, groups)
        self.assertEqual(result['decision'], 'RESOLUCAO_ATENDIDA', result)
        self.assertEqual(result['tentativa_id'], 1)
        self.assertEqual(result['scene_validation'], 'NAO_NECESSARIA')

    def test_pointer_keeps_current_attempt_with_several_approved_executions(self):
        image, groups = self.data()
        groups['attempts'].append(dict(groups['attempts'][0], id=2))
        self.assertEqual(self.classify(image,groups)['tentativa_id'],1)
        groups['renders'][0]['tentativa_aprovada_id'] = None
        result=self.classify(image,groups)
        self.assertEqual(result['blocker_code'],'AMBIGUIDADE_TENTATIVAS_APROVADAS')

    def test_high_resolution_with_divergent_max_skips_scene_validation(self):
        image, groups = self.data()
        groups['files'][0]['caminho']=groups['files'][0]['caminho'].replace('final-', 'other-')
        output_check=Mock(return_value=[{'width':5000,'height':2813}])
        scene_check=Mock(side_effect=AssertionError('MAX must not be read'))
        result=self.classify(image,groups,file_check=output_check,scene_check=scene_check)
        self.assertEqual(result['decision'],'RESOLUCAO_ATENDIDA')
        output_check.assert_called_once();scene_check.assert_not_called()

    def test_original_R08_renamed_to_flow_R03_is_accepted_by_content(self):
        image,groups=self.data(1920,1080)
        content=json.loads(groups['snapshots'][0]['conteudo_json'])
        source=r'Z:\2026\QA_TEST\author-R08.max'
        content['plugin_info']['SceneFile']=source
        content['scene_evidence']['path']=source
        groups['snapshots'][0].update(conteudo_json=json.dumps(content),conteudo_sha256=digest(content))
        self.assertEqual(self.classify(image,groups)['decision'],'NECESSITA_RENDER')

    def test_different_names_without_content_proof_are_inconclusive(self):
        image,groups=self.data(1920,1080)
        content=json.loads(groups['snapshots'][0]['conteudo_json'])
        content['plugin_info']['SceneFile']='author-R08.max'
        content.pop('scene_evidence')
        groups['snapshots'][0].update(conteudo_json=json.dumps(content),conteudo_sha256=digest(content))
        self.assertEqual(self.classify(image,groups)['blocker_code'],'SNAPSHOT_INSUFICIENTE')

    def retained_auxiliary(self, groups):
        content=json.loads(groups['snapshots'][0]['conteudo_json']);content.pop('scene_evidence')
        content['plugin_info']['SceneFile']=''
        job=content['job_id']
        content['metadata'].update(job_id=job,primary_scene='author-R08.max',auxiliary_path=rf'\\server\repository\jobs\{job}')
        groups['snapshots'][0].update(conteudo_json=json.dumps(content),conteudo_sha256=digest(content))

    def test_retained_job_auxiliary_can_disprove_content_correspondence(self):
        image,groups=self.data(1920,1080);self.retained_auxiliary(groups)
        with patch('deadline_scene.fingerprint',return_value={'sha256':'2'*64,'size':100}):
            self.assertEqual(self.classify(image,groups)['blocker_code'],'MAX_DIVERGENTE')

    def test_equal_retained_auxiliary_does_not_replace_missing_historical_hash(self):
        image,groups=self.data(1920,1080);self.retained_auxiliary(groups)
        with patch('deadline_scene.fingerprint',return_value={'sha256':'1'*64,'size':100}):
            self.assertEqual(self.classify(image,groups)['blocker_code'],'SNAPSHOT_INSUFICIENTE')

    def test_overwritten_max_blocks_and_does_not_get_dispensed(self):
        image, groups = self.data(1920,1080)
        result=self.classify(image,groups,scene_check=lambda p:{'sha256':'2'*64,'size':100})
        self.assertEqual(result['blocker_code'],'MAX_ALTERADO_APOS_APROVACAO')

    def test_missing_snapshot_and_missing_hash_have_separate_diagnostics(self):
        image, groups = self.data(1920,1080)
        missing=copy.deepcopy(groups);missing['snapshots']=[]
        self.assertEqual(self.classify(image,missing)['blocker_code'],'SNAPSHOT_INDISPONIVEL')
        content=json.loads(groups['snapshots'][0]['conteudo_json']);content.pop('scene_evidence')
        groups['snapshots'][0].update(conteudo_json=json.dumps(content),conteudo_sha256=digest(content))
        result=self.classify(image,groups)
        self.assertEqual(result['blocker_code'],'SNAPSHOT_INSUFICIENTE')
        self.assertTrue(result['manual_max_allowed'])

    def test_high_resolution_invalid_files_are_not_dispensed(self):
        image, groups=self.data()
        result=self.classify(image,groups,file_check=Mock(side_effect=ValueError('elemento truncado')))
        self.assertEqual(result['blocker_code'],'ARQUIVOS_RENDER_INVALIDOS')

    def test_low_resolution_requires_new_render_only_after_provenance(self):
        image, groups=self.data(1920,1080)
        result=self.classify(image,groups)
        self.assertEqual(result['decision'],'NECESSITA_RENDER',result)

    def test_missing_final_max_and_missing_current_approval_are_distinct(self):
        image,groups=self.data(1920,1080)
        self.assertEqual(self.classify(image,groups,scene_check=Mock(side_effect=FileNotFoundError('MAX ausente')))['blocker_code'],'MAX_NAO_LOCALIZADO')
        groups['renders'][0]['tentativa_aprovada_id']=99
        self.assertEqual(self.classify(image,groups)['blocker_code'],'APROVACAO_INCONSISTENTE')
        groups['renders'][0]['tentativa_aprovada_id']=1
        groups['files'][0]['funcao_id']=2
        self.assertEqual(self.classify(image,groups)['blocker_code'],'MAX_NAO_LOCALIZADO')
        groups['files'][0]['funcao_id']=6;groups['renders'][0]['stage_name']='R02'
        self.assertEqual(self.classify(image,groups)['blocker_code'],'RENDER_APROVADO_NAO_LOCALIZADO')

    def test_historical_or_model_upload_does_not_replace_latest_final(self):
        _, groups=self.data()
        for change in ({'status':'historico'},{'funcao_id':2},{'tipo':'ANIMACAO'}):
            rows=groups['files']+[dict(groups['files'][0],id=201,criado_em='2026-12-03',**change)]
            self.assertEqual(latest_max(rows)['id'],200)

    def test_reregistered_old_revision_cannot_select_old_approval(self):
        image,groups=self.data(1920,1080);groups['renders'].append(dict(groups['renders'][0],idrender_alta=9,stage_name='R00'))
        groups['files'][0]['nome_arquivo']='final-R00.max'
        self.assertEqual(self.classify(image,groups)['blocker_code'],'MAX_DIVERGENTE')

    def test_context_changes_for_new_current_file_but_not_old_uploads(self):
        image,g=self.data();key=context_hash(image,g['renders'],g['attempts'],g['files'])
        g['files'].append(dict(g['files'][0],id=199,criado_em='2026-08-01'))
        self.assertEqual(key,context_hash(image,g['renders'],g['attempts'],g['files']))
        g['files'][0]['id']=201
        self.assertNotEqual(key,context_hash(image,g['renders'],g['attempts'],g['files']))

    def test_old_revision_approval_change_does_not_recreate_current_context(self):
        image,g=self.data()
        g['renders'].append(dict(g['renders'][0],idrender_alta=9,stage_name='R00',status_id=2))
        g['attempts'].append(dict(g['attempts'][0],id=99,render_id=9))
        key=context_hash(image,g['renders'],g['attempts'],g['files'])
        g['renders'][-1]['tentativa_aprovada_id']=99
        g['attempts'][-1]['motivo_encerramento']='APROVADA_NO_FLOW'
        self.assertEqual(key,context_hash(image,g['renders'],g['attempts'],g['files']))

    def test_scene_selector_ignores_repeated_logs_but_requires_hash(self):
        _,g=self.data();content=json.loads(g['snapshots'][0]['conteudo_json'])
        files=g['files']+[dict(g['files'][0],id=199,criado_em='2026-08-01')]
        selected,_=select_scene(content,files,check=lambda p:{'sha256':'1'*64,'size':100})
        self.assertEqual(selected,200)


if __name__=='__main__':
    unittest.main()
