<?php

const FLOW_EF_TECHNICAL_NOTE = 'Aprovação técnica do render em alta resolução (EF). A aprovação do cliente foi registrada em etapa anterior.';
const FLOW_MANUAL_HIGH_TECHNICAL_NOTE = 'Aprovação técnica do render manual em alta resolução. Etapa, aprovações produtivas, funções e entregas preservadas.';

/** The marker is stored on the separate technical render, never inferred from its stage. */
function render_manual_high_render(mysqli $conn, int $renderId): ?array
{
    $s = $conn->prepare('SELECT * FROM render_alta WHERE idrender_alta=?');
    $s->bind_param('i', $renderId);
    $s->execute();
    $render = $s->get_result()->fetch_assoc();
    $s->close();
    return $render && ($render['finalidade'] ?? '') === 'ALTA_MANUAL' ? $render : null;
}

/** Pure policy, also used by fixture tests. No customer approval is synthesized. */
function render_manual_high_approval_evidence(array $render, array $requests, array $source, array $attempts, array $approvedRenders): array
{
    require_once __DIR__ . '/render_approval.php';
    if (($render['finalidade'] ?? '') !== 'ALTA_MANUAL' || !empty($render['excluido_em']) || count($requests) !== 1) {
        throw new RuntimeException('Origem da aprovação técnica manual ausente ou ambígua.');
    }
    $request = $requests[0];
    if (($request['preparacao_origem'] ?? '') !== 'MANUAL_ALTA'
        || (int)($request['render_ef_id'] ?? 0) !== (int)$render['idrender_alta']
        || (int)$request['imagem_id'] !== (int)$render['imagem_id']
        || empty($request['novo_job_id'])
        || (!empty($render['deadline_job_id']) && $request['novo_job_id'] !== $render['deadline_job_id'])
        || (empty($render['deadline_job_id']) && (($render['status'] ?? '') !== 'Aprovado' || empty($render['tentativa_aprovada_id'])))
        || (int)$request['render_origem_id'] !== (int)($source['idrender_alta'] ?? 0)
        || (int)$source['idrender_alta'] === (int)$render['idrender_alta']
        || (int)$source['imagem_id'] !== (int)$render['imagem_id']
        || ($source['finalidade'] ?? '') === 'ALTA_MANUAL') {
        throw new RuntimeException('Vínculo do render manual com a origem aprovada inválido.');
    }
    $attempt = deadline_flow_select_approved_attempt($source, $attempts, (int)$request['origem_tentativa_id']);
    if ($attempt['deadline_job_id'] !== ($request['origem_job_id'] ?? null)) {
        throw new RuntimeException('O Job da tentativa de origem mudou.');
    }
    $current = array_values(array_filter($approvedRenders, static fn($r) => ($r['status'] ?? '') === 'Aprovado'
        && empty($r['excluido_em']) && ($r['finalidade'] ?? '') !== 'ALTA_MANUAL'));
    $versioned = array_values(array_filter($current, static fn($r) => preg_match('/^[RP]\d{2,}$/D', strtoupper($r['stage_name'] ?? ''))));
    if ($versioned) {
        $rank = static fn($r) => [str_starts_with(strtoupper($r['stage_name']), 'R'), (int)substr($r['stage_name'], 1)];
        usort($versioned, static fn($a, $b) => $rank($b) <=> $rank($a));
        $current = array_values(array_filter($versioned, static fn($r) => $rank($r) === $rank($versioned[0])));
    }
    if (count($current) !== 1 || (int)$current[0]['idrender_alta'] !== (int)$source['idrender_alta']) {
        throw new RuntimeException('A revisão aprovada vigente mudou ou está ambígua. A alta manual não aprovará outra revisão.');
    }
    return $request;
}

