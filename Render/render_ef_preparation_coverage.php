<?php

function render_ef_preparation_runtime(mysqli $conn): array
{
    $worker = render_ef_rows($conn, "SELECT status,ultimo_heartbeat,detalhes,(ultimo_heartbeat>=NOW()-INTERVAL 180 SECOND AND status IN ('ATIVO','DRY_RUN')) online FROM deadline_workers WHERE versao='2.4' ORDER BY ultimo_heartbeat DESC LIMIT 1")[0] ?? null;
    $flags = json_decode($worker['detalhes'] ?? '{}', true) ?: [];
    return ['worker' => ['online' => (bool)($worker['online'] ?? false),'enabled' => (bool)($flags['ef_auto_enabled'] ?? false),
        'heartbeat' => $worker['ultimo_heartbeat'] ?? null,'health' => $flags['ef_auto_health'] ?? null],
        'updated_at' => render_ef_rows($conn, 'SELECT NOW() at')[0]['at']];
}

/** Secondary, read-only coverage. LEFT JOIN is essential: missing rows are visible. */
function render_ef_preparation_coverage(mysqli $conn, array $session, int $before = 0, int $deliveryId = 0): array
{
    $deliveries = render_ef_rows($conn, "SELECT e.id,o.nomenclatura FROM entregas e JOIN obra o ON o.idobra=e.obra_id JOIN status_imagem s ON s.idstatus=e.status_id
        WHERE UPPER(s.nome_status)='EF' AND o.status_obra=0 AND COALESCE(e.arquivada,0)=0 AND COALESCE(e.em_hold,0)=0
        AND LOWER(COALESCE(e.status,'')) NOT LIKE 'cancel%' AND (?=0 OR e.id<?) AND (?=0 OR e.id=?)
        AND EXISTS(SELECT 1 FROM entregas_itens ei WHERE ei.entrega_id=e.id)
        ORDER BY e.id DESC LIMIT 21", 'iiii', [$before,$before,$deliveryId,$deliveryId]);
    $more = count($deliveries) > 20;
    $deliveries = array_slice($deliveries, 0, 20);
    $items = [];
    $coverage = [];
    foreach ($deliveries as $delivery) {
        $rows = render_ef_rows($conn, "SELECT p.*,ei.id item_id,ei.imagem_id,e.id delivery_id,i.imagem_nome,i.obra_id,i.tipo_imagem,o.nomenclatura,
            r.status request_status,r.confirmado_em,r.novo_job_id,r.submissao_iniciada_em,r.render_ef_id,r.render_origem_id,r.plano_json,
            COALESCE(src.responsavel_id,(SELECT ra.responsavel_id FROM render_alta ra WHERE ra.imagem_id=i.idimagens_cliente_obra AND ra.excluido_em IS NULL ORDER BY ra.idrender_alta DESC LIMIT 1),0) responsavel_id
            FROM entregas_itens ei JOIN entregas e ON e.id=ei.entrega_id JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=ei.imagem_id JOIN obra o ON o.idobra=i.obra_id
            LEFT JOIN render_ef_preparacoes p ON p.id=(SELECT p2.id FROM render_ef_preparacoes p2 WHERE p2.entrega_id=e.id AND p2.entrega_item_id=ei.id AND p2.imagem_id=ei.imagem_id ORDER BY p2.id DESC LIMIT 1)
            LEFT JOIN render_ef_solicitacoes r ON r.id=p.solicitacao_id LEFT JOIN render_alta src ON src.idrender_alta=r.render_origem_id
            WHERE ei.entrega_id=? AND i.obra_id=e.obra_id ORDER BY ei.id", 'i', [(int)$delivery['id']]);
        $summary = ['total' => 0,'analyzed' => 0,'not_analyzed' => 0,'counts' => [],'complete' => false,'restricted' => false];
        foreach ($rows as $row) {
            if (!render_ef_authorized($conn, $session, $row)) {
                $summary['restricted'] = true;
                continue;
            }
            $summary['total']++;
            $e = json_decode($row['evidencia_json'] ?? '{}', true) ?: [];
            $state = $row['estado'] ?? 'NAO_ANALISADA';
            $registered = !empty($row['id']) && !in_array($state, ['INVALIDADO','CANCELADO'], true);
            if (!$registered) {
                $state = mb_strtolower(trim($row['tipo_imagem'] ?? '')) === 'planta humanizada' ? 'NAO_APLICAVEL' : 'NAO_ANALISADA';
            } elseif ($state !== 'DESCARTADO') {
                if ($row['request_status'] === 'CONCLUIDO' && $row['novo_job_id'] && $row['render_ef_id']) {
                    $state = 'ENVIADO';
                } elseif ($row['submissao_iniciada_em'] || $row['novo_job_id']) {
                    $state = 'RECONCILIACAO';
                } elseif ($row['confirmado_em']) {
                    $state = 'AGUARDANDO_SUBMISSAO';
                } elseif ($row['request_status'] === 'PRONTO') {
                    $state = 'PRONTO';
                } elseif ($row['request_status'] === 'CANCELADO' && !(int)$row['reprocessar']) {
                    $state = 'CANCELADO';
                } elseif (in_array($row['request_status'], ['ERRO','CONFIGURAR','ATENCAO'], true)) {
                    $state = 'IMPEDIMENTO';
                } elseif ($state === 'DISPENSADO' && ($e['decision'] ?? '') === 'RENDER_EXISTENTE') {
                    $state = 'RENDER_EXISTENTE';
                }
            }
            $registered ? $summary['analyzed']++ : $summary['not_analyzed']++;
            $summary['counts'][$state] = ($summary['counts'][$state] ?? 0) + 1;
            $plan = json_decode($row['plano_json'] ?? '{}', true) ?: [];
            $row['evidence'] = $e;
            $capture = $state === 'IMPEDIMENTO' && !empty($e['deadline_job_id']) ? (render_ef_rows($conn, 'SELECT estado,tentativas,ultimo_erro,disponivel_em FROM render_job_snapshot_capturas WHERE deadline_job_id=?', 's', [$e['deadline_job_id']])[0] ?? null) : null;
            $message = render_ef_preparation_message($row, $capture);
            $message['details']['Resultado persistido'] = $registered ? 'Sim' : 'Não; aguardando análise do worker';
            if (isset($e['files_checked'])) {
                $message['details']['Arquivos conferidos'] = $e['files_checked'];
            }
            $items[] = ['id' => 'coverage-'.$row['item_id'],'entrega_id' => $row['delivery_id'],'imagem_id' => $row['imagem_id'],
                'imagem_nome' => $row['imagem_nome'],'nomenclatura' => $row['nomenclatura'],'estado' => $state,
                'evidence' => $e,'communication' => $message,'audit' => json_decode($row['auditoria_json'] ?? '[]', true) ?: [],
                'mensagem' => $row['mensagem'],'operational_message' => $e['reason'] ?? ($state === 'NAO_APLICAVEL' ? 'Planta Humanizada não utiliza a preparação automática.' : 'Não há resultado persistido. Análises anteriores à atualização podem não ter sido registradas.'),
                'resolution' => isset($plan['width'],$plan['height']) ? $plan['width'].' × '.$plan['height'] : null,
                'classified' => $registered,'can_discard' => false,'can_restore' => false,'can_reprocess' => false];
        }
        if (!$summary['total']) {
            continue;
        }
        $summary['complete'] = $summary['not_analyzed'] === 0 && !$summary['restricted'];
        $coverage[$delivery['id']] = $summary;
    }
    return ['status' => 'sucesso','schema_ready' => true,'coverage' => $coverage,'items' => $items,
        'next_before' => $more ? (int)end($deliveries)['id'] : null] + render_ef_preparation_runtime($conn);
}
