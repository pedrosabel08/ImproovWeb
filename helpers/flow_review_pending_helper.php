<?php

/** Read-only classification for the Pendências view; never used by the approval queue. */
require_once __DIR__ . '/imagem_contexto_operacional_helper.php';

/** Keep chronological SLA evidence separate from the last event by ID. */
function flow_review_historicos_lote(mysqli $conn, array $ids, string $tipo = 'imagem'): array
{
    if (!in_array($tipo, ['imagem', 'animacao'], true)) throw new InvalidArgumentException('Invalid review task type');
    $ids = array_values(array_unique(array_filter(array_map('intval', $ids), static fn($id) => $id > 0)));
    $cache = &$GLOBALS['MOTOR_REQUISITOS_CACHE'][spl_object_id($conn)]['review_historicos'][$tipo];
    if (!is_array($cache)) $cache = [];
    $new = array_diff($ids, array_keys($cache));
    if ($new) {
        $field = 'funcao_' . $tipo . '_id';
        $in = implode(',', $new);
        $sql = "SELECT last_event.$field AS tarefa_id, h.status_anterior, h.status_novo, h.data_aprovacao AS data,
                       last_event.sla_inicio
                  FROM (SELECT $field, MAX(id) AS ultimo_id,
                               MAX(CASE WHEN status_novo='Em aprovação' THEN data_aprovacao END) AS sla_inicio
                          FROM historico_aprovacoes WHERE $field IN ($in) GROUP BY $field) last_event
                  JOIN historico_aprovacoes h ON h.id=last_event.ultimo_id";
        $result = $conn->query($sql);
        foreach ($new as $id) $cache[$id] = null;
        while ($row = $result->fetch_assoc()) $cache[(int) $row['tarefa_id']] = $row;
    }
    return array_intersect_key($cache, array_fill_keys($ids, true));
}

function flow_review_pending_time(?string $value): ?int
{
    if (!$value || str_starts_with($value, '0000-')) return null;
    $time = strtotime($value);
    return $time === false ? null : $time;
}

function flow_review_pending_policy_uses_successors(?string $policy): bool
{
    return $policy !== null && !in_array($policy, [
        'FINALIZACAO',
        'FINALIZACAO_PLANTA_HUMANIZADA',
        'POS_PRODUCAO',
        'ALTERACAO',
    ], true);
}

function flow_review_pending_needs_successors(array $tasks): bool
{
    foreach ($tasks as $task) {
        if (($task['tipo_tarefa'] ?? 'imagem') === 'imagem'
            && flow_planejamento_normalizar((string) ($task['status'] ?? '')) === 'aprovado com ajustes'
            && flow_review_pending_policy_uses_successors(motor_requisitos_politica_funcao_imagem($task))
        ) {
            return true;
        }
    }
    return false;
}

/** Latest task cycle/status, rather than the first-ever start in execution summaries. */
function flow_review_pending_evidence(array $stage, array $logs): array
{
    $status = flow_planejamento_normalizar((string) $stage['status']);
    $since = null;
    $started = null;
    $last = null;
    foreach ($logs as $log) {
        $time = flow_review_pending_time($log['data'] ?? null);
        if ($time === null) continue;
        $new = flow_planejamento_normalizar((string) ($log['status_novo'] ?? ''));
        $old = flow_planejamento_normalizar((string) ($log['status_anterior'] ?? ''));
        $transition = $new !== $old || !empty($log['review_event']);
        if ($transition) $last = max($last ?? $time, $time);
        if ($new === $status && $transition) $since = $time;
        if ($new === 'nao iniciado') $started = null;
        if ($new === 'em andamento' && $old !== $new) $started = $time;
        if ($started === null && in_array($new, ['em aprovacao', 'ajuste', 'aprovado', 'aprovado com ajustes', 'finalizado'], true)) {
            $started = $time;
        }
    }
    $cycle = $stage['ultimo_ciclo'] ?? [];
    $cycleStart = flow_review_pending_time($cycle['inicio_referencia_em'] ?? null);
    if ($cycleStart !== null) {
        // A pending adjustment cycle has not started, even if an older cycle did.
        $started = ($cycle['situacao'] ?? '') === 'AGUARDANDO_INICIO' ? null : $cycleStart;
    }
    return [
        'since' => max($since ?? 0, $cycleStart ?? 0) ?: null,
        'started' => $started,
        'last' => max($last ?? 0, $cycleStart ?? 0) ?: null,
    ];
}