function render_manual_high_technical_context(mysqli $conn, int $renderId): ?array
{
    $render = render_manual_high_render($conn, $renderId);
    if (!$render) {
        return null;
    }
    require_once __DIR__ . '/render_ef_helpers.php';
    $requests = render_ef_rows($conn, 'SELECT * FROM render_ef_solicitacoes WHERE render_ef_id=?', 'i', [$renderId]);
    $source = render_ef_rows($conn, 'SELECT * FROM render_alta WHERE idrender_alta=? FOR UPDATE', 'i', [(int)($requests[0]['render_origem_id'] ?? 0)])[0] ?? [];
    $attempts = render_ef_rows($conn, 'SELECT * FROM render_tentativas WHERE render_id=? AND imagem_id=? FOR UPDATE', 'ii', [(int)($source['idrender_alta'] ?? 0), (int)$render['imagem_id']]);
    $approvedRenders = render_ef_rows($conn, "SELECT r.*,s.nome_status stage_name FROM render_alta r JOIN status_imagem s ON s.idstatus=r.status_id WHERE r.imagem_id=? AND r.status='Aprovado' AND r.excluido_em IS NULL", 'i', [(int)$render['imagem_id']]);
    $request = render_manual_high_approval_evidence($render, $requests, $source, $attempts, $approvedRenders);
    $technicalAttempts = render_ef_rows($conn, 'SELECT * FROM render_tentativas WHERE render_id=? AND imagem_id=? AND deadline_job_id=?', 'iis', [$renderId, (int)$render['imagem_id'], $request['novo_job_id']]);
    if (count($technicalAttempts) !== 1 || (empty($render['deadline_job_id']) && (int)$render['tentativa_aprovada_id'] !== (int)$technicalAttempts[0]['id'])) {
        throw new RuntimeException('Tentativa técnica não corresponde ao Job da solicitação manual.');
    }
    return $request;
}

/** Caller owns the transaction and the image lock. Only technical records change. */
function render_manual_high_approve_locked(mysqli $conn, int $renderId, array $session, string $csrf): array
{
    require_once __DIR__ . '/render_ef_helpers.php';
    require_once __DIR__ . '/deadline_flow.php';
    if (empty($session['render_ef_csrf']) || !hash_equals($session['render_ef_csrf'], $csrf)) {
        throw new RuntimeException('Atualize a página antes de aprovar o render em alta.');
    }
    $render = deadline_flow_lock_render($conn, $renderId);
    $request = render_manual_high_technical_context($conn, $renderId);
    if (!$request) {
        throw new RuntimeException('Render técnico manual não identificado.');
    }
    $source = render_ef_rows($conn, 'SELECT r.*,i.obra_id FROM render_alta r JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=r.imagem_id WHERE r.idrender_alta=?', 'i', [(int)$request['render_origem_id']])[0] ?? [];
    if (!$source || !render_ef_authorized($conn, $session, $source)) {
        throw new RuntimeException('Você não tem permissão para aprovar o render em alta desta imagem.');
    }
    $attempts = render_ef_rows($conn, 'SELECT * FROM render_tentativas WHERE render_id=? AND deadline_job_id=? FOR UPDATE', 'is', [$renderId, $request['novo_job_id']]);
    if (count($attempts) !== 1 || !in_array($attempts[0]['status'], ['EM_APROVACAO','APROVADA','EXCLUSAO_PENDENTE','ENCERRADA'], true)
        || !in_array($render['status'], ['Em aprovação','Aprovado'], true)
        || (in_array($attempts[0]['status'], ['EXCLUSAO_PENDENTE','ENCERRADA'], true) && ($attempts[0]['motivo_encerramento'] ?? '') !== 'APROVADA_NO_FLOW')) {
        throw new RuntimeException('O render em alta ainda não está concluído e disponível para aprovação técnica.');
    }
    render_ef_exec($conn, "UPDATE render_alta SET status='Aprovado',data=NOW() WHERE idrender_alta=?", 'i', [$renderId]);
    $result = deadline_flow_approve_locked($conn, $renderId);
    return ['status' => 'sucesso', 'success' => true, 'technical_manual_high' => true, 'skip_pos_producao' => true,
        'render_id' => $renderId, 'imagem_id' => (int)$render['imagem_id'], 'pos_producao_id' => 0,
        'tentativa_id' => $result['tentativa_id'], 'deadline_command_created' => $result['command']['created'] ?? false,
        'message' => 'Render em alta aprovado tecnicamente. O contexto produtivo da imagem foi preservado.'];
}

