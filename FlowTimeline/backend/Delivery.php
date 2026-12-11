<?php
declare(strict_types=1);

namespace FlowTimeline;

function graph(int $obra, ?array $releases, bool $details = false): array
{
    $edges = $events = $alerts = [];
    foreach ($releases ?? [] as $row) {
        $origin = (int)$row['origin_id'];
        $destination = (int)$row['destination_id'];
        $image = (int)$row['image_id'];
        $reference = 'pre_alt_liberacao_itens:' . $row['id'];
        $release = ['id' => (int)$row['id'], 'release_id' => (int)$row['liberacao_id'],
            'pre_alt_item_id' => (int)$row['pre_alt_item_id'], 'image_id' => $image,
            'released_at' => dateFact($row['released_at'], 'pre_alt_liberacao_itens'),
            'recorded_deadline' => dateFact($row['prazo'], 'pre_alt_liberacao_itens'), 'evidence_refs' => [$reference]];
        $events[] = $release + ['origin_delivery_id' => $origin ?: null, 'destination_delivery_id' => $destination ?: null, 'result' => $row['result']];
        if (!$origin || !$destination) {
            $alerts[] = alert('incomplete_release', 'Liberação com identidade de entrega incompleta.', ['image_id' => $image], [$reference]);
            continue;
        }
        $key = 'edge:' . hash('sha256', json_encode([$obra, $origin, $destination, $row['result']]));
        if (!isset($edges[$key])) {
            $edges[$key] = ['id' => $key, 'origin_delivery_id' => $origin, 'destination_delivery_id' => $destination,
                'origin_availability' => $row['present_origin'] === null ? 'missing' : 'present',
                'destination_availability' => $row['present_destination'] === null ? 'missing' : 'present',
                'result' => $row['result'], 'releases' => [], 'image_ids' => [], 'missing' => []];
        }
        $edges[$key]['releases'][] = $release;
        $edges[$key]['image_ids'][$image] = $image;
        if ($row['present_destination'] !== null && $row['destination_type'] === 'PADRAO' && !(bool)$row['in_destination']) {
            $edges[$key]['missing'][$image] = $image;
        }
    }
    foreach ($edges as &$edge) {
        $refs = array_merge(...array_column($edge['releases'], 'evidence_refs'));
        $edge['evidence_refs'] = $refs;
        $edge['release_record_count'] = fact(count($edge['releases']), 'pre_alt_liberacao_itens', 'derived');
        $edge['distinct_image_count'] = fact(count($edge['image_ids']), 'pre_alt_liberacao_itens', 'derived');
        $edge['image_ids'] = fact(array_values($edge['image_ids']), 'pre_alt_liberacao_itens', 'derived');
        $dates = array_column(array_column($edge['releases'], 'released_at'), 'value');
        $dates = array_values(array_filter($dates));
        sort($dates);
        $edge['release_date'] = dateFact($dates[0] ?? null, 'pre_alt_liberacao_itens', 'derived');
        $edge['last_release_date'] = dateFact($dates[count($dates) - 1] ?? null, 'pre_alt_liberacao_itens', 'derived');
        if ($edge['destination_availability'] === 'missing' || $edge['origin_availability'] === 'missing') {
            $alerts[] = alert('missing_delivery', 'Entrega histórica da relação ausente.', ['connection_id' => $edge['id']], $refs);
        }
        if ($edge['missing']) {
            $edge['scope_discrepancies'] = ['availability' => 'available', 'confidence' => 'divergent',
                'description' => 'Há imagens liberadas ausentes do escopo atual do destino.', 'image_ids' => array_values($edge['missing'])];
            $alerts[] = alert('scope_discrepancy', $edge['scope_discrepancies']['description'],
                ['delivery_id' => $edge['destination_delivery_id'], 'image_ids' => array_values($edge['missing'])], $refs);
        }
        $edge['releases'] = collection($details ? $edge['releases'] : null, 'not_loaded');
        unset($edge['missing']);
    }
    unset($edge);
    return ['edges' => array_values($edges), 'releases' => $events, 'alerts' => $alerts];
}

