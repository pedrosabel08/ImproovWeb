"""Structural EF tests: fixtures/local files only, no farm or production DB."""
import copy
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from deadline_approval import select_approved_attempt
from deadline_ef_classifier import classify_image, classify_delivery
from deadline_ef_files import image_dimensions, check_outputs, render_path
from deadline_ef_rules import required_resolution, validate_output_identity
from deadline_snapshots import digest
from classify_ef import ReadOnlyReader


def fixtures(width=5000, height=2813):
    content = json.loads((Path(__file__).parent / 'fixtures/deadline_snapshot_v1.json').read_text())
    content['plugin_info'].update(RenderWidth=str(width), RenderHeight=str(height))
    render = {'idrender_alta':10, 'imagem_id':10, 'status':'Aprovado', 'deadline_job_id':None}
    attempt = {'id':1, 'imagem_id':10, 'render_id':10, 'status_id':2, 'ativa':0,
               'deadline_job_id':'a'*24, 'status':'ENCERRADA', 'motivo_encerramento':'APROVADA_NO_FLOW'}
    snapshot = {'id':1, 'imagem_id':10, 'tentativa_id':1, 'deadline_job_id':'a'*24,
                'formato':1, 'conteudo_json':json.dumps(content), 'conteudo_sha256':digest(content), 'estado':'CAPTURADO'}
    image = {'imagem_id':10, 'imagem_nome':'Imagem QA', 'nomenclatura':'QA_TEST', 'status_id':6, 'nome_status':'EF'}
    return image, [render], [attempt], [snapshot], []


class ApprovalTests(unittest.TestCase):
    def test_authoritative_pointer_survives_cleared_job_and_multiple_approvals(self):
        _, renders, attempts, _, _ = fixtures()
        attempts.append(dict(attempts[0], id=2, deadline_job_id='b'*24))
        with self.assertRaisesRegex(RuntimeError, 'única'):
            select_approved_attempt(renders[0], attempts)
        renders[0]['tentativa_aprovada_id'] = 1
        self.assertEqual(select_approved_attempt(renders[0], attempts)['id'], 1)
        renders[0]['deadline_job_id'] = 'b'*24  # current cache cannot override approval.
        self.assertEqual(select_approved_attempt(renders[0], attempts)['id'], 1)

    def test_stale_or_foreign_pointer_never_falls_back(self):
        _, renders, attempts, _, _ = fixtures()
        renders[0]['tentativa_aprovada_id'] = 99
        with self.assertRaises(RuntimeError): select_approved_attempt(renders[0], attempts)
        renders[0]['tentativa_aprovada_id'] = 1
        attempts[0]['imagem_id'] = 999
        with self.assertRaises(RuntimeError): select_approved_attempt(renders[0], attempts)

    def test_manual_without_job_does_not_choose_an_older_snapshot(self):
        _, renders, attempts, _, _ = fixtures()
        attempts.append(dict(attempts[0], id=2, deadline_job_id=None, status='APROVADA', motivo_encerramento='APROVADA_SEM_JOB'))
        renders[0]['tentativa_aprovada_id'] = 2
        with self.assertRaisesRegex(RuntimeError, 'configuração'): select_approved_attempt(renders[0], attempts)

    def test_request_revalidates_original_attempt(self):
        _, renders, attempts, _, _ = fixtures()
        with self.assertRaisesRegex(RuntimeError, 'mudou'): select_approved_attempt(renders[0], attempts, 2)

    def test_php_python_selection_parity(self):
        php = Path('C:/xampp/php/php.exe')
        if not php.is_file(): self.skipTest('PHP local indisponível')
        _, renders, attempts, _, _ = fixtures()
        cases = [(renders[0], attempts)]
        duplicate = attempts + [dict(attempts[0], id=2, deadline_job_id='b'*24)]
        cases += [(renders[0], duplicate), (dict(renders[0],tentativa_aprovada_id=1),duplicate),
                  (dict(renders[0],tentativa_aprovada_id=99),attempts),
                  (dict(renders[0],status='Reprovado'),attempts),
                  (dict(renders[0],tentativa_aprovada_id=1),[dict(attempts[0],deadline_job_id=None)])]
        code = "require 'Render/render_approval.php'; $v=json_decode(stream_get_contents(STDIN),true); try { echo json_encode(['id'=>deadline_flow_select_approved_attempt($v[0],$v[1])['id']]); } catch (Throwable $e) { echo json_encode(['error'=>$e->getMessage()]); }"
        for render, values in cases:
            with self.subTest(render=render):
                try: expected = {'id':select_approved_attempt(render, values)['id']}
                except RuntimeError as error: expected = {'error':str(error)}
                output = subprocess.run([str(php), '-r', code],input=json.dumps([render,values]),text=True,
                                        capture_output=True,check=True,cwd=Path(__file__).resolve().parents[2])
                self.assertEqual(json.loads(output.stdout), expected)


