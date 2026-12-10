<?php

/** Caller holds the image lock. Never cancel an active lease or uncertain send. */
function render_ef_preparation_action(mysqli $conn, array $session, int $id, string $action): void
{
    $p = render_ef_rows($conn, 'SELECT p.*,i.obra_id,COALESCE(src.responsavel_id,0) responsavel_id FROM render_ef_preparacoes p JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=p.imagem_id LEFT JOIN render_ef_solicitacoes r ON r.id=p.solicitacao_id LEFT JOIN render_alta src ON src.idrender_alta=r.render_origem_id WHERE p.id=? FOR UPDATE', 'i', [$id])[0] ?? null;
    if (!$p || !render_ef_authorized($conn, $session, $p)) {
        throw new RuntimeException('Preparação indisponível ou sem permissão.');
    }
    $r = $p['solicitacao_id'] ? (render_ef_rows($conn, 'SELECT * FROM render_ef_solicitacoes WHERE id=? FOR UPDATE', 'i', [(int)$p['solicitacao_id']])[0] ?? null) : null;
    if (($p['preparacao_origem'] ?? '') === 'MANUAL_ALTA' && $action !== 'discard'
        && !render_ef_rows($conn, "SELECT i.idimagens_cliente_obra FROM imagens_cliente_obra i JOIN obra o ON o.idobra=i.obra_id WHERE i.idimagens_cliente_obra=? AND o.status_obra=0 AND LOWER(TRIM(COALESCE(i.tipo_imagem,'')))<>'planta humanizada'", 'i', [(int)$p['imagem_id']])) {
        throw new RuntimeException('Imagem indisponível para preparação manual.');
    }
    if ($r && ($r['novo_job_id'] || $r['submissao_iniciada_em'] || $r['status'] === 'PROCESSANDO' || $r['confirmado_em'])) {
        throw new RuntimeException('Envio autorizado, em processamento ou com resultado incerto. Utilize o acompanhamento ou a reconciliação na Gestão de Renders.');
    }
    $actor = (int)$session['idcolaborador'];
    if ($action === 'discard' && $p['estado'] === 'DESCARTADO') {
        return;
    }
    if ($action === 'restore' && $p['estado'] !== 'DESCARTADO') {
        if ((int)$p['reprocessar'] === 1) {
            return;
        }
        throw new RuntimeException('Esta preparação não está descartada.');
    }
    if ($action === 'restore' && ($p['preparacao_origem'] ?? '') !== 'MANUAL_ALTA' && !render_ef_rows($conn, "SELECT ei.id FROM entregas_itens ei JOIN entregas e ON e.id=ei.entrega_id JOIN obra o ON o.idobra=e.obra_id JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=ei.imagem_id JOIN status_imagem s ON s.idstatus=e.status_id WHERE ei.id=? AND e.id=? AND ei.imagem_id=? AND i.obra_id=e.obra_id AND o.status_obra=0 AND UPPER(s.nome_status)='EF' AND COALESCE(e.arquivada,0)=0 AND COALESCE(e.em_hold,0)=0 AND LOWER(COALESCE(e.status,'')) NOT LIKE 'cancel%' AND LOWER(TRIM(COALESCE(i.tipo_imagem,'')))<>'planta humanizada'", 'iii', [(int)$p['entrega_item_id'],(int)$p['entrega_id'],(int)$p['imagem_id']])) {
        throw new RuntimeException('A imagem não pertence mais a esta entrega EF elegível.');
    }
    if (!in_array($action, ['discard','restore','reprocess','recover'], true)) {
        throw new RuntimeException('Ação inválida.');
    }
    if ($action !== 'restore' && in_array($p['estado'], ['INVALIDADO','CANCELADO','ENVIADO','DISPENSADO','DESCARTADO','NAO_APLICAVEL','RENDER_EXISTENTE'], true)) {
        throw new RuntimeException('Preparação encerrada. Recarregue a fila.');
    }
    if (in_array($action, ['recover','reprocess'], true) && (int)$p['reprocessar'] === 1) {
        return;
    }
    if ($action === 'discard' && !$p['versao_sha256']) {
        throw new RuntimeException('Aguarde a primeira análise do worker atualizado para registrar a versão do descarte.');
    }
    if ($action === 'recover') {
        $e = json_decode($p['evidencia_json'] ?? '{}', true) ?: [];
        $attempt = render_ef_rows($conn, "SELECT rt.* FROM render_tentativas rt JOIN render_alta r ON r.idrender_alta=rt.render_id WHERE rt.id=? AND rt.imagem_id=? AND r.status='Aprovado' AND r.excluido_em IS NULL", 'ii', [(int)($e['tentativa_id'] ?? 0),(int)$p['imagem_id']])[0] ?? null;
        if (!$attempt || deadline_flow_approved_attempt($conn, (int)$attempt['render_id'], (int)$p['imagem_id'])['id'] != $attempt['id']) {
            throw new RuntimeException('A origem aprovada mudou. Solicite nova análise.');
        }
        $capture = render_ef_rows($conn, 'SELECT * FROM render_job_snapshot_capturas WHERE deadline_job_id=? FOR UPDATE', 's', [$attempt['deadline_job_id']])[0] ?? null;
        if ($capture && in_array($capture['estado'], ['PENDENTE','CAPTURANDO'], true)) {
            return;
        }
        render_ef_exec($conn, "INSERT INTO render_job_snapshot_capturas (deadline_job_id,tentativa_id,imagem_id,prioridade) VALUES (?,?,?,10) ON DUPLICATE KEY UPDATE estado='PENDENTE',tentativas=0,prioridade=10,disponivel_em=NOW()", 'sii', [$attempt['deadline_job_id'],(int)$attempt['id'],(int)$p['imagem_id']]);
        render_ef_exec($conn, "INSERT INTO render_job_snapshot_eventos (deadline_job_id,tentativa_id,estado,mensagem) VALUES (?,?,'PENDENTE',?)", 'sis', [$attempt['deadline_job_id'],(int)$attempt['id'],"Nova recuperação solicitada pelo colaborador #$actor; sem executar Max."]);
    }
    // Cancel only pre-authorization work. Preserve configuration and original blocker.
    if ($r && $r['status'] !== 'CANCELADO') {
        render_ef_exec($conn, "UPDATE render_ef_solicitacoes SET status='CANCELADO',worker_id=NULL,mensagem='Preparação encerrada para nova decisão operacional.' WHERE id=?", 'i', [(int)$r['id']]);
        render_ef_audit($conn, (int)$r['id'], $actor);
    }
    $event = json_encode(['action' => $action,'actor' => $actor,'at' => render_ef_rows($conn, 'SELECT NOW() at')[0]['at'],'version' => $p['versao_sha256'],'previous_state' => $p['estado']], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    if ($action === 'discard') {
        render_ef_exec($conn, "UPDATE render_ef_preparacoes SET estado='DESCARTADO',reprocessar=0,reavaliar_em=NULL,auditoria_json=JSON_ARRAY_APPEND(COALESCE(auditoria_json,'[]'),'$',JSON_EXTRACT(?,'$')) WHERE id=?", 'si', [$event,$id]);
    } else {
        render_ef_exec($conn, "UPDATE render_ef_preparacoes SET estado=IF(estado='DESCARTADO','IMPEDIMENTO',estado),reprocessar=1,reavaliar_em=NOW(),auditoria_json=JSON_ARRAY_APPEND(COALESCE(auditoria_json,'[]'),'$',JSON_EXTRACT(?,'$')) WHERE id=?", 'si', [$event,$id]);
    }
}
