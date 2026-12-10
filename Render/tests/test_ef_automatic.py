"""Automatic EF invariants, no real NAS, Max or Deadline access."""
import copy
import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from test_ef_classifier import fixtures
from test_snapshots import fixture, record, request
from deadline_ef_automatic import AutomaticEF, context_hash, select_scene, validate_delivery_context
from deadline_ef_classifier import classify_image
from deadline_nas_submission import snapshot_plan
from deadline_render_ef import RenderEF


class AutomaticTests(unittest.TestCase):
    def test_manual_preparation_can_run_with_automatic_discovery_disabled(self):
        auto=AutomaticEF(Mock())
        with patch.dict(os.environ, {'DEADLINE_EF_AUTO_ENABLED':'0'}), patch('deadline_ef_automatic.ThreadPoolExecutor') as pool:
            auto.tick()
        pool.return_value.submit.assert_called_once_with(auto.cycle)

    def test_no_parallel_cycle_in_same_worker(self):
        auto=AutomaticEF(Mock());auto.future=Mock();auto.future.done.return_value=False
        with patch.dict(os.environ, {'DEADLINE_EF_AUTO_ENABLED':'1'}): auto.tick()
        self.assertIsNone(auto.pool)

    def test_identity_changes_with_approval_not_progress(self):
        image,renders,attempts,_,_=fixtures()
        key=context_hash(image,renders,attempts)
        renders[0]['progress']=99
        self.assertEqual(context_hash(image,renders,attempts),key)
        renders[0]['tentativa_aprovada_id']=2
        self.assertNotEqual(context_hash(image,renders,attempts),key)

    def scene(self):
        content=fixture();content['plugin_info']['SceneFile']=r'Z:\2026\QA_TEST\final.max'
        content['auxiliaries']=[{'name':'final.max','sha256':'1'*64,'size':100}]
        return content,[{'id':101,'caminho':content['plugin_info']['SceneFile'], 'nome_arquivo':'final.max', 'tipo':'IMG', 'funcao_id':4, 'status':'concluido'}]

    def test_automatic_scene_requires_historical_hash_and_exact_path(self):
        content,files=self.scene();check=Mock(return_value={'sha256':'1'*64,'size':100,'mtime_ns':1})
        selected,evidence=select_scene(content,files,check=check)
        self.assertEqual(selected,101);self.assertEqual(evidence['snapshot_scene_sha256'],'1'*64)
        self.assertEqual(select_scene(content,files*2,check=check)[0],101)
        with self.assertRaisesRegex(ValueError,'não localizado'):select_scene(content,[],check=check)
        content['auxiliaries']=[]
        with self.assertRaisesRegex(ValueError,'hash histórico'):select_scene(content,files,check=check)

    def test_overwritten_or_inaccessible_scene_never_autoselected(self):
        content,files=self.scene()
        with self.assertRaisesRegex(ValueError,'difere'):
            select_scene(content,files,check=Mock(return_value={'sha256':'2'*64,'size':100}))
        with self.assertRaises(PermissionError):select_scene(content,files,check=Mock(side_effect=PermissionError('NAS')))

    def test_scene_evidence_from_new_snapshot_is_version_proof(self):
        content,files=self.scene();content['auxiliaries']=[]
        content['scene_evidence']={'path':content['plugin_info']['SceneFile'],'fingerprint':{'size':100,'sha256':'1'*64}}
        selected,_=select_scene(content,files,check=Mock(return_value={'size':100,'sha256':'1'*64}))
        self.assertEqual(selected,101)

    def test_automatic_selection_is_not_human_confirmation(self):
        req=request();req.update(preparacao_origem='AUTOMATICA',arquivo_confirmado_por=None,arquivo_confirmado_em=None,selecao_automatica_json='{"fingerprint":{}}')
        content=fixture();content['auxiliaries']=[]
        plan=snapshot_plan(content,record(content),req,{'imagem_id':10,'imagem_nome':'Imagem QA','nomenclatura':'QA_TEST'},r'\\192.168.0.250\clientes\2026\QA_TEST\final.max',{'size':100,'sha256':'1'*64},{'edge':5000})
        self.assertEqual(plan['file_confirmation']['selection'],'AUTOMATICA')
        self.assertIsNone(plan['file_confirmation']['by'])
        self.assertIsNone(req['arquivo_confirmado_em'])

    def test_automatic_resolution_preserves_fotomontage_and_large_original(self):
        for name,width,height in [('FOTOMONTAGEM',9210,6634),('Imagem QA',8000,6000)]:
            content=fixture();content['auxiliaries']=[];content['plugin_info'].update(RenderWidth=str(width),RenderHeight=str(height))
            req=request();req['preparacao_origem']='AUTOMATICA'
            plan=snapshot_plan(content,record(content),req,{'imagem_id':10,'imagem_nome':name,'nomenclatura':'QA_TEST'},r'\\192.168.0.250\clientes\2026\QA_TEST\final.max',{'size':100,'sha256':'1'*64},{'edge':5000})
            self.assertEqual((plan['width'],plan['height']),(width,height))

    def test_no_submit_even_suspended_without_human_authorization(self):
        ef=RenderEF(Mock());ef.submit=Mock()
        with self.assertRaisesRegex(RuntimeError,'humana'):
            ef.execute({'preparacao_origem':'AUTOMATICA','plano_json':'{}'})
        ef.submit.assert_not_called()

    def test_inconsistent_existing_job_blocks_before_nas(self):
        image,renders,attempts,snapshots,requests=fixtures(1920,1080)
        requests.append({'id':1,'status':'CONCLUIDO','render_origem_id':10,'origem_tentativa_id':1,'snapshot_id':1,'novo_job_id':'b'*24,'plano_json':'{"width":5000,"height":2000}'})
        attempts.append(dict(attempts[0],id=2,ativa=1,status_id=image['status_id'],status='EM_ANDAMENTO',deadline_job_id='b'*24))
        nas=Mock()
        result=classify_image(image,renders,attempts,snapshots,requests,file_check=nas)
        self.assertEqual(result['decision'],'IMPEDIMENTO');nas.assert_not_called()

    def test_delivery_validation_rejects_removed_link_or_ambiguous_flow(self):
        cursor=Mock();cursor.fetchone.return_value=None
        with self.assertRaisesRegex(RuntimeError,'vínculo'):validate_delivery_context(cursor,{'imagem_id':1})
        cursor.fetchone.return_value={'id':1};cursor.fetchall.return_value=[{'idcolaborador':38},{'idcolaborador':39}]
        with self.assertRaisesRegex(RuntimeError,'Flow'):validate_delivery_context(cursor,{'imagem_id':1,'responsavel_ef_id':38})


if __name__=='__main__':unittest.main()