function normalizeDelivery(int $obra, array $row, ?array $groups, ?array $historical, ?array $versions, ?array $cycles, array $reviews): array
{
    $id = (int)$row['id'];
    $scope = ['type' => 'delivery', 'obra_id' => $obra, 'delivery_id' => $id];
    $source = $row['tipo_entrega'] === 'P00' ? 'entregas_p00_versoes' : 'entregas_itens';
    $knownModality = in_array($row['tipo_entrega'], ['P00', 'PADRAO'], true);
    $total = $done = $pending = 0;
    $statuses = $starts = $first = $alerts = [];
    foreach ($groups ?? [] as $group) {
        $count = (int)$group['total'];
        $total += $count;
        if (delivered($group['status'])) $done += $count;
        if (in_array($group['status'], ['Pendente', 'Entrega pendente'], true)) $pending += $count;
        $statuses[] = fact(['label' => $group['status'], 'count' => $count], $source, 'derived');
        if ($date = dateValue($group['first_delivery'])) $first[] = $date;
    }
    foreach ($cycles ?? [] as $cycle) if ($start = dateValue($cycle['inicio_em'])) $starts[] = $start;
    if ($groups !== null && $knownModality && $total > 0 &&
        ((delivered($row['status']) && $done !== $total) || (!delivered($row['status']) && $done === $total))) {
        $alerts[] = alert('aggregate_status_discrepancy', 'Status agregado diverge dos resultados dos itens ou versões.', $scope);
    }
    foreach (['data_recebimento', 'created_at', 'data_prevista', 'data_conclusao'] as $field) {
        if ($row[$field] !== null && dateValue($row[$field]) === null) {
            $alerts[] = alert('invalid_date', 'Data inválida registrada na entrega.', $scope + ['field' => $field], ['entregas:' . $id]);
        }
    }
    $dates = [
        'received' => dateFact($row['data_recebimento'], 'entregas'),
        'created' => dateFact($row['created_at'], 'entregas'),
        'recorded_delivery_deadline' => dateFact($row['data_prevista'], 'entregas'),
        'recorded_completion' => dateFact($row['data_conclusao'], 'entregas'),
        'confirmed_effective_start' => dateFact($starts ? min($starts) : null, 'janela_operacional_ciclo', 'partial'),
        'first_registered_delivery' => dateFact($first ? min($first) : null, $source, 'derived'),
        'last_confirmed_delivery' => fact(),
        'confirmed_integral_completion' => fact(),
        'original_contractual_deadline' => fact(),
        'production_release' => fact(),
    ];
    foreach ($versions ?? [] as $version) {
        if ($version['type'] === 'BASELINE') $dates['internal_baseline'] = $version['forecast_end'];
        if ($version['current']) {
            $dates['internal_current_forecast'] = $version['forecast_end'];
            $dates['planned_start'] = $version['planned_start'];
        }
    }
    $deviations = [];
    foreach (['recorded_delivery_deadline', 'internal_baseline', 'internal_current_forecast'] as $reference) {
        $deviations[$reference] = fact(elapsedDays($dates[$reference]['value'] ?? null,
            $dates['first_registered_delivery']['value']), 'first_registered_delivery', 'derived');
    }
    $integral = $dates['recorded_completion']['value'];
    if ($integral !== null) $alerts[] = alert('closure_unproven', 'A conclusão registrada não comprova integralidade.', $scope, ['entregas:' . $id]);
    $customerDelivery = $first ? 'recorded' : null;
    return ['id' => $id, 'stage' => $row['stage'], 'type' => $row['tipo_entrega'], 'nature' => fact(),
        'status' => fact($row['status'], 'entregas'), 'archived' => (bool)$row['arquivada'], 'on_hold' => (bool)$row['em_hold'],
        'dates' => $dates, 'first_recorded_delivery_deviation_days' => $deviations,
        'current_item_count' => fact($source === 'entregas_itens' && $groups !== null && $knownModality ? $total : null, $source,
            'derived', $source === 'entregas_p00_versoes' ? 'not_applicable' : 'unknown'),
        'unit_count' => fact($groups !== null && $knownModality ? $total : null, $source, 'derived'),
        'unit' => $source === 'entregas_p00_versoes' ? 'version' : 'item',
        'historically_released_image_count' => fact($historical === null ? null : count($historical), 'pre_alt_liberacao_itens', 'derived'),
        'current_progress' => fact($total && $knownModality ? ['delivered' => $done, 'pending' => $pending,
            'other' => $total - $done - $pending, 'total' => $total] : null, $source, 'derived'),
        'item_status_distribution' => $groups === null ? null : $statuses, 'planning' => collection($versions),
        'completion_state' => dimensions($scope, $customerDelivery, $reviews),
        'quality_alerts' => $alerts, 'evidence_refs' => ['entregas:' . $id],
        'coverage' => fact(['direct_cycles' => $cycles === null ? null : count(array_unique(array_column($cycles, 'id'))),
            'units' => $groups !== null && $knownModality ? $total : null], 'janela_operacional_ciclo', 'partial')];
}

