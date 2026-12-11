<?php
declare(strict_types=1);

namespace FlowTimeline;

function limit(): int
{
    $limit = id('limit', false) ?? 50;
    if ($limit > 200) throw new HttpError('Limite máximo de 200 registros.', 400);
    return $limit;
}

function afterId(): int
{
    return id('cursor', false) ?? 0;
}

function idPage(array $items): array
{
    $limit = limit();
    $more = count($items) > $limit;
    $items = array_slice($items, 0, $limit);
    return collection($items, 'unknown', !$more) + ['page' => ['limit' => $limit,
        'next_cursor' => $more ? (string)$items[count($items) - 1]['id'] : null]];
}

function filters(string $endpoint): array
{
    $keys = match ($endpoint) {
        'obras' => ['q', 'status'],
        'overview' => [],
        'entrega' => ['entrega_id'],
        'imagem' => ['imagem_id'],
        'imagens' => ['q', 'categoria', 'etapa', 'bonus', 'entrega_id', 'imagem_id', 'colaborador_id', 'funcao_id'],
        'participantes' => ['q', 'entrega_id', 'imagem_id', 'funcao_id', 'colaborador_id', 'papel', 'agrupar', 'inicio', 'fim'],
        'acontecimentos' => ['q', 'categoria', 'inicio', 'fim', 'entrega_id', 'imagem_id', 'funcao_id', 'natureza', 'autor_id'],
    };
    $paginates = in_array($endpoint, ['obras', 'entrega', 'imagens', 'participantes', 'acontecimentos'], true);
    $allowed = array_merge($keys, $endpoint === 'obras' ? [] : ['obra_id'], $paginates ? ['cursor', 'limit'] : []);
    if (array_diff(array_keys($_GET), $allowed)) throw new HttpError('Parâmetro não aceito neste endpoint.', 400);
    if ($paginates) { limit(); param('cursor', 256); }
    $result = [];
    foreach ($keys as $key) {
        $value = str_ends_with($key, '_id') ? id($key, in_array($endpoint, ['entrega', 'imagem'], true)) : param($key);
        if ($value === null) continue;
        if (in_array($key, ['inicio', 'fim'], true) && (strlen($value) !== 10 || dateValue($value) === null)) {
            throw new HttpError('Data de filtro inválida.', 400);
        }
        if (in_array($key, ['status', 'bonus'], true)) {
            if (!in_array($value, $key === 'bonus' ? ['0','1'] : ['0','1','2'], true)) throw new HttpError('Filtro inválido.', 400);
            $value = (int)$value;
        }
        $allowedValues = match ($key) {
            'natureza' => ['occurred', 'planned', 'unknown'],
            'agrupar' => ['collaborator_id', 'function_id', 'delivery_id', 'image_id', 'role'],
            'papel' => ['planned_responsible','assigned_responsible','operational_cycle_responsible',
                'proven_executor','completion_responsible','approval_participant','current_responsible'],
            default => null,
        };
        if ($allowedValues !== null && !in_array($value, $allowedValues, true)) throw new HttpError('Filtro inválido.', 400);
        $result[$key] = $value;
    }
    if (isset($result['inicio'], $result['fim']) && $result['inicio'] > $result['fim']) throw new HttpError('Período inválido.', 400);
    return $result;
}

function makeEventCursor(array $row, array $filters, int $obra): string
{
    return rtrim(strtr(base64_encode(json_encode([$row['sort_at'], $row['source'], (string)$row['record_id'],
        hash('sha256', json_encode([$obra, $filters]))], JSON_THROW_ON_ERROR)), '+/', '-_'), '=');
}

function eventCursor(array $filters, int $obra): ?array
{
    $cursor = $_GET['cursor'] ?? null;
    if ($cursor === null) return null;
    $decoded = is_string($cursor) && strlen($cursor) <= 256 && preg_match('/^[a-zA-Z0-9_-]+$/D', $cursor)
        ? base64_decode(strtr($cursor, '-_', '+/'), true) : false;
    $data = $decoded === false ? null : json_decode($decoded, true);
    if (!is_array($data) || array_keys($data) !== [0,1,2,3] || count(array_filter($data, 'is_string')) !== 4
        || strlen($data[0]) > 26 || !preg_match('/^[a-z_]+$/D', $data[1]) || !preg_match('/^[0-9]{1,20}$/D', $data[2])
        || $data[3] !== hash('sha256', json_encode([$obra, $filters]))) {
        throw new HttpError('Cursor inválido para esta consulta.', 400);
    }
    return $data;
}

function normalizeEvent(int $obra, array $row): array
{
    $source = $row['source'];
    $id = $source . ':' . $row['record_id'];
    $at = dateValue($row['at_text']);
    $scope = ['obra_id' => $obra];
    foreach (['delivery_id', 'image_id', 'function_id'] as $key) $scope[$key] = isset($row[$key]) ? (int)$row[$key] : null;
    return ['id' => $id, 'category' => $row['category'], 'type' => $row['event_type'],
        'title' => $row['title'], 'description' => null, 'date' => dateFact($at === null ? null : substr($at, 0, 10), $source),
        'end_date' => dateFact($row['end_text'], $source), 'time' => $at !== null && strlen($at) > 10 ? substr($at, 11) : null,
        'precision' => $at === null ? null : (strlen($at) === 10 ? 'day' : 'second'), 'timezone' => null,
        'temporal_nature' => $row['temporal_nature'], 'author' => fact(isset($row['actor']) ? (int)$row['actor'] : null, $source),
        'source' => $source, 'relations' => $scope, 'navigation_context' => $scope,
        'confidence' => 'confirmed', 'possible_duplicate' => (bool)$row['possible_duplicate'], 'evidence_refs' => [$id]];
}