/** Read-only policy for worker-linked EF renders; never creates a customer approval. */
function render_ef_technical_context(mysqli $conn, int $renderId): bool
{
    if (render_manual_high_technical_context($conn, $renderId)) {
        return true;
    }
    $s = $conn->prepare('SELECT r.imagem_id,r.submitted,s.nome_status FROM render_alta r JOIN status_imagem s ON s.idstatus=r.status_id WHERE r.idrender_alta=?');
    $s->bind_param('i', $renderId);
    $s->execute();
    $r = $s->get_result()->fetch_assoc();
    $s->close();
    if (!$r || strtoupper(trim($r['nome_status'])) !== 'EF') {
        return false;
    }
    $s = $conn->prepare('SELECT render_origem_id,origem_tentativa_id,criado_em FROM render_ef_solicitacoes WHERE render_ef_id=?');
    $s->bind_param('i', $renderId);
    $s->execute();
    $requests = $s->get_result()->fetch_all(MYSQLI_ASSOC);
    $s->close();
    if (count($requests) > 1) {
        throw new RuntimeException('Origem da aprovação EF ambígua.');
    }
    // EF is also used for conventional submissions. Only a persisted worker
    // request authorizes the technical-only workflow; manual renders keep the
    // normal internal approval checks in the callers.
    if (!$requests) {
        return false;
    }
    $source = $requests[0]['render_origem_id'] ?? null;
    $sourceAttempt = $requests[0]['origem_tentativa_id'] ?? null;
    $s = $conn->prepare("SELECT DISTINCT old.idrender_alta
        FROM render_alta old
        JOIN status_imagem st ON st.idstatus=old.status_id
        WHERE old.imagem_id=? AND old.idrender_alta<>? AND old.status='Aprovado'
          AND old.excluido_em IS NULL AND UPPER(TRIM(st.nome_status))<>'EF'
          AND (? IS NULL OR old.idrender_alta=?)
          AND EXISTS (SELECT 1 FROM render_tentativas t WHERE t.render_id=old.idrender_alta AND t.imagem_id=old.imagem_id
              AND (t.status='APROVADA' OR t.motivo_encerramento IN ('APROVADA_NO_FLOW','APROVADA_SEM_JOB'))
              AND (? IS NULL OR t.id=?)
              AND (old.tentativa_aprovada_id=t.id OR (old.tentativa_aprovada_id IS NULL AND
                (SELECT COUNT(*) FROM render_tentativas t2 WHERE t2.render_id=old.idrender_alta AND
                  (t2.status='APROVADA' OR t2.motivo_encerramento IN ('APROVADA_NO_FLOW','APROVADA_SEM_JOB')))=1)))");
    $s->bind_param('iiiiii', $r['imagem_id'], $renderId, $source, $source, $sourceAttempt, $sourceAttempt);
    $s->execute();
    $rows = $s->get_result()->fetch_all(MYSQLI_ASSOC);
    $s->close();
    if (count($rows) !== 1) {
        throw new RuntimeException('Aprovação técnica EF impedida: aprovação anterior válida da imagem ausente ou ambígua.');
    }

    // Client decisions live on the external review item/version. The internal
    // Alteração approval ledger is a different workflow and is not universal.
    $approvalCutoff = $requests[0]['criado_em'] ?? $r['submitted'];
    if (empty($approvalCutoff)) {
        throw new RuntimeException('Aprovação técnica EF impedida: não foi possível verificar quando o render EF foi submetido.');
    }
    $s = $conn->prepare("SELECT d.id
        FROM imagem_decisoes d
        JOIN entregas_itens ei ON ei.id=d.entrega_item_id
        JOIN historico_aprovacoes_imagens hi ON hi.id=d.historico_imagem_id
        JOIN funcao_imagem fi ON fi.idfuncao_imagem=hi.funcao_imagem_id AND fi.imagem_id=ei.imagem_id
        WHERE ei.imagem_id=?
          AND d.decisao IN ('aprovado','aprovado_com_ajustes')
          AND d.created_at<=?
        ORDER BY d.created_at DESC, d.id DESC LIMIT 1");
    $s->bind_param('is', $r['imagem_id'], $approvalCutoff);
    $s->execute();
    $clientApproval = $s->get_result()->fetch_assoc();
    $s->close();
    if (!$clientApproval) {
        throw new RuntimeException('Aprovação técnica EF impedida: aprovação anterior do cliente não comprovada no Flow Review Externo.');
    }
    return true;
}

function render_ef_record_technical_approval(mysqli $conn, int $attemptId, bool $manualHigh = false): void
{
    $actor = (int)($_SESSION['idcolaborador'] ?? 0);
    if ($actor < 1) {
        throw new RuntimeException('Colaborador da aprovação técnica não identificado.');
    }
    $data = json_encode(['colaborador_id' => $actor, 'observacao' => $manualHigh ? FLOW_MANUAL_HIGH_TECHNICAL_NOTE : FLOW_EF_TECHNICAL_NOTE], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    $type = $manualHigh ? 'APROVACAO_TECNICA_ALTA_MANUAL' : 'APROVACAO_TECNICA_EF';
    $key = strtolower($type);
    $s = $conn->prepare('INSERT IGNORE INTO render_tentativa_eventos (tentativa_id,tipo,chave,dados_json) VALUES (?,?,?,?)');
    $s->bind_param('isss', $attemptId, $type, $key, $data);
    $s->execute();
    $s->close();
}