function dimensions(array $scope, ?string $customerDelivery, array $reviews): array
{
    $open = array_filter($reviews, static fn($r) => in_array($r['status'], ['OPEN','OVERDUE','NOTIFIED','SNOOZED'], true)
        && ($r['item_id'] === null || $r['left_rvw_at'] === null));
    return ['scope' => $scope, 'internal_production' => fact(),
        'customer_delivery' => fact($customerDelivery, 'entrega_registrada', 'partial'),
        'customer_response' => fact($open ? 'awaiting_response' : null, 'review_batch'),
        'trajectory_closure' => fact('unproven', null, 'partial')];
}

function normalizeVersions(?array $rows, ?array $items = null, ?array $functions = null): ?array
{
    if ($rows === null) return null;
    $byVersion = groupRows($items ?? [], 'versao_id');
    $byFunction = groupRows($functions ?? [], 'versao_id');
    $previous = null;
    $result = [];
    foreach ($rows as $row) {
        $id = (int)$row['id'];
        $plans = [];
        foreach ($byVersion[$id] ?? [] as $item) {
            $plans[(int)$item['entrega_item_id']] = ['id' => (int)$item['id'], 'image_id' => (int)$item['image_id'],
                'function_id' => $item['function_id'] === null ? null : (int)$item['function_id'],
                'collaborator_id' => (int)$item['person'], 'planned_start' => dateFact($item['inicio_planejado'], 'entrega_planejamento_item'),
                'planned_end' => dateFact($item['fim_planejado'], 'entrega_planejamento_item')];
        }
        $forecast = dateFact($row['fim_previsto'], 'entrega_planejamento_versao');
        $changes = null;
        if ($previous !== null) {
            $changes = ['from_version_id' => $previous['id'], 'to_version_id' => $id,
                'forecast_delta_days' => elapsedDays($previous['forecast_end']['value'], $forecast['value'])];
            if ($items !== null) {
                $old = $previous['keyed_items'];
                $changes['added_item_ids'] = array_keys(array_diff_key($plans, $old));
                $changes['removed_item_ids'] = array_keys(array_diff_key($old, $plans));
                $changes['changed_items'] = [];
                foreach (array_intersect_key($plans, $old) as $key => $plan) {
                    $fields = array_diff_key($plan, ['id' => true]);
                    $oldFields = array_diff_key($old[$key], ['id' => true]);
                    if ($fields !== $oldFields) $changes['changed_items'][] = ['item_id' => $key, 'from' => $oldFields, 'to' => $fields];
                }
            }
        }
        $current = $row['versao_atual_id'] !== null ? $id === (int)$row['versao_atual_id'] : (bool)$row['vigente'];
        $entry = ['id' => $id, 'number' => (int)$row['numero'], 'type' => $row['tipo'], 'current' => $current,
            'state' => $row['status_plano'], 'plan_state' => $row['estado'],
            'is_baseline_reference' => $id === (int)$row['baseline_versao_id'],
            'forecast_end' => $forecast, 'planned_start' => dateFact($row['data_inicio'], 'entrega_planejamento_versao'),
            'recorded_r00_deadline' => dateFact($row['prazo_r00'], 'entrega_planejamento_versao'),
            'confirmed_at' => dateFact($row['confirmado_em'], 'entrega_planejamento_versao'),
            'confirmed_by' => fact($row['confirmado_por_colaborador_id'] === null ? null : (int)$row['confirmado_por_colaborador_id'], 'entrega_planejamento_versao'),
            'reason' => fact($row['motivo_codigo'], 'entrega_planejamento_versao'), 'changes' => $changes,
            'planned_items' => collection($items === null ? null : $plans, 'not_loaded'),
            'planned_functions' => collection($functions === null ? null : ($byFunction[$id] ?? []), 'not_loaded'),
            'evidence_refs' => ['entrega_planejamento_versao:' . $id]];
        $result[] = $entry;
        $previous = $entry + ['keyed_items' => $plans];
    }
    return $result;
}

function groupRows(array $rows, string $key): array
{
    $groups = [];
    foreach ($rows as $row) $groups[$row[$key]][] = $row;
    return $groups;
}

function normalizeItems(?array $rows, string $source): ?array
{
    if ($rows === null) return null;
    return array_map(static function (array $row) use ($source): array {
        $row['id'] = (int)$row['id'];
        $row['delivery_id'] = (int)$row['entrega_id'];
        $row['image_id'] = $row['imagem_id'] === null ? null : (int)$row['imagem_id'];
        $row['first_registered_delivery'] = dateFact($row['data_entregue'], $source);
        $row['recorded_deadline'] = dateFact($row['data_prevista'], $source);
        $row['currently_delivered'] = delivered($row['status']);
        $row['evidence_refs'] = [$source . ':' . $row['id']];
        unset($row['data_entregue'], $row['data_prevista'], $row['entrega_id'], $row['imagem_id']);
        return $row;
    }, $rows);
}
