<?php
require_once __DIR__ . '/../helpers/flow_review_pending_helper.php';

$checks = 0;
function pending_expect($actual, $expected, string $message): void {
    global $checks;
    if ($actual !== $expected) throw new RuntimeException($message . ': ' . json_encode($actual));
    $checks++;
}
function pending_task(int $id, int $function, string $status, int $image = 7): array {
    return ['idfuncao_imagem' => $id, 'imagem_id' => $image, 'funcao_id' => $function,
        'status' => $status, 'responsavel_id' => 8, 'responsavel_nome' => 'Responsável'];
}
function pending_log(string $time, string $old, string $new): array {
    return ['data' => '2026-12-' . $time, 'status_anterior' => $old, 'status_novo' => $new];
}
function pending_requirements(array $parents): array {
    return ['elegivel' => true, 'requisitos_avaliados' => array_map(static fn ($id) => [
        'codigo' => 'FUNCAO_ANTERIOR_CONCLUIDA', 'tipo' => 'PRODUCAO',
        'obrigatorio' => true, 'origem_tarefa' => ['id' => $id],
    ], $parents)];
}
function pending_classify(array $tasks, array $logs, array $dependencies = [], array $cycles = [], array $rounds = []): array {
    $requirements = [];
    foreach ($tasks as $task) $requirements[$task['idfuncao_imagem']] = pending_requirements($dependencies[$task['idfuncao_imagem']] ?? []);
    $byImage = [];
    foreach ($tasks as $task) $byImage[$task['imagem_id']][] = $task;
    $contexts = [];
    foreach ($byImage as $id => $imageTasks) {
        $contexts[$id] = flow_imagem_contexto_operacional_montar(['id' => $id], $imageTasks, $logs, [], $requirements, $cycles);
    }
    return flow_review_pending_classify($contexts, $logs, $rounds);
}

$tasks = [pending_task(20, 2, 'Aprovado com ajustes'), pending_task(30, 3, 'Aprovado com ajustes'), pending_task(40, 4, 'Em aprovação')];
$logs = [20 => [pending_log('01 08:00:00', 'Em aprovação', 'Aprovado com ajustes')],
    30 => [pending_log('01 09:00:00', 'Não iniciado', 'Em andamento'), pending_log('01 10:00:00', 'Em aprovação', 'Aprovado com ajustes')],
    40 => [pending_log('01 11:00:00', 'Não iniciado', 'Em andamento'), pending_log('01 12:00:00', 'Em andamento', 'Em aprovação')]];
$dependencies = [30 => [20], 40 => [30]];
pending_expect(pending_classify($tasks, $logs, $dependencies), [20 => null, 30 => null, 40 => 'approval'], 'Exemplo 1');
$tasks[2]['status'] = 'Aprovado com ajustes';
$logs[40][] = pending_log('01 13:00:00', 'Em aprovação', 'Aprovado com ajustes');
pending_expect(pending_classify($tasks, $logs, $dependencies), [20 => null, 30 => null, 40 => 'adjustment'], 'Exemplo 2');
$tasks[2]['status'] = 'Finalizado';
$logs[40][] = pending_log('01 14:00:00', 'Aprovado com ajustes', 'Finalizado');
pending_expect(pending_classify($tasks, $logs, $dependencies), [20 => null, 30 => null, 40 => null], 'Exemplo 3: conclusão pelo render');
pending_expect(pending_classify([pending_task(20, 2, 'Ajuste'), pending_task(30, 3, 'Em aprovação')], [], [30 => [20]]),
    [20 => 'adjustment', 30 => 'approval'], 'Exemplo 4: ambas ativas, mesmo com restrição de início');

foreach ([4, 5, 6, 7] as $function) {
    $terminal = [pending_task(10, $function, 'Aprovado com ajustes')];
    pending_expect(pending_classify($terminal, []), [10 => 'adjustment'], "Terminal $function mantém ajustes");
    $terminal[0]['status'] = 'Finalizado';
    pending_expect(pending_classify($terminal, []), [10 => null], "Terminal $function encerra com Finalizado");
}
foreach ([1, 2, 3, 8, 9] as $function) {
    $middle = [pending_task(10, $function, 'Aprovado com ajustes'), pending_task(40, 4, 'Em andamento')];
    $middleLogs = [10 => [pending_log('01 08:00:00', 'Em aprovação', 'Aprovado com ajustes')], 40 => [pending_log('01 11:00:00', 'Não iniciado', 'Em andamento')]];
    pending_expect(pending_classify($middle, $middleLogs)[10], 'adjustment', "Função $function não é superada por independente");
    pending_expect(pending_classify($middle, $middleLogs, [40 => [10]])[10], null, "Função $function é superada por dependente real");
}
$tasks[2]['status'] = 'Em andamento';
pending_expect(pending_classify($tasks, $logs, $dependencies), [20 => null, 30 => null, 40 => null], 'Produção sem revisão não é pendência');
pending_expect(pending_classify([pending_task(1, 4, 'Aguardando Direção')], []), [1 => 'direction'], 'Direção ativa');
pending_expect(pending_classify([pending_task(1, 2, 'Ajuste')], [1 => [pending_log('01 08:00:00', 'Finalizado', 'Ajuste')]]), [1 => 'adjustment'], 'Reabertura legítima');