class ClassifierTests(unittest.TestCase):
    def classify(self, data=None, check=None):
        return classify_image(*(data or fixtures()), file_check=check or Mock(return_value=[{'width':5000,'height':2813}]))

    def test_existing_resolution_checks_files_and_leaves_input_unchanged(self):
        data = fixtures(); before = copy.deepcopy(data); check = Mock(return_value=[{'width':5000,'height':2813}])
        self.assertEqual(self.classify(data, check)['decision'], 'RESOLUCAO_ATENDIDA')
        check.assert_called_once(); self.assertEqual(data, before)

    def test_lower_resolution_needs_render_but_creates_nothing(self):
        self.assertEqual(self.classify(fixtures(1920,1080))['decision'], 'NECESSITA_RENDER')

    def test_real_dimensions_mismatch_blocks(self):
        result = self.classify(check=Mock(side_effect=ValueError('Resolução real divergente')))
        self.assertEqual(result['decision'], 'IMPEDIMENTO')

    def test_ambiguous_attempt_blocks_without_reading_files(self):
        data = fixtures();data[2].append(dict(data[2][0],id=2)); check=Mock()
        self.assertEqual(self.classify(data,check)['decision'],'IMPEDIMENTO');check.assert_not_called()

    def test_existing_running_render_uses_origin_and_skips_unfinished_files(self):
        data = fixtures(2500,1250)
        data[2].append(dict(data[2][0],id=2,render_id=20,status_id=6,ativa=1,status='EM_ANDAMENTO',deadline_job_id='b'*24,motivo_encerramento=None))
        data[4].append({'id':20,'render_origem_id':10,'origem_tentativa_id':1,'snapshot_id':1,
                        'status':'CONCLUIDO','novo_job_id':'b'*24,'plano_json':json.dumps({'width':5000,'height':2500})})
        check=Mock();self.assertEqual(self.classify(data,check)['decision'],'RENDER_EXISTENTE');check.assert_not_called()
        data[4][0]['origem_tentativa_id']=999
        self.assertEqual(self.classify(data,check)['decision'],'IMPEDIMENTO')

    def test_prepared_and_uncertain_requests_prevent_duplicates(self):
        for status, job, started in [('PRONTO',None,None),('ERRO',None,'2026-12-02')]:
            data=fixtures();data[4].append({'id':20,'render_origem_id':10,'origem_tentativa_id':1,'snapshot_id':1,
                'status':status,'novo_job_id':job,'submissao_iniciada_em':started,'plano_json':json.dumps({'width':5000,'height':2813})})
            self.assertEqual(self.classify(data)['decision'],'RESOLUCAO_ATENDIDA')

    def test_pending_snapshot_request_is_already_an_existing_preparation(self):
        data=fixtures();data[4].append({'id':20,'render_origem_id':10,'origem_tentativa_id':1,
            'snapshot_id':None,'origem_job_id':'a'*24,'status':'SNAPSHOT_PREPARAR','novo_job_id':None})
        self.assertEqual(self.classify(data)['decision'],'RESOLUCAO_ATENDIDA')

    def test_corrupt_snapshot_does_not_use_normalized_json(self):
        data=fixtures();data[3][0]['conteudo_sha256']='0'*64
        self.assertEqual(self.classify(data)['decision'],'IMPEDIMENTO')

    def test_foreign_output_in_running_job_is_reported_without_creating_duplicate(self):
        data=fixtures(2500,1250)
        data[0].update(nomenclatura='RKS_DCF',imagem_nome='9.RKS_DCF Living')
        content=json.loads(data[3][0]['conteudo_json'])
        content['plugin_info']['RenderOutput']='M:\\RKS_DCF\\R00\\16.RAY_BRH Piscinas..exr'
        data[3][0].update(conteudo_json=json.dumps(content),conteudo_sha256=digest(content))
        data[2].append(dict(data[2][0],id=2,render_id=20,status_id=6,ativa=1,status='EM_ANDAMENTO',deadline_job_id='b'*24,motivo_encerramento=None))
        data[4].append({'id':21,'render_origem_id':10,'origem_tentativa_id':1,'snapshot_id':1,'status':'CONCLUIDO',
                       'novo_job_id':'b'*24,'plano_json':json.dumps({'width':5000,'height':2500})})
        result=self.classify(data)
        self.assertEqual(result['decision'],'IMPEDIMENTO')
        self.assertTrue(any('incompatível' in w for w in result['warnings']))
        data[2][-1].update(ativa=0,status='ENCERRADA')
        self.assertEqual(self.classify(data)['decision'],'IMPEDIMENTO')

    def test_one_blocker_does_not_stop_delivery(self):
        image,renders,attempts,snapshots,requests=fixtures()
        data={'delivery':{'id':395},'images':[dict(image,imagem_id=999),image],
              'renders':renders,'attempts':attempts,'snapshots':snapshots,'requests':requests}
        result=classify_delivery(data,file_check=Mock(return_value=[]))
        self.assertEqual(result['summary'],{'IMPEDIMENTO':1,'RESOLUCAO_ATENDIDA':1})

    def test_read_only_reader_rejects_mutations_before_cursor(self):
        connection=Mock();reader=ReadOnlyReader(connection)
        for sql in ['UPDATE render_alta SET status=1','INSERT INTO x VALUES(1)','DELETE FROM x','CALL prepare_ef()']:
            with self.assertRaises(ValueError):reader.rows(sql)
        connection.cursor.assert_not_called()