/** Substatus changes and HOLD round trips do not start a new production round. */
function flow_review_pending_round_starts(array $history): array
{
    $previous = [];
    $starts = [];
    foreach ($history as $row) {
        if (flow_planejamento_status_hold((string) ($row['status_nome'] ?? ''))) continue;
        $image = (int) $row['imagem_id'];
        $status = (int) $row['status_id'];
        if (!isset($previous[$image]) || $previous[$image] !== $status) {
            $starts[$image] = flow_review_pending_time($row['data_movimento'] ?? null);
        }
        $previous[$image] = $status;
    }
    return $starts;
}

/**
 * Dependency edges come exclusively from the motor's evaluated task origins.
 * A task may have several predecessors/successors, including another image.
 * No function ID ordering or most-recent-task heuristic is used here.
 * @return array<int, ?string> task ID => approval|adjustment|direction|null
 */
function flow_review_pending_classify(array $contexts, array $logs, array $roundStarts = []): array
{
    $stages = [];
    $successors = [];
    $evidence = [];
    foreach ($contexts as $context) {
        foreach ($context['etapas'] as $stage) {
            $id = (int) $stage['funcao_imagem_id'];
            $stages[$id] = $stage;
            $evidence[$id] = flow_review_pending_evidence($stage, $logs[$id] ?? []);
            foreach ($stage['requisitos_inicio']['requisitos_avaliados'] ?? [] as $requirement) {
                $parent = (int) ($requirement['origem_tarefa']['id'] ?? 0);
                // Optional/project requirements and subtype aggregate hints are not task dependencies.
                if (
                    $parent && $parent !== $id && !empty($requirement['obrigatorio'])
                    && in_array($requirement['tipo'] ?? '', ['PRODUCAO', 'APROVACAO'], true)
                    && ($requirement['codigo'] ?? '') !== 'arquivos_finais_subtipo'
                ) {
                    $successors[$parent][$id] = $id;
                }
            }
        }
    }
    $result = [];
    foreach ($stages as $id => $stage) {
        $result[$id] = null;
        if (empty($stage['participa_operacao'])) continue;
        $status = flow_planejamento_normalizar((string) $stage['status']);
        $roundStart = $roundStarts[(int) $stage['imagem_id']] ?? null;
        $last = $evidence[$id]['last'];
        if ($roundStart && $last && $last < $roundStart) continue;
        if (($stage['estado_visual'] ?? '') === 'ATIVA') {
            $result[$id] = match ($status) {
                'em aprovacao' => 'approval',
                'ajuste', 'em ajuste' => 'adjustment',
                'aguardando direcao' => 'direction',
                default => null,
            };
        }
        if ($status !== 'aprovado com ajustes') continue;

        // The motor classifies Planta Humanizada as Finalização too.
        $policy = motor_requisitos_politica_funcao_imagem($stage);
        if ($policy === null) continue;
        $result[$id] = 'adjustment';
        if (!flow_review_pending_policy_uses_successors($policy)) continue;

        $boundary = $evidence[$id]['since'];
        if ($boundary === null) continue; // Missing legacy evidence must not hide unresolved work.
        $pending = array_values($successors[$id] ?? []);
        $seen = [$id => true];
        while ($pending) {
            $next = array_pop($pending);
            if (isset($seen[$next])) continue;
            $seen[$next] = true;
            if (!isset($stages[$next]) || empty($stages[$next]['participa_operacao'])) continue;
            $start = $evidence[$next]['started'];
            $nextRound = $roundStarts[(int) $stages[$next]['imagem_id']] ?? null;
            if ($start !== null && $start >= $boundary && (!$nextRound || $start >= $nextRound)) {
                $result[$id] = null;
                break;
            }
            // An old intermediate cycle cannot carry evidence into a newly reopened predecessor.
            if ($start !== null && $start < $boundary) continue;
            foreach ($successors[$next] ?? [] as $child) $pending[] = $child;
        }
    }
    return $result;
}

