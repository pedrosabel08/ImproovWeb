<?php

require_once __DIR__.'/render_ef_helpers.php';

function render_manual_high_ready(mysqli $conn): bool
{
    return count(render_ef_rows($conn, "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND
        ((TABLE_NAME='render_alta' AND COLUMN_NAME='finalidade') OR
         (TABLE_NAME='render_ef_preparacoes' AND COLUMN_NAME IN ('preparacao_origem','criado_por','etapa_solicitada_id','etapa_solicitada_nome')) OR
         (TABLE_NAME='render_ef_solicitacoes' AND COLUMN_NAME IN ('etapa_solicitada_id','etapa_solicitada_nome')))")) === 7;
}

/** Database evidence only. Files, hashes and reproduction are validated by the worker. */
function render_manual_high_candidate(mysqli $conn, array $image): array
{
    $candidates = render_ef_approval_candidates($conn, (int)$image['imagem_id'], null);
    $source = count($candidates) === 1 ? $candidates[0] : null;
    $normalized = json_decode($source['normalizado_json'] ?? '{}', true) ?: [];
    $image['render_origem_id'] = $source ? (int)$source['render_id'] : null;
    $image['tentativa_id'] = $source ? (int)$source['id'] : null;
    $image['numero_tentativa'] = $source['numero_tentativa'] ?? null;
    $image['revision'] = $source['stage_name'] ?? null;
    $image['original_resolution'] = !empty($normalized['RenderWidth']) && !empty($normalized['RenderHeight'])
        ? [(int)$normalized['RenderWidth'], (int)$normalized['RenderHeight']] : null;
    $image['target_description'] = stripos($image['imagem_nome'], 'fotomontagem') !== false
        ? 'Preservar as dimensões originais da fotomontagem'
        : 'Maior dimensão de pelo menos 5000 px, preservando originais maiores';
    $image['validation'] = !$source ? 'Aprovação ausente ou ambígua; o worker registrará o impedimento.'
        : (empty($source['snapshot_id']) ? 'Snapshot não localizado; preparação sujeita a impedimento.'
            : 'Origem e snapshot registrados. Integridade, arquivos, resolução e MAX serão conferidos pelo worker.');
    return $image;
}

/** Image lock serializes manual enqueue with EF discovery, authorization and discard. */
function render_manual_high_enqueue(mysqli $conn, array $session, int $imageId): array
{
    $conn->begin_transaction();
    try {
        $image = render_ef_rows($conn, "SELECT i.idimagens_cliente_obra imagem_id,i.imagem_nome,i.obra_id,i.status_id,
            s.nome_status etapa_atual,o.nomenclatura,o.nome_obra,0 responsavel_id
            FROM imagens_cliente_obra i JOIN status_imagem s ON s.idstatus=i.status_id JOIN obra o ON o.idobra=i.obra_id
            WHERE i.idimagens_cliente_obra=? AND o.status_obra=0 AND LOWER(TRIM(COALESCE(i.tipo_imagem,'')))<>'planta humanizada' FOR UPDATE", 'i', [$imageId])[0] ?? null;
        if (!$image) {
            throw new RuntimeException('Imagem indisponível para preparação.');
        }
        $candidate = render_manual_high_candidate($conn, $image);
        if ($candidate['render_origem_id']) {
            $image['responsavel_id'] = (int)(render_ef_rows($conn, 'SELECT responsavel_id FROM render_alta WHERE idrender_alta=?', 'i', [$candidate['render_origem_id']])[0]['responsavel_id'] ?? 0);
        }
        if (!render_ef_authorized($conn, $session, $image)) {
            throw new RuntimeException('Você não tem permissão para preparar esta imagem.');
        }
        $active = render_ef_rows($conn, "SELECT id FROM render_ef_solicitacoes WHERE imagem_id=? AND operacao_ativa_imagem IS NOT NULL FOR UPDATE", 'i', [$imageId])[0] ?? null;
        $prior = render_ef_rows($conn, "SELECT id FROM render_ef_preparacoes WHERE imagem_id=? AND
            (solicitacao_id=? OR (preparacao_origem='MANUAL_ALTA' AND estado NOT IN ('INVALIDADO','CANCELADO','DISPENSADO','DESCARTADO','ENVIADO','NAO_APLICAVEL','RENDER_EXISTENTE')))
            ORDER BY id LIMIT 1 FOR UPDATE", 'ii', [$imageId,(int)($active['id'] ?? 0)])[0] ?? null;
        if ($prior || $active) {
            $conn->commit();
            return ['imagem_id' => $imageId,'id' => $prior['id'] ?? null,'existing' => true,'message' => 'Já existe uma preparação ou envio para esta imagem. Acompanhe a operação existente.'];
        }
        $audit = json_encode([['action' => 'manual_request','origin' => 'MANUAL_ALTA','actor' => (int)$session['idcolaborador'],
            'at' => render_ef_rows($conn, 'SELECT NOW() at')[0]['at'],'stage' => $image['etapa_atual'],
            'revision' => $candidate['revision'],'render_origem_id' => $candidate['render_origem_id'],
            'tentativa_id' => $candidate['tentativa_id'],'requested_resolution' => $candidate['target_description']]], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        render_ef_exec($conn, "INSERT INTO render_ef_preparacoes
            (imagem_id,entrega_id,entrega_item_id,contexto_sha256,estado,mensagem,evidencia_json,auditoria_json,reprocessar,preparacao_origem,criado_por,etapa_solicitada_id,etapa_solicitada_nome)
            VALUES (?,NULL,NULL,?,'PENDENTE','Solicitação manual recebida. Aguardando validação técnica do worker.',?,?,1,'MANUAL_ALTA',?,?,?)", 'isssiis',
            [$imageId,hash('sha256', random_bytes(32)),json_encode($candidate, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),$audit,(int)$session['idcolaborador'],(int)$image['status_id'],$image['etapa_atual']]);
        $id = $conn->insert_id;
        $conn->commit();
        return ['imagem_id' => $imageId,'id' => $id,'existing' => false,'message' => 'Solicitação manual incluída na fila. O envio exige conferência e autorização após as validações.'];
    } catch (Throwable $error) {
        $conn->rollback();
        throw $error;
    }
}
