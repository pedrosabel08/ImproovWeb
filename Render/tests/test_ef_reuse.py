"""Approved output reuse is independent from scene replay prerequisites."""
import copy
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import Mock
import zlib

import test_ef_identity as identity
from deadline_ef_classifier import classify_image
from deadline_ef_files import check_outputs
from deadline_snapshots import digest


class ReuseTests(unittest.TestCase):
    def data(self, width=5000, height=2813):
        return identity.CurrentIdentityTests().data(width, height)

    def snapshot(self, groups, change):
        row = groups['snapshots'][0]
        content = json.loads(row['conteudo_json'])
        change(content)
        row.update(conteudo_json=json.dumps(content), conteudo_sha256=digest(content))

    def reused(self, image, groups):
        scene = Mock(side_effect=AssertionError('Reuse must not access the MAX'))
        outputs = Mock(return_value=[{'width':5000, 'height':2813}])
        result = classify_image(image, **groups, file_check=outputs, scene_check=scene)
        self.assertEqual(result['decision'], 'RESOLUCAO_ATENDIDA', result)
        self.assertNotIn('blocker_code', result)
        self.assertFalse(result.get('manual_max_allowed'))
        scene.assert_not_called()
        outputs.assert_called_once()
        return result

    def test_high_without_historical_hash(self):
        image, groups = self.data()
        self.snapshot(groups, lambda c: c.pop('scene_evidence'))
        self.reused(image, groups)

    def test_high_without_registered_or_accessible_max(self):
        for files in ([], [{'id':1, 'nome_arquivo':'missing.max', 'caminho':'not-accessible'}]):
            with self.subTest(files=files):
                image, groups = self.data(); groups['files'] = files
                self.reused(image, groups)

    def test_high_with_max_of_another_flow_stage(self):
        for stage in ('R00', 'R04'):
            with self.subTest(stage=stage):
                image, groups = self.data()
                groups['files'][0]['nome_arquivo'] = 'final-' + stage + '.max'
                groups['renders'].append(dict(groups['renders'][0], idrender_alta=9, stage_name='R00'))
                self.assertEqual(self.reused(image, groups)['render_origem_id'], 10)

    def test_high_snapshot_needs_outputs_but_not_replay_configuration(self):
        image, groups = self.data()
        def remove_replay(content):
            content.pop('scene_evidence')
            content['plugin_info'].pop('SceneFile')
            content['metadata'].pop('primary_scene')
            for key in ('Plugin', 'Pool', 'Group', 'Priority', 'ChunkSize'):
                content['job_info'].pop(key, None)
            content['plugin_info'].pop('Version')
        self.snapshot(groups, remove_replay)
        self.reused(image, groups)

    def test_high_requires_approved_origin_and_untampered_snapshot(self):
        for fault in ('unapproved', 'ambiguous', 'snapshot'):
            image, groups = self.data()
            if fault == 'unapproved': groups['renders'][0]['status'] = 'Reprovado'
            elif fault == 'ambiguous':
                groups['renders'][0]['tentativa_aprovada_id'] = None
                groups['attempts'].append(dict(groups['attempts'][0], id=2))
            else: groups['snapshots'][0]['conteudo_sha256'] = '0'*64
            outputs = Mock(); scene = Mock()
            result = classify_image(image, **groups, file_check=outputs, scene_check=scene)
            self.assertEqual(result['decision'], 'IMPEDIMENTO', (fault, result))
            outputs.assert_not_called(); scene.assert_not_called()

    def test_high_foreign_output_name_is_not_reused(self):
        image, groups = self.data()
        self.snapshot(groups, lambda c: c['plugin_info'].update(RenderOutput=r'M:\FOREIGN\other..exr'))
        outputs=Mock(); scene=Mock()
        result=classify_image(image, **groups, file_check=outputs, scene_check=scene)
        self.assertEqual(result['decision'], 'IMPEDIMENTO')
        outputs.assert_not_called(); scene.assert_not_called()

    def test_fotomontage_preserves_original_above_5000_without_max(self):
        image, groups = self.data(9210, 6634)
        image['imagem_nome'] = 'Fotomontagem'; groups['files'] = []
        result=self.reused(image, groups)
        self.assertEqual(result['required_resolution'], (9210,6634))

    def test_completed_approved_ef_uses_final_outputs_without_reading_small_source(self):
        image, groups = self.data(1920,1080)
        groups['files'] = []
        groups['renders'].append(dict(groups['renders'][0],idrender_alta=20,stage_name='EF',tentativa_aprovada_id=2))
        groups['attempts'].append(dict(groups['attempts'][0],id=2,render_id=20,deadline_job_id='b'*24))
        groups['requests'].append({'id':30,'status':'CONCLUIDO','origem_tentativa_id':1,
            'render_origem_id':10,'snapshot_id':1,'novo_job_id':'b'*24,'render_ef_id':20,
            'plano_json':json.dumps({'width':5000,'height':2813,'frames':'0',
                'outputs':{'RenderOutput':r'M:\QA_TEST\EF\final..exr'},'required_outputs':['RenderOutput']})})
        scene=Mock(side_effect=AssertionError('MAX must not be read'))
        outputs=Mock(return_value=[{'width':5000,'height':2813}])
        result=classify_image(image,**groups,file_check=outputs,scene_check=scene)
        self.assertEqual(result['decision'],'RESOLUCAO_ATENDIDA',result)
        self.assertEqual(outputs.call_args.args[0]['RenderOutput'],r'M:\QA_TEST\EF\final..exr')
        outputs.assert_called_once();scene.assert_not_called()
        # Approval of a different attempt must never authorize reusing this Job.
        groups['attempts'][-1]['deadline_job_id']='c'*24
        result=classify_image(image,**groups,file_check=outputs,scene_check=scene)
        self.assertNotEqual(result['decision'],'RESOLUCAO_ATENDIDA')

    def test_low_keeps_max_hash_and_replay_checks(self):
        for fault, code in (('missing','MAX_NAO_LOCALIZADO'), ('different','MAX_ALTERADO_APOS_APROVACAO'),
                            ('hash','SNAPSHOT_INSUFICIENTE'), ('configuration','CONFIGURACAO_INCONSISTENTE')):
            image, groups = self.data(1920,1080)
            if fault == 'missing': groups['files'] = []
            if fault == 'hash': self.snapshot(groups, lambda c:c.pop('scene_evidence'))
            if fault == 'configuration': self.snapshot(groups, lambda c:c['job_info'].pop('Pool'))
            scene=Mock(return_value={'sha256':('2' if fault=='different' else '1')*64,'size':100})
            result=classify_image(image, **groups, file_check=lambda *a,**k:[], scene_check=scene)
            self.assertEqual(result['decision'],'IMPEDIMENTO',(fault,result))
            self.assertEqual(result['blocker_code'],code,(fault,result))

    @staticmethod
    def png(width, height):
        def chunk(kind, data):
            return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
        raw=(b'\0'+b'\0\0\0'*width)*height
        return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',width,height,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b'')

    def test_reference_2962_23_real_files_and_missing_element(self):
        image, groups=self.data(2813,5000)
        image.update(imagem_id=2962,entrega_item_id=3520)
        groups['renders'][0].update(imagem_id=2962,idrender_alta=358498,tentativa_aprovada_id=4908)
        groups['attempts'][0].update(imagem_id=2962,render_id=358498,id=4908)
        row=groups['snapshots'][0];row.update(imagem_id=2962,tentativa_id=4908,id=195)
        def update_identity(c):
            c.update(image_id=2962,attempt_id=4908)
            c.pop('scene_evidence')
        self.snapshot(groups,update_identity)
        groups['files']=[]
        with tempfile.TemporaryDirectory() as temp:
            content=json.loads(row['conteudo_json']);plugin=content['plugin_info']
            for key in list(plugin):
                if key=='RenderOutput' or key.startswith('RenderElementOutputFilename'): plugin.pop(key)
            data=self.png(2813,5000)
            for number in range(23):
                key='RenderOutput' if number==0 else 'RenderElementOutputFilename'+str(number-1)
                plugin[key]=rf'M:\QA_TEST\R03\QA_TEST_pass{number}.png'
                (Path(temp)/f'QA_TEST_pass{number}.png').write_bytes(data)
            row.update(conteudo_json=json.dumps(content),conteudo_sha256=digest(content))
            def files(plugin, frames, expected, **kwargs):
                return check_outputs(plugin,frames,expected,mapper=lambda p:str(Path(temp)/p.split('\\')[-1]),**kwargs)
            scene=Mock(side_effect=AssertionError('MAX must not be read'))
            result=classify_image(image, **groups, file_check=files, scene_check=scene)
            self.assertEqual(result['decision'],'RESOLUCAO_ATENDIDA',result)
            self.assertEqual(result['files_checked'],23)
            self.assertEqual(result['tentativa_id'],4908)
            (Path(temp)/'QA_TEST_pass22.png').unlink()
            result=classify_image(image, **groups, file_check=files, scene_check=scene)
            self.assertEqual(result['blocker_code'],'ARQUIVOS_RENDER_INVALIDOS',result)
            scene.assert_not_called()


if __name__=='__main__': unittest.main()