/** Enrich only the already-authorized response, without exposing other tasks. */
function flow_review_pending_enrich(mysqli $conn, array &$tasks, array $avaliacoes = []): void
{
    $imageIds = [];
    foreach ($tasks as $task) {
        if (($task['tipo_tarefa'] ?? 'imagem') === 'imagem') $imageIds[] = (int) $task['imagem_id'];
    }
    $imageIds = array_values(array_unique(array_filter($imageIds)));
    $categories = [];
    if ($imageIds) {
        $needsSuccessors = flow_review_pending_needs_successors($tasks);
        $contextIds = $imageIds;
        $ids = implode(',', $imageIds);
        // Include real dependent candidates even when their status keeps them out of Flow Review.
        // Same scope used by priority evidence: secondary images and the facade base's consumers.
        if ($needsSuccessors) {
            $result = $conn->query("SELECT DISTINCT i.idimagens_cliente_obra AS id
            FROM imagens_cliente_obra i
            WHERE i.idimagens_cliente_obra IN ($ids) OR i.imagem_principal_id IN ($ids)
               OR (i.obra_id IN (SELECT b.obra_id FROM imagens_cliente_obra b
                   WHERE b.idimagens_cliente_obra IN ($ids) AND LOWER(TRIM(b.tipo_imagem)) = 'fachada')
                   AND LOWER(TRIM(i.tipo_imagem)) IN ('fachada', 'imagem externa'))");
            $contextIds = array_column($result->fetch_all(MYSQLI_ASSOC), 'id');
        }
        $contexts = flow_imagens_contextos_operacionais_lote($conn, $contextIds, [
            'incluir_planejamento' => false,
            'incluir_fluxo' => false,
            'incluir_logs' => true,
            'avaliar_requisitos' => $needsSuccessors,
            'requisitos_precalculados' => $avaliacoes,
        ]);
        $allTasks = [];
        $logs = [];
        foreach ($contexts as &$context) {
            foreach ($context['etapas'] as $stage) $allTasks[] = ['tarefa_id' => $stage['funcao_imagem_id']];
            $logs += $context['logs_operacionais'];
            unset($context['logs_operacionais']);
        }
        unset($context);
        if ($allTasks) {
            // Resubmission may keep the same task status. Its explicit Review event is
            // evidence of the current round, unlike a deadline-only/no-op task update.
            $taskSql = implode(',', array_map('intval', array_column($allTasks, 'tarefa_id')));
            $snapshot = !empty($GLOBALS['MOTOR_REQUISITOS_CACHE'][spl_object_id($conn)]['snapshot']);
            if ($snapshot) {
                $reviewRows = array_filter(flow_review_historicos_lote($conn, array_column($allTasks, 'tarefa_id')));
            } else {
                $reviews = $conn->query("SELECT h.funcao_imagem_id, h.status_anterior, h.status_novo, h.data_aprovacao AS data
                FROM historico_aprovacoes h
                JOIN (SELECT funcao_imagem_id, MAX(id) AS id
                      FROM historico_aprovacoes WHERE funcao_imagem_id IN ($taskSql)
                      GROUP BY funcao_imagem_id) latest ON latest.id = h.id");
                $reviewRows = [];
                while ($review = $reviews->fetch_assoc()) $reviewRows[] = $review;
            }
            foreach ($reviewRows as $review) {
                $id = (int) ($review['funcao_imagem_id'] ?? $review['tarefa_id']);
                // Keep the evidence shape used by the classifier unchanged.
                unset($review['tarefa_id'], $review['sla_inicio']);
                $review['funcao_imagem_id'] = (string) $id;
                $logs[$id][] = $review + ['review_event' => true];
                usort($logs[$id], static fn($a, $b) => strcmp($a['data'], $b['data']) ?: (($a['idlog'] ?? PHP_INT_MAX) <=> ($b['idlog'] ?? PHP_INT_MAX)));
            }
        }
        $contextSql = implode(',', array_map('intval', $contextIds));
        $result = $conn->query("SELECT h.imagem_id, h.status_id, h.data_movimento, s.nome_status AS status_nome
            FROM historico_imagens h JOIN status_imagem s ON s.idstatus = h.status_id
            WHERE h.imagem_id IN ($contextSql) ORDER BY h.imagem_id, h.data_movimento, h.idhistorico");
        $roundStarts = flow_review_pending_round_starts($result->fetch_all(MYSQLI_ASSOC));
        $categories = flow_review_pending_classify($contexts, $logs, $roundStarts);
    }
    foreach ($tasks as &$task) {
        if (($task['tipo_tarefa'] ?? 'imagem') === 'imagem') {
            $category = $categories[(int) $task['idfuncao_imagem']] ?? null;
            // Direction is an existing backend flag; it takes precedence over approval.
            if ($category !== null && !empty($task['pendente_direcao'])) $category = 'direction';
        } else {
            // Animation owns its task/status; never collide with funcao_imagem IDs.
            $category = match (flow_planejamento_normalizar((string) $task['status'])) {
                'em aprovacao' => 'approval',
                'ajuste', 'em ajuste', 'aprovado com ajustes' => 'adjustment',
                'aguardando direcao' => 'direction',
                default => null,
            };
        }
        $task['flow_review_pending_category'] = $category;
    }
    unset($task);
}
