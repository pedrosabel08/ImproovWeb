<?php

require_once __DIR__.'/../config/session_bootstrap.php';
require_once __DIR__.'/../conexao.php';
require_once __DIR__.'/render_ef_helpers.php';
require_once __DIR__.'/render_approval.php';
require_once __DIR__.'/render_ef_preparation_actions.php';
require_once __DIR__.'/render_ef_preparation_messages.php';
require_once __DIR__.'/render_ef_preparation_coverage.php';
require_once __DIR__.'/render_manual_high_helpers.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
try {
    if (empty($_SESSION['logado'])) {
        http_response_code(401);
        throw new RuntimeException('Sessão expirada.');
    }
    $session = $_SESSION;
    $post = ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST';
    if ($post && (empty($session['render_ef_csrf']) || !hash_equals($session['render_ef_csrf'], (string)($_POST['csrf'] ?? '')))) {
        http_response_code(403);
        throw new RuntimeException('Atualize a página.');
    }
    session_write_close();
    $ready = (bool)render_ef_rows($conn, "SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='render_ef_preparacoes'");
    if (!$ready) {
        if ($post) {
            throw new RuntimeException('Migration da preparação automática pendente.');
        }
        echo json_encode(['status' => 'sucesso','schema_ready' => false,'items' => []]);
        exit;
    }
    $lifecycleReady = (bool)render_ef_rows($conn, "SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='render_ef_preparacoes' AND COLUMN_NAME='versao_sha256'");
    $manualReady = render_manual_high_ready($conn);
    $manualHistory = $manualReady && ($_GET['view'] ?? '') === 'manual_history';
    if (!$post && ($_GET['action'] ?? '') === 'coverage') {
        echo json_encode(render_ef_preparation_coverage($conn, $session, (int)($_GET['before'] ?? 0), (int)($_GET['delivery_id'] ?? 0)), JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }
    $discarded = ($_GET['view'] ?? $_POST['view'] ?? '') === 'discarded' || ($_POST['action'] ?? '') === 'restore';
    $stateFilter = $discarded ? "p.estado='DESCARTADO'" : "p.estado NOT IN ('INVALIDADO','CANCELADO','DISPENSADO','DESCARTADO','ENVIADO','NAO_APLICAVEL','RENDER_EXISTENTE')";
    if ($manualHistory) $stateFilter = "p.preparacao_origem='MANUAL_ALTA'";
    if (!$manualReady && ($_GET['view'] ?? '') === 'manual_history') $stateFilter = '1=0';
    $eligibility = "EXISTS(SELECT 1 FROM entregas_itens ei JOIN entregas e ON e.id=ei.entrega_id JOIN status_imagem s ON s.idstatus=e.status_id
        WHERE ei.imagem_id=p.imagem_id AND ei.id=p.entrega_item_id AND e.id=p.entrega_id AND e.obra_id=i.obra_id AND UPPER(s.nome_status)='EF' AND COALESCE(e.arquivada,0)=0 AND COALESCE(e.em_hold,0)=0 AND LOWER(COALESCE(e.status,'')) NOT LIKE 'cancel%')";
    $activeFilter = $discarded ? '1=1' : $eligibility;
    if ($manualReady) {
        $eligibility = "(p.preparacao_origem='MANUAL_ALTA' OR ($eligibility))";
        $activeFilter = $discarded ? '1=1' : $eligibility;
    }
    $requestFilter = $manualHistory ? '1=1' : "(p.estado='DESCARTADO' OR r.id IS NULL OR r.status<>'CANCELADO' OR p.reprocessar=1)";
    $completionFilter = $manualHistory ? '1=1' : "(r.id IS NULL OR r.novo_job_id IS NULL OR r.render_ef_id IS NULL OR r.status<>'CONCLUIDO')";
    $rows = render_ef_rows($conn, "SELECT p.*,i.imagem_nome,i.obra_id,o.nomenclatura,s.nome_status etapa_atual,r.status request_status,r.plano_json,r.render_origem_id,r.confirmado_em,r.novo_job_id,r.submissao_iniciada_em,r.mensagem request_message,
      ($eligibility) eligible,
      COALESCE(src.responsavel_id,0) responsavel_id
      FROM render_ef_preparacoes p JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=p.imagem_id
      JOIN status_imagem s ON s.idstatus=i.status_id
      JOIN obra o ON o.idobra=i.obra_id LEFT JOIN render_ef_solicitacoes r ON r.id=p.solicitacao_id
      LEFT JOIN render_alta src ON src.idrender_alta=r.render_origem_id
      WHERE $stateFilter
      AND $requestFilter
      AND LOWER(TRIM(COALESCE(i.tipo_imagem,''))) <> 'planta humanizada'
      AND $completionFilter
      AND $activeFilter
      AND o.status_obra=0 ORDER BY p.entrega_id,p.id");
    $visible = [];
    foreach ($rows as $row) {
        if (!render_ef_authorized($conn, $session, $row)) {
            continue;
        }
        $plan = json_decode($row['plano_json'] ?? '{}', true) ?: [];
        $row['plan_hash'] = hash('sha256', (string)$row['plano_json']);
        $row['resolution'] = isset($plan['width'],$plan['height']) ? $plan['width'].' × '.$plan['height'] : null;
        if ($manualHistory && in_array($row['estado'], ['ENVIADO','DISPENSADO','DESCARTADO','CANCELADO','INVALIDADO','NAO_APLICAVEL','RENDER_EXISTENTE'], true)) {
            // Historical outcome and evidence remain visible after leaving the queue.
        } elseif ($discarded) {
            $row['estado'] = 'DESCARTADO';
        } elseif ($row['submissao_iniciada_em'] || $row['novo_job_id'] || $row['request_status'] === 'RECONCILIAR') {
            $row['estado'] = 'RECONCILIACAO';
        } elseif ($row['confirmado_em']) {
            $row['estado'] = 'AGUARDANDO_SUBMISSAO';
        } elseif ($row['request_status'] === 'PRONTO' && empty($plan['blockers'])) {
            $row['estado'] = 'PRONTO';
        } elseif ($row['request_status'] === 'AGUARDANDO_MAX') {
            $row['estado'] = 'AGUARDANDO_MAX';
        } elseif (in_array($row['request_status'], ['ERRO','CONFIGURAR','ATENCAO'], true)) {
            $row['estado'] = 'IMPEDIMENTO';
        } elseif ($row['request_status'] && $row['request_status'] !== 'CANCELADO') {
            $row['estado'] = 'EM_PREPARACAO';
        }
        $row['operational_message'] = $row['request_message'];
        $row['evidence'] = json_decode($row['evidencia_json'] ?? '{}', true) ?: [];
        $capture = !empty($row['evidence']['deadline_job_id']) ? (render_ef_rows($conn, 'SELECT estado,tentativas,ultimo_erro,disponivel_em FROM render_job_snapshot_capturas WHERE deadline_job_id=?', 's', [$row['evidence']['deadline_job_id']])[0] ?? null) : null;
        $row['communication'] = render_ef_preparation_message($row, $capture);
        $safe = !$row['confirmado_em'] && !$row['submissao_iniciada_em'] && !$row['novo_job_id'] && $row['request_status'] !== 'PROCESSANDO';
        $row['can_discard'] = $lifecycleReady && $safe && !empty($row['versao_sha256']) && !$discarded;
        $row['can_reprocess'] = $lifecycleReady && $safe && !$discarded && !(int)$row['reprocessar'];
        $row['can_restore'] = $lifecycleReady && $safe && $discarded && (bool)$row['eligible'];
        $row['audit'] = json_decode($row['auditoria_json'] ?? '[]', true) ?: [];
        if ((int)$row['reprocessar'] === 1) {
            $row['processing_message'] = 'Reprocessamento solicitado. Aguardando análise do worker.';
        }
        unset($row['plano_json'],$row['evidencia_json']);
        $visible[] = $row;
    }
    if (!$post && ($_GET['action'] ?? '') === 'candidates') {
        $id = (int)($_GET['id'] ?? 0);
        $item = null;
        foreach ($visible as $candidate) {
            if ((int)$candidate['id'] === $id) {
                $item = $candidate;
            }
        }
        if (!$item) {
            http_response_code(403);
            throw new RuntimeException('Preparação indisponível ou sem permissão.');
        }
        $latest = render_ef_latest_max(render_ef_files($conn, (int)$item['imagem_id']));
        $history = ($_GET['history'] ?? '') === '1';
        $candidates = render_ef_approval_candidates($conn, (int)$item['imagem_id'], $latest, $history);
        foreach ($candidates as &$candidate) {
            $normalized = json_decode($candidate['normalizado_json'] ?? '{}', true) ?: [];
            $candidate['resolucao'] = !empty($normalized['RenderWidth']) && !empty($normalized['RenderHeight']) ? $normalized['RenderWidth'].' × '.$normalized['RenderHeight'] : null;
            $candidate['max'] = $normalized['scene'] ?? null;
            $candidate['max_match'] = null; // Upload renaming makes a filename comparison inconclusive.
            unset($candidate['normalizado_json']);
        } unset($candidate);
        echo json_encode(['status' => 'sucesso','items' => $candidates,'latest_max' => $latest,'history' => $history], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }
    if ($post) {
        $id = (int)($_POST['id'] ?? 0);
        $row = null;
        foreach ($visible as $candidate) {
            if ((int)$candidate['id'] === $id) {
                $row = $candidate;
            }
        }
        if (!$row) {
            $row = render_ef_rows($conn, 'SELECT p.*,i.obra_id,COALESCE(src.responsavel_id,0) responsavel_id FROM render_ef_preparacoes p JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=p.imagem_id LEFT JOIN render_ef_solicitacoes r ON r.id=p.solicitacao_id LEFT JOIN render_alta src ON src.idrender_alta=r.render_origem_id WHERE p.id=?', 'i', [$id])[0] ?? null;
            if (!$row || !render_ef_authorized($conn, $session, $row)) {
                http_response_code(403);
                throw new RuntimeException('Preparação indisponível ou sem permissão.');
            }
        }
        $action = (string)($_POST['action'] ?? '');
        $conn->begin_transaction();
        render_ef_rows($conn, 'SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE idimagens_cliente_obra=? FOR UPDATE', 'i', [(int)$row['imagem_id']]);
        if (in_array($action, ['discard','restore','reprocess','recover'], true)) {
            if (!$lifecycleReady) {
                throw new RuntimeException('Atualização do ciclo de vida pendente.');
            }
            render_ef_preparation_action($conn, $session, $id, $action);
        } elseif ($action === 'resolve') {
            $fresh = render_ef_rows($conn, 'SELECT p.estado,r.status,r.confirmado_em,r.submissao_iniciada_em,r.novo_job_id FROM render_ef_preparacoes p LEFT JOIN render_ef_solicitacoes r ON r.id=p.solicitacao_id WHERE p.id=? FOR UPDATE', 'i', [$id])[0];
            if ($fresh['estado'] !== 'IMPEDIMENTO' || $fresh['confirmado_em'] || $fresh['submissao_iniciada_em'] || $fresh['novo_job_id'] || $fresh['status'] === 'PROCESSANDO') {
                throw new RuntimeException('A preparação mudou. Recarregue a fila.');
            }
            $evidence = trim((string)($_POST['evidence'] ?? ''));
            $attemptId = (int)($_POST['attempt_id'] ?? 0);
            $roles = array_column(render_ef_rows($conn, 'SELECT c.nome FROM usuario_cargo uc JOIN cargo c ON c.id=uc.cargo_id WHERE uc.usuario_id=?', 'i', [(int)($session['idusuario'] ?? 0)]), 'nome');
            if (!render_ef_manager($session, $roles) || mb_strlen($evidence) < 20 || !deadline_flow_approval_pointer_ready($conn)) {
                throw new RuntimeException('Gestor deve informar tentativa e evidência verificável (mínimo 20 caracteres); migration de aprovação obrigatória.');
            }
            $attempt = render_ef_rows($conn, "SELECT rt.*,r.status render_status,r.tentativa_aprovada_id FROM render_tentativas rt JOIN render_alta r ON r.idrender_alta=rt.render_id WHERE rt.id=? AND rt.imagem_id=? AND r.imagem_id=rt.imagem_id AND r.status='Aprovado' AND r.excluido_em IS NULL AND rt.deadline_job_id IS NOT NULL AND (rt.status='APROVADA' OR rt.motivo_encerramento='APROVADA_NO_FLOW') FOR UPDATE", 'ii', [$attemptId,(int)$row['imagem_id']])[0] ?? null;
            if (!$attempt || $attempt['tentativa_aprovada_id']) {
                throw new RuntimeException('Tentativa inválida ou aprovação já resolvida. Recarregue.');
            }
            $latest = render_ef_latest_max(render_ef_files($conn, (int)$row['imagem_id']));
            $currentCandidates = render_ef_approval_candidates($conn, (int)$row['imagem_id'], $latest);
            if (!in_array($attemptId, array_map('intval', array_column($currentCandidates, 'id')), true)) {
                throw new RuntimeException('A tentativa não pertence aos candidatos da revisão atual. Recarregue.');
            }
            deadline_flow_save_approval_pointer($conn, ['idrender_alta' => $attempt['render_id']], $attemptId);
            $audit = json_encode(['actor' => (int)$session['idcolaborador'],'evidence' => $evidence,'attempt_id' => $attemptId], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            render_ef_exec($conn, "UPDATE render_ef_preparacoes SET auditoria_json=JSON_ARRAY_APPEND(COALESCE(auditoria_json,'[]'),'$',JSON_EXTRACT(?,'$')),mensagem='Tentativa resolvida manualmente; aguardando reprocessamento.',reprocessar=1 WHERE id=?", 'si', [$audit,$id]);
        } else {
            throw new RuntimeException('Ação inválida.');
        }
        $conn->commit();
    }
    echo json_encode(['status' => 'sucesso','schema_ready' => true,'lifecycle_ready' => $lifecycleReady,'items' => $visible] + render_ef_preparation_runtime($conn), JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
} catch (Throwable $e) {
    if (isset($conn)) {
        try {
            $conn->rollback();
        } catch (Throwable $ignored) {
        }
    }
    if (http_response_code() < 400) {
        http_response_code(400);
    }
    echo json_encode(['status' => 'erro','message' => $e->getMessage()], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
}
