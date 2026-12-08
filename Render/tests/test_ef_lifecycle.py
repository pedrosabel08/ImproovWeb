"""Lifecycle regression cases, with no farm, NAS or production writes."""
import copy
import json
import unittest
from datetime import datetime, timedelta
from unittest.mock import Mock

from test_ef_classifier import fixtures
from deadline_ef_classifier import classify_image
from deadline_ef_lifecycle import version_hash, dependency_hash, needs_analysis
from deadline_snapshots import digest


class LifecycleTests(unittest.TestCase):
    def traditional(self, active=False):
        image, renders, attempts, snapshots, requests = fixtures(5000, 2940)
        renders[0].update(stage_name='R00', status_id=2)
        attempts[0].update(encerrado_em='2026-10-01 10:00:00')
        renders.append(dict(renders[0], idrender_alta=20, stage_name='EF', status_id=6,
                            tentativa_aprovada_id=None, deadline_job_id='b'*24))
        attempts.append(dict(attempts[0], id=2, render_id=20, status_id=6,
                             deadline_job_id='b'*24, vinculado_em='2026-11-01 10:00:00'))
        content=json.loads(snapshots[0]['conteudo_json'])
        content['plugin_info']['SceneFile']='scene-R00.max'
        snapshot=dict(snapshots[0], id=2, tentativa_id=2, deadline_job_id='b'*24)
        content.update(attempt_id=2, job_id='b'*24)
        snapshot.update(conteudo_json=json.dumps(content), conteudo_sha256=digest(content))
        files=[dict(id=1, nome_arquivo='scene-R00.max', caminho='Z:\\scene-R00.max',
                    funcao_id=4, status='concluido', tipo='IMG', criado_em='2026-10-02 10:00:00')]
        if active:
            renders[1]['status']='Renderizando'
            attempts[1].update(ativa=1, status='EM_ANDAMENTO', motivo_encerramento=None)
        return image,renders,attempts,[snapshot],requests,files

    def classify(self, data, **kwargs):
        image,renders,attempts,snapshots,requests,files=data
        return classify_image(image,renders,attempts,snapshots,requests,files=files,**kwargs)

    def test_traditional_completed_retires_missing_source_snapshot_after_physical_checks(self):
        check=Mock(return_value=[{'size':100}])
        result=self.classify(self.traditional(),file_check=check)
        self.assertEqual(result['decision'],'RESOLUCAO_ATENDIDA')
        self.assertEqual(result['equivalent_render_id'],20);check.assert_called_once()

    def test_traditional_in_progress_is_work_for_management_not_preparation(self):
        check=Mock(side_effect=AssertionError('Do not read incomplete outputs'))
        result=self.classify(self.traditional(active=True),file_check=check)
        self.assertEqual(result['decision'],'RENDER_EXISTENTE');check.assert_not_called()

    def test_historical_high_from_another_revision_never_retires_current_preparation(self):
        data=self.traditional();data[1][0]['stage_name']='R01'
        self.assertEqual(self.classify(data,file_check=Mock())['decision'],'IMPEDIMENTO')

    def test_ef_preceding_current_approval_never_retires_current_preparation(self):
        data=self.traditional();data[2][0]['encerrado_em']='2026-12-01 10:00:00'
        self.assertEqual(self.classify(data,file_check=Mock())['decision'],'IMPEDIMENTO')

    def test_new_upload_after_traditional_send_never_retires_current_preparation(self):
        data=self.traditional();data[-1][0]['criado_em']='2026-12-01 10:00:00'
        self.assertEqual(self.classify(data,file_check=Mock())['decision'],'IMPEDIMENTO')

    def test_wrong_image_output_corrupt_snapshot_or_invalid_outputs_never_dispense(self):
        for cause in ('identity','digest','files'):
            data=self.traditional();check=Mock(return_value=[])
            if cause=='digest':data[3][0]['conteudo_sha256']='0'*64
            elif cause=='identity':data[0]['nomenclatura']='FOREIGN_WORK'
            else:check.side_effect=FileNotFoundError('missing output')
            self.assertEqual(self.classify(data,file_check=check)['decision'],'IMPEDIMENTO')

    def test_missing_pending_failed_ambiguous_and_invalid_snapshots_are_distinct(self):
        image,renders,attempts,snapshots,requests=fixtures()
        capture=dict(tentativa_id=1, deadline_job_id='a'*24, tentativas=5, ultimo_erro='Original export unavailable')
        cases=[([],[], 'SNAPSHOT_INDISPONIVEL'),([], [dict(capture,estado='PENDENTE')], 'CAPTURA_PENDENTE'),
               ([],[dict(capture,estado='ERRO')],'CAPTURA_ERRO'),(snapshots*2,[], 'SNAPSHOT_AMBIGUO')]
        invalid=copy.deepcopy(snapshots);invalid[0]['conteudo_sha256']='0'*64
        cases.append((invalid,[], 'SNAPSHOT_INSUFICIENTE'))
        for rows,captures,expected in cases:
            with self.subTest(expected=expected):
                result=classify_image(image,renders,attempts,rows,requests,captures=captures)
                self.assertEqual(result['blocker_code'],expected)

    def test_business_version_is_independent_of_snapshot_recovery_and_progress(self):
        image,renders,attempts,snapshots,requests=fixtures()
        before=version_hash(renders,attempts)
        attempts[0]['progress']=90;renders[0]['deadline_job_id']='c'*24
        self.assertEqual(version_hash(renders,attempts),before)
        renders[0]['stage_name']='R01'
        self.assertNotEqual(version_hash(renders,attempts),before)

    def test_dependency_recovery_and_bounded_transient_retry_invalidate_cache(self):
        image,renders,attempts,snapshots,requests=fixtures()
        groups=dict(renders=renders,attempts=attempts,snapshots=snapshots,requests=requests,captures=[])
        initial=dependency_hash(groups,image,38)
        prior=dict(estado='IMPEDIMENTO',reprocessar=0,dependencias_sha256=initial,reavaliar_em=datetime.now()+timedelta(minutes=10))
        self.assertFalse(needs_analysis(prior,initial))
        snapshots[0]['estado']='INSUFICIENTE'
        self.assertTrue(needs_analysis(prior,dependency_hash(groups,image,38)))
        prior['reavaliar_em']=datetime.now()-timedelta(seconds=1)
        self.assertTrue(needs_analysis(prior,initial))
        prior.update(estado='INVALIDADO',reavaliar_em=None)
        self.assertTrue(needs_analysis(prior,initial))


if __name__=='__main__':unittest.main()