function normalizeRenders(array $rows): array
{
    $attempts = $rows['attempts'];
    if ($attempts !== null) {
        foreach ($attempts as &$row) {
            $snapshot = json_decode($row['normalizado_json'] ?? '{}', true);
            $options = ['options' => ['min_range' => 1]];
            $width = filter_var($snapshot['RenderWidth'] ?? null, FILTER_VALIDATE_INT, $options);
            $height = filter_var($snapshot['RenderHeight'] ?? null, FILTER_VALIDATE_INT, $options);
            $row['resolution'] = fact($width && $height ? ['width' => $width, 'height' => $height] : null, 'render_job_snapshots');
            $row['evidence_refs'] = ['render_tentativas:' . $row['id']];
            if ($row['snapshot_id'] !== null) $row['evidence_refs'][] = 'render_job_snapshots:' . $row['snapshot_id'];
            unset($row['normalizado_json']);
        }
        unset($row);
    }
    return ['renders' => collection($rows['renders']), 'attempts' => collection($attempts),
        'postproduction' => collection($rows['postproduction']), 'preparations' => collection($rows['preparations'])];
}

function evidenceIndex(array $payload, array $scope): object
{
    $evidence = [];
    $visit = static function (array $row) use (&$visit, &$evidence, $scope): void {
        foreach ($row['evidence_refs'] ?? [] as $ref) {
            [$source, $id] = explode(':', $ref, 2);
            $evidence[$ref] = ['id' => $ref, 'source' => $source, 'record_id' => $id, 'scope' => (object)$scope];
        }
        foreach ($row as $key => $value) {
            if ($key !== 'evidence_refs' && is_array($value)) $visit($value);
        }
    };
    $visit($payload);
    return (object)$evidence;
}

function projectIndicators(array $deliveries, ?array $releases, array $graph, ?array $issues, array $project, array $milestones, array $intervals): array
{
    $dates = [];
    foreach ($deliveries as $delivery) {
        foreach ($delivery['dates'] as $key => $date) {
            if (in_array($key, ['received','created','incoming_item_release','confirmed_effective_start','first_registered_delivery','recorded_completion'], true)
                && $date['value'] !== null) $dates[] = substr($date['value'], 0, 10);
        }
    }
    foreach ($milestones as $fact) if ($fact['value'] !== null) $dates[] = substr($fact['value'], 0, 10);
    $start = $dates ? min($dates) : null;
    $end = $dates ? max($dates) : null;
    $window = elapsedDays($start, $end);
    $business = null;
    if ($window !== null && $window >= 0 && $window < 36500 && (int)substr($start, 0, 4) >= 1970 && (int)substr($end, 0, 4) <= 2037) {
        require_once __DIR__ . '/../../helpers/planejamento_producao_helper.php';
        $business = \flow_planejamento_dias_uteis_entre($start, $end);
    }
    $operational = array_values(array_filter($intervals, static fn($r) => $r['type'] === 'operational_cycle'));
    $bounds = [];
    $byDelivery = groupRows(array_values(array_filter($operational, static fn($r) => $r['delivery_id'] !== null)), 'delivery_id');
    foreach ($byDelivery as $entries) {
        $sweep = [];
        foreach ($entries as $i) {
            if ($i['duration_seconds']['value'] === null || $i['duration_seconds']['value'] === 0) continue;
            $sweep[] = [timestamp($i['start']['value']), 1];
            $sweep[] = [timestamp($i['end']['value']), -1];
        }
        sort($sweep);
        $active = 0;
        foreach ($sweep as [$at, $change]) {
            $before = $active;
            $active += $change;
            if ($before === 0 && $active === 1) $bounds[] = [$at, 1];
            if ($before === 1 && $active === 0) $bounds[] = [$at, -1];
        }
    }
    sort($bounds);
    $active = $max = 0;
    foreach ($bounds as [, $change]) { $active += $change; $max = max($max, $active); }
    return ['delivery_count' => fact(count($deliveries), 'entregas', 'derived'),
        'deliveries_by_status' => fact(array_count_values(array_filter(array_column(array_column($deliveries, 'status'), 'value'))), 'entregas', 'derived'),
        'deliveries_by_stage' => fact(array_count_values(array_filter(array_column($deliveries, 'stage'))), 'status_imagem', 'derived'),
        'current_image_count' => $project['scope']['images'], 'bonus_image_count' => $project['scope']['bonus'],
        'deliveries_with_registered_delivery' => fact(count(array_filter($deliveries, static fn($d) =>
            $d['dates']['first_registered_delivery']['value'] !== null)), 'delivery_items_and_versions', 'partial'),
        'impediment_count' => fact($issues === null ? null : count($issues), 'flow_issue', 'partial'),
        'release_count' => fact($releases === null ? null : count($releases), 'pre_alt_liberacao_itens', 'derived'),
        'connection_count' => fact($releases === null ? null : count($graph['edges']), 'pre_alt_liberacao_itens', 'derived'),
        'scope_discrepancy_count' => fact($releases === null ? null : count(array_filter($graph['edges'], static fn($e) => isset($e['scope_discrepancies']))), 'pre_alt_liberacao_itens', 'derived'),
        'represented_period' => fact($dates ? ['start' => $start, 'end' => $end] : null, 'recorded_milestones', 'partial'),
        'chronological_days' => fact($window, 'recorded_milestones', 'partial'),
        'business_days_current_calendar' => fact($business, 'flow_planejamento_dias_uteis_entre', 'derived'),
        'max_simultaneous_deliveries' => fact($bounds ? $max : null, 'direct_closed_cycles', 'partial'),
        'confirmed_image_completion_count' => fact()] + intervalMetrics($operational);
}
