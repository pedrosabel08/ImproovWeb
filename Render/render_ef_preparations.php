<?php

require_once __DIR__.'/../config/session_bootstrap.php';
require_once __DIR__.'/../conexao.php';
require_once __DIR__.'/render_ef_helpers.php';
require_once __DIR__.'/render_approval.php';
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
    $rows = render_ef_rows($conn, "SELECT p.*,i.imagem_nome,i.obra_id,o.nomenclatura,r.status request_status,r.plano_json,r.render_origem_id,r.confirmado_em,r.novo_job_id,r.submissao_iniciada_em,r.mensagem request_message,
      COALESCE(src.responsavel_id,0) responsavel_id
      FROM render_ef_preparacoes p JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=p.imagem_id
      JOIN obra o ON o.idobra=i.obra_id LEFT JOIN render_ef_solicitacoes r ON r.id=p.solicitacao_id
      LEFT JOIN render_alta src ON src.idrender_alta=r.render_origem_id
      WHERE p.estado NOT IN ('INVALIDADO','CANCELADO','DISPENSADO')
      AND LOWER(TRIM(COALESCE(i.tipo_imagem,''))) <> 'planta humanizada'
      AND (r.id IS NULL OR (r.confirmado_em IS NULL AND r.novo_job_id IS NULL AND r.submissao_iniciada_em IS NULL AND r.status NOT IN ('CANCELADO','CONCLUIDO')))
      AND EXISTS(SELECT 1 FROM entregas_itens ei JOIN entregas e ON e.id=ei.entrega_id JOIN status_imagem s ON s.idstatus=e.status_id
        WHERE ei.imagem_id=p.imagem_id AND e.obra_id=i.obra_id AND UPPER(s.nome_status)='EF' AND COALESCE(e.arquivada,0)=0 AND COALESCE(e.em_hold,0)=0 AND LOWER(COALESCE(e.status,'')) NOT LIKE 'cancel%')
      AND o.status_obra=0 ORDER BY p.entrega_id,p.id");
    $visible = [];
    foreach ($rows as $row) {
        if (!render_ef_authorized($conn, $session, $row)) {
            continue;
        }
        $link = render_ef_rows($conn, "SELECT e.id entrega_id,ei.id entrega_item_id FROM entregas_itens ei JOIN entregas e ON e.id=ei.entrega_id
            JOIN status_imagem s ON s.idstatus=e.status_id WHERE ei.imagem_id=? AND e.obra_id=? AND UPPER(s.nome_status)='EF'
            AND COALESCE(e.arquivada,0)=0 AND COALESCE(e.em_hold,0)=0 AND LOWER(COALESCE(e.status,'')) NOT LIKE 'cancel%'
            ORDER BY (e.id=?) DESC,e.id,ei.id LIMIT 1", 'iii', [(int)$row['imagem_id'],(int)$row['obra_id'],(int)$row['entrega_id']])[0] ?? null;
        if (!$link) {
            continue;
        }
        $row['entrega_id'] = $link['entrega_id'];
        $row['entrega_item_id'] = $link['entrega_item_id'];
        $plan = json_decode($row['plano_json'] ?? '{}', true) ?: [];
        $row['plan_hash'] = hash('sha256', (string)$row['plano_json']);
        $row['resolution'] = isset($plan['width'],$plan['height']) ? $plan['width'].' × '.$plan['height'] : null;
        if ($row['request_status'] === 'PRONTO' && empty($plan['blockers'])) {
            $row['estado'] = 'PRONTO';
        } elseif ($row['request_status'] === 'AGUARDANDO_MAX') {
            $row['estado'] = 'AGUARDANDO_MAX';
        } elseif (in_array($row['request_status'], ['ERRO','CONFIGURAR','ATENCAO'], true)) {
            $row['estado'] = 'IMPEDIMENTO';
        } elseif ($row['request_status']) {
            $row['estado'] = 'EM_PREPARACAO';
        }
        $row['mensagem'] = $row['request_message'] ?: $row['mensagem'];
        $row['evidence'] = json_decode($row['evidencia_json'] ?? '{}', true) ?: [];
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
            http_response_code(403);
            throw new RuntimeException('Preparação indisponível ou sem permissão.');
        }
        $action = (string)($_POST['action'] ?? '');
        $conn->begin_transaction();
        render_ef_rows($conn, 'SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE idimagens_cliente_obra=? FOR UPDATE', 'i', [(int)$row['imagem_id']]);
        if ($action === 'resolve') {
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
        } elseif ($action === 'reprocess') {
            if ($row['solicitacao_id']) {
                render_ef_exec($conn, "UPDATE render_ef_solicitacoes SET status='CANCELADO',mensagem='Reprocessamento explícito solicitado.' WHERE id=? AND confirmado_em IS NULL AND novo_job_id IS NULL AND submissao_iniciada_em IS NULL AND status IN ('ERRO','PRONTO','AGUARDANDO_MAX','CONFIGURAR')", 'i', [(int)$row['solicitacao_id']]);
                render_ef_audit($conn, (int)$row['solicitacao_id'], (int)$session['idcolaborador']);
            }
            render_ef_exec($conn, "UPDATE render_ef_preparacoes SET reprocessar=1 WHERE id=? AND reprocessar=0", 'i', [$id]);
        } else {
            throw new RuntimeException('Ação inválida.');
        }
        $conn->commit();
    }
    echo json_encode(['status' => 'sucesso','schema_ready' => true,'items' => $visible], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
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
    echo json_encode(['status' => 'erro','message' => $e->getMessage()],JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
}