// A successor from the old cycle must not supersede a newly reopened approval.
$reopened = [pending_task(20, 2, 'Aprovado com ajustes'), pending_task(30, 3, 'Em aprovação')];
$oldSuccessor = [20 => [pending_log('02 08:00:00', 'Em aprovação', 'Aprovado com ajustes')],
    30 => [pending_log('01 09:00:00', 'Não iniciado', 'Em andamento'), pending_log('02 09:00:00', 'Em andamento', 'Em aprovação')]];
pending_expect(pending_classify($reopened, $oldSuccessor, [30 => [20]])[20], 'adjustment', 'Envio posterior não inventa novo início da sucessora');
$oldBranch = $reopened;
$oldBranch[] = pending_task(40, 4, 'Em andamento');
$branchLogs = $oldSuccessor + [40 => [pending_log('02 11:00:00', 'Não iniciado', 'Em andamento')]];
pending_expect(pending_classify($oldBranch, $branchLogs, [30 => [20], 40 => [30]])[20], 'adjustment', 'Descendente não supera reabertura por um ciclo intermediário antigo');
$cycles = [30 => ['inicio_referencia_em' => '2026-12-02 10:00:00', 'situacao' => 'EM_EXECUCAO']];
pending_expect(pending_classify($reopened, $oldSuccessor, [30 => [20]], $cycles)[20], null, 'Novo ciclo da sucessora supera pendência atual');
$cycles[30]['situacao'] = 'AGUARDANDO_INICIO';
pending_expect(pending_classify($reopened, $oldSuccessor, [30 => [20]], $cycles)[20], 'adjustment', 'Ciclo aguardando início não supera');
pending_expect(pending_classify($reopened, [], [30 => [20]])[20], 'adjustment', 'Sem evidência legada não ocultar ajuste');

$phase = [7 => strtotime('2026-12-02 00:00:00')];
pending_expect(pending_classify([pending_task(40, 6, 'Aprovado com ajustes')], $logs, [], [], $phase)[40], null, 'Alteração de rodada antiga sai');
$newLogs = [40 => [pending_log('02 08:00:00', 'Em aprovação', 'Aprovado com ajustes')]];
pending_expect(pending_classify([pending_task(40, 6, 'Aprovado com ajustes')], $newLogs, [], [], $phase)[40], 'adjustment', 'Alteração da rodada atual permanece');
$newLogs[40][] = pending_log('03 08:00:00', 'Aprovado com ajustes', 'Aprovado com ajustes');
pending_expect(pending_classify([pending_task(40, 6, 'Aprovado com ajustes')], $newLogs, [], [], [7 => strtotime('2026-12-03 00:00:00')])[40], null, 'Mudança de prazo não reativa rodada antiga');
$resubmitted = [40 => [pending_log('01 08:00:00', 'Em andamento', 'Em aprovação'),
    pending_log('02 08:00:00', 'Em aprovação', 'Em aprovação') + ['review_event' => true]]];
pending_expect(pending_classify([pending_task(40, 4, 'Em aprovação')], $resubmitted, [], [], $phase)[40], 'approval', 'Reenvio explícito na rodada atual pode manter status');
pending_expect(pending_classify([pending_task(1, 2, 'Cancelado'), pending_task(2, 3, 'HOLD'), pending_task(3, 4, 'Finalizado')], []), [1 => null, 2 => null, 3 => null], 'Estados fora da operação');
$dispensed = pending_task(1, 2, 'Aprovado com ajustes'); $dispensed['responsavel_id'] = 15;
pending_expect(pending_classify([$dispensed], []), [1 => null], 'Não se aplica não gera pendência');
pending_expect(pending_classify([pending_task(1, 2, 'Aprovado com ajustes'), pending_task(2, 4, 'Em andamento', 8)],
    [1 => [pending_log('01 08:00:00', 'Em aprovação', 'Aprovado com ajustes')], 2 => [pending_log('01 10:00:00', 'Não iniciado', 'Em andamento')]], [2 => [1]])[1], null, 'Dependência real entre imagens');
$history = [
    ['imagem_id' => 7, 'status_id' => 2, 'status_nome' => 'R00', 'data_movimento' => '2026-12-01 08:00:00'],
    ['imagem_id' => 7, 'status_id' => 2, 'status_nome' => 'R00', 'data_movimento' => '2026-12-01 09:00:00'],
    ['imagem_id' => 7, 'status_id' => 7, 'status_nome' => 'HOLD', 'data_movimento' => '2026-12-01 10:00:00'],
    ['imagem_id' => 7, 'status_id' => 2, 'status_nome' => 'R00', 'data_movimento' => '2026-12-01 11:00:00'],
];
pending_expect(flow_review_pending_round_starts($history), [7 => strtotime('2026-12-01 08:00:00')], 'Substatus e HOLD não criam rodada');
$history[] = ['imagem_id' => 7, 'status_id' => 3, 'status_nome' => 'R01', 'data_movimento' => '2026-12-02 08:00:00'];
pending_expect(flow_review_pending_round_starts($history), [7 => strtotime('2026-12-02 08:00:00')], 'Avanço real de revisão define rodada');
echo "OK: $checks verificações de pendências operacionais.\n";