class RuleTests(unittest.TestCase):
    def test_resolution_orientations_rounding_and_no_downscale(self):
        for old,new in [((1920,1080),(5000,2813)),((1080,1920),(2813,5000)),((100,100),(5000,5000)),((9200,6000),(9200,6000))]:
            self.assertEqual(required_resolution('Imagem',*old),new)
        self.assertEqual(required_resolution('FOTOMONTAGEM aérea',9210,6634),(9210,6634))

    def test_foreign_work_and_foreign_image_are_rejected(self):
        context={'nomenclatura':'RKS_DCF','imagem_nome':'9.RKS_DCF Living'}
        for name in ['16.RAY_BRH Piscinas..exr','16.RKS_DCF Living..exr']:
            with self.assertRaises(ValueError):validate_output_identity(context,'M:\\RKS_DCF\\R00\\'+name)
        with self.assertRaises(ValueError):validate_output_identity(context,'M:\\RAY_BRH\\R00\\9.RKS_DCF Living..exr')
        self.assertTrue(validate_output_identity(context,'M:\\RKS_DCF\\R00\\9.rks_dcf Living..exr'))

    def test_output_mapping_does_not_accept_other_shares_or_traversal(self):
        self.assertTrue(render_path('M:\\RKS_DCF\\R00\\image.exr').startswith('\\\\192.168.0.250\\renders2\\'))
        for path in ['M:\\..\\secret.exr','\\\\other\\share\\image.exr','C:\\image.exr']:
            with self.assertRaises(ValueError):render_path(path)

    def test_png_real_header_resolution_and_mismatch(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'image.png'
            path.write_bytes(b'\x89PNG\r\n\x1a\n'+struct.pack('>I',13)+b'IHDR'+struct.pack('>II',5000,2900)+b'\0'*9+b'IEND'+b'\0'*4)
            self.assertEqual(image_dimensions(str(path)),(5000,2900))
            plugin={'RenderOutput':str(path),'RemovePadding':'1'}
            self.assertEqual(len(check_outputs(plugin,'0',(5000,2900),mapper=lambda p:p)),1)
            with self.assertRaisesRegex(ValueError,'real divergente'):check_outputs(plugin,'0',(2500,1450),mapper=lambda p:p)


if __name__ == '__main__':unittest.main()
