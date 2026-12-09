<?php
require_once __DIR__ . '/../config/session_bootstrap.php';
require_once __DIR__ . '/../conexao.php';
require_once __DIR__ . '/../helpers/motor_requisitos_helper.php';

flow_block_ensure_authenticated();
if (!flow_block_is_manager()) flow_block_json_response(['ok' => false, 'message' => 'Somente gestores podem liberar impedimentos.'], 403);
$origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
$originHost = $origin !== '' ? parse_url($origin, PHP_URL_HOST) : null;
$requestHost = parse_url('http://' . ($_SERVER['HTTP_HOST'] ?? ''), PHP_URL_HOST);
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') || in_array($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '', ['cross-site', 'same-site'], true) || ($origin !== '' && (!$originHost || strcasecmp((string) $originHost, (string) $requestHost) !== 0))) {
    flow_block_json_response(['ok' => false, 'message' => 'Requisição inválida.'], 400);
}
if (!pendencias_operacionais_table_exists($conn, 'liberacao_excepcional_dependencia')) {
    flow_block_json_response(['ok' => false, 'message' => 'A liberação excepcional ainda não foi instalada.'], 503);
}
$input = flow_block_read_json();
$taskId = (int) ($input['tarefa_id'] ?? 0);
$sourceId = (int) ($input['predecessora_id'] ?? 0);
$cycleId = (int) ($input['ajuste_historico_id'] ?? 0);
$action = (string) ($input['acao'] ?? '');
$reason = trim((string) ($input['motivo'] ?? ''));
if ($taskId <= 0 || $sourceId <= 0 || $cycleId <= 0 || !in_array($action, ['liberar', 'revogar'], true) || mb_strlen($reason) < 5 || mb_strlen($reason) > 2000) {
    flow_block_json_response(['ok' => false, 'message' => 'Informe um motivo entre 5 e 2000 caracteres.'], 400);
}
try {
    $conn->begin_transaction();
    // Bloqueia as duas tarefas sempre na mesma ordem, inclusive a predecessora
    // que recebe os eventos de revisão, antes de reavaliar o impedimento.
    $first = min($taskId, $sourceId); $last = max($taskId, $sourceId);
    $lock = $conn->prepare('SELECT idfuncao_imagem, status FROM funcao_imagem WHERE idfuncao_imagem IN (?, ?) ORDER BY idfuncao_imagem FOR UPDATE');
    $lock->bind_param('ii', $first, $last); $lock->execute();
    $locked = $lock->get_result()->fetch_all(MYSQLI_ASSOC);
    if (count($locked) !== 2) throw new DomainException('Tarefa ou dependência não encontrada.');
    $lock->close();
    $statuses = array_column($locked, 'status', 'idfuncao_imagem');
    if ($action === 'liberar' && !in_array($statuses[$taskId], ['Não iniciado', 'Ajuste'], true)) throw new DomainException('A tarefa não está aguardando início.');
    $evaluation = motor_requisitos_avaliar_funcao_imagem($conn, $taskId);
    $matching = array_values(array_filter($evaluation['requisitos_avaliados'] ?? [], static fn(array $r): bool =>
        (int) ($r['excecao']['predecessora_id'] ?? 0) === $sourceId && (int) ($r['excecao']['ajuste_historico_id'] ?? 0) === $cycleId));
    if (count($matching) !== 1) throw new DomainException('O impedimento ou o ciclo de ajuste mudou. Atualize a tarefa.');
    $item = $matching[0]; $existing = $item['excecao']['liberacao']; $actor = flow_block_actor_id();
    if ($action === 'liberar') {
        if ($existing || empty($item['bloqueia_inicio'])) throw new DomainException('Este impedimento já foi liberado ou deixou de estar pendente.');
        $code = (string) $item['codigo'];
        $stmt = $conn->prepare('INSERT INTO liberacao_excepcional_dependencia (tarefa_id, predecessora_id, ajuste_historico_id, requisito_codigo, motivo, liberado_por) VALUES (?, ?, ?, ?, ?, ?)');
        $stmt->bind_param('iiissi', $taskId, $sourceId, $cycleId, $code, $reason, $actor);
    } else {
        if (!$existing) throw new DomainException('Esta liberação já foi revogada ou deixou de estar vigente.');
        $id = (int) $existing['id'];
        $stmt = $conn->prepare('UPDATE liberacao_excepcional_dependencia SET ativo=NULL, revogado_por=?, revogado_em=NOW(), motivo_revogacao=? WHERE id=? AND ativo=1');
        $stmt->bind_param('isi', $actor, $reason, $id);
    }
    $stmt->execute();
    if ($stmt->affected_rows !== 1) throw new RuntimeException('Não foi possível registrar a alteração.');
    $stmt->close(); $conn->commit();
    flow_block_json_response(['ok' => true]);
} catch (Throwable $e) {
    $conn->rollback();
    error_log('Liberação excepcional: ' . $e->getMessage());
    flow_block_json_response(['ok' => false, 'message' => $e instanceof DomainException ? $e->getMessage() : 'Não foi possível registrar a alteração.'], $e instanceof DomainException ? 409 : 500);
}
