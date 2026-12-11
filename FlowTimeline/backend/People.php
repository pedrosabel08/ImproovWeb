<?php
declare(strict_types=1);

namespace FlowTimeline;

function people(array $plans, array $cycles, array $tasks, array $approvals, array $scope): array
{
    $rows = [];
    $add = static function (array $row, string $role, string $source, ?int $person, ?string $name,
        ?string $start = null, ?string $end = null, ?string $plannedEnd = null) use (&$rows, $scope): void {
        if (!$person) return;
        $reference = $source . ':' . $row['id'];
        $rows[] = ['id' => implode(':', [$reference, $role, $person, $row['function_id'] ?? '', $row['image_id'] ?? '']),
            'collaborator_id' => $person, 'name' => $name, 'role' => $role, 'obra_id' => $scope['obra_id'],
            'delivery_id' => isset($row['delivery_id']) ? (int)$row['delivery_id'] : null,
            'image_id' => isset($row['image_id']) ? (int)$row['image_id'] : null,
            'function_id' => isset($row['function_id']) ? (int)$row['function_id'] : null,
            'cycle_id' => $source === 'janela_operacional_ciclo' ? (int)$row['id'] : null,
            'planning_version_id' => isset($row['versao_id']) ? (int)$row['versao_id'] : null,
            'effective_start' => dateFact($start, $source), 'effective_end' => dateFact($end, $source),
            'planned_start' => dateFact($row['inicio_planejado'] ?? null, $source),
            'planned_end' => dateFact($plannedEnd, $source), 'confidence' => 'confirmed',
            'evidence_refs' => [$reference]];
    };
    foreach ($plans as $row) $add($row, 'planned_responsible', 'entrega_planejamento_item',
        (int)$row['person'], $row['person_name'], null, null, $row['fim_planejado']);
    foreach ($cycles as $row) {
        $add($row, 'assigned_responsible', 'janela_operacional_ciclo', (int)$row['responsavel_original_id'], $row['original_name'], $row['inicio_em']);
        $add($row, 'operational_cycle_responsible', 'janela_operacional_ciclo', (int)$row['responsavel_atual_id'],
            $row['current_name']);
    }
    foreach ($tasks as $row) $add($row, 'current_responsible', 'funcao_imagem', (int)$row['person'], $row['person_name']);
    foreach ($approvals as $row) {
        // An actor recorded in a transition is evidence of participation, not of execution.
        $state = mb_strtolower(trim((string)$row['status_novo']));
        if (!preg_match('/^(?:aprovad|reprovad|em aprovação)/u', $state)) continue;
        $add($row, 'approval_participant', 'historico_aprovacoes', (int)$row['actor'], $row['person_name'], $row['data_aprovacao']);
    }
    usort($rows, static fn($a, $b) => [(int)$a['collaborator_id'], $a['id']] <=> [(int)$b['collaborator_id'], $b['id']]);
    return $rows;
}

function groupPeople(array $rows, string $group): array
{
    $result = [];
    foreach (groupRows($rows, $group) as $key => $entries) {
        $distinct = static fn(string $field) => array_values(array_unique(array_filter(array_column($entries, $field), static fn($v) => $v !== null)));
        $result[] = ['key' => $key === '' ? null : $key, 'participation_count' => count($entries),
            'collaborator_count' => count($distinct('collaborator_id')), 'image_count' => count($distinct('image_id')),
            'delivery_count' => count($distinct('delivery_id')), 'function_ids' => $distinct('function_id'),
            'roles' => $distinct('role'), 'planning_version_ids' => $distinct('planning_version_id'),
            'cycle_ids' => $distinct('cycle_id'), 'deadline_compliance' => fact()];
    }
    return $result;
}

function operationalIntervals(array $cycles, array $pauses, bool $perTask = false): array
{
    $items = [];
    $byCycle = groupRows($pauses, 'ciclo_id');
    foreach ($cycles as $row) {
        $key = $perTask ? $row['id'] . ':' . $row['task_id'] : (string)$row['id'];
        if (isset($items['cycle:' . $key])) continue;
        $scope = ['cycle_id' => (int)$row['id'], 'delivery_id' => isset($row['delivery_id']) ? (int)$row['delivery_id'] : null,
            'image_id' => $perTask ? (int)$row['image_id'] : null, 'function_id' => $perTask ? (int)$row['function_id'] : null];
        $interval = interval('operational_cycle', $row['inicio_em'], $row['encerrado_em'], 'janela_operacional_ciclo', $row['id'], $scope,
            $row['situacao'] !== 'ENCERRADO' && $row['encerrado_em'] === null);
        $items['cycle:' . $key] = array_replace($interval, ['id' => $interval['id'] . ($perTask ? ':' . $row['task_id'] : '')]);
        foreach ($byCycle[$row['id']] ?? [] as $pause) {
            $value = interval('hold', $pause['inicio_em'], $pause['fim_em'], 'janela_operacional_pausa',
                $pause['id'], $scope, $pause['fim_em'] === null) + ['origin' => $pause['origem']];
            $items['pause:' . $pause['id'] . ':' . $key] = array_replace($value, ['id' => $value['id'] . ($perTask ? ':' . $row['task_id'] : '')]);
        }
    }
    return array_values($items);
}

function operationalMetrics(array $intervals): array
{
    $cycles = array_values(array_filter($intervals, static fn($r) => $r['type'] === 'operational_cycle'));
    $holds = groupRows(array_values(array_filter($intervals, static fn($r) => $r['type'] === 'hold')), 'cycle_id');
    $overlaps = [];
    foreach ($cycles as $cycle) {
        foreach ($holds[$cycle['cycle_id']] ?? [] as $hold) {
            $bounds = intervalIntersection($cycle, $hold);
            if ($bounds === null) continue;
            $overlaps[] = interval('cycle_hold_overlap', $bounds[0], $bounds[1], 'janela_operacional_pausa', $hold['id'], []);
        }
    }
    return intervalMetrics($cycles) + ['observed_cycle_hold_overlap_seconds' => intervalMetrics($overlaps)['union_seconds']];
}

function duplicateApprovals(array $rows): array
{
    $groups = [];
    foreach ($rows as $row) {
        $key = json_encode([$row['task_id'], $row['data_aprovacao'], $row['status_anterior'], $row['status_novo'],
            $row['actor'], $row['recorded_responsible']]);
        if ($row['data_aprovacao'] !== null) $groups[$key][] = $row;
    }
    $alerts = [];
    foreach ($groups as $group) {
        if (count($group) < 2) continue;
        $alerts[] = alert('possible_duplicate', 'Transições coincidentes preservadas como registros independentes.',
            ['image_id' => (int)$group[0]['image_id']], array_map(static fn($r) => 'historico_aprovacoes:' . $r['id'], $group));
    }
    return $alerts;
}
