<?php
declare(strict_types=1);

require_once __DIR__ . '/../backend/bootstrap.php';
require_once __DIR__ . '/../../config/database.php';

use FlowTimeline\ReadDatabase;
use FlowTimeline\Repository;
use FlowTimeline\Timeline;
use FlowTimeline\HttpError;
use function FlowTimeline\interval;
use function FlowTimeline\intervalMetrics;

function check(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
}

function request(string $endpoint, array $query, ?int $expected = null): array
{
    $_GET = array_map('strval', $query);
    $db = ReadDatabase::connect();
    $start = hrtime(true);
    try {
        $result = $db->snapshot(fn() => (new Timeline(new Repository($db)))->read($endpoint, $query['obra_id'] ?? null));
        check($expected === null, 'Expected HTTP error ' . $expected);
    } catch (HttpError $error) {
        if ($error->getCode() !== $expected) throw $error;
        return [];
    }
    $metrics = $db->metrics();
    printf("%s %s queries=%d sql_ms=%.2f total_ms=%.2f json_bytes=%d\n", $endpoint, json_encode($query),
        $metrics['queries'], $metrics['sql_ms'], (hrtime(true) - $start) / 1e6, strlen(json_encode($result)));
    return $result;
}

check(FlowTimeline\dateValue('0000-00-00') === null, 'Invalid zero date');
check(FlowTimeline\dateValue('2026-02-29') === null, 'Invalid leap day');
check(FlowTimeline\dateFact('2026-10-28', 'fixture')['precision'] === 'day', 'Day preserved');
$reversed = interval('execution', '2026-10-28 11:00:00', '2026-10-28 10:00:00', 'fixture', 4, []);
check($reversed['state'] === 'unknown' && $reversed['duration_seconds']['value'] === null
    && $reversed['end']['value'] === '2026-10-28 10:00:00', 'Invalid interval preserves the date without implying closure');
$dayEnd = interval('execution', '2026-10-28 11:00:00', '2026-10-28', 'fixture', 5, []);
check($dayEnd['state'] === 'closed' && $dayEnd['duration_seconds']['value'] === null, 'Day precision does not imply a time of day');
$metrics = intervalMetrics([
    interval('execution', '2026-10-28 10:00:00', '2026-10-28 11:00:00', 'fixture', 1, []),
    interval('execution', '2026-10-28 10:30:00', '2026-10-28 12:00:00', 'fixture', 2, []),
    interval('execution', '2026-10-28 10:30:00', null, 'fixture', 3, [], true),
]);
check($metrics['union_seconds']['value'] === 7200 && $metrics['accumulated_seconds']['value'] === 9000, 'No double accounting');
check($metrics['productive_effort']['value'] === null && $metrics['union_seconds']['confidence'] === 'partial', 'Coverage preserved');
check(FlowTimeline\collection([], 'not_loaded')['loaded'] && !FlowTimeline\collection(null, 'not_loaded')['loaded'], 'Loaded empty collection differs from unqueried');

if (improov_env('FLOW_TIMELINE_DB_DATABASE', '') !== 'flowtimeline_fixture') {
    echo "Unit checks passed. SQL fixture checks require the dedicated fixture database.\n";
    exit;
}
$works = request('obras', ['limit' => 1]);
check($works['data']['items'][0]['id'] === 85, 'Stable works ordering');
check(request('obras', ['cursor' => $works['page']['next_cursor'], 'limit' => 1])['data']['items'][0]['id'] === 116, 'Works cursor');
$overview = request('overview', ['obra_id' => 116]);
$edges = $overview['data']['connections']['items'];
$first = array_values(array_filter($edges, fn($e) => $e['origin_delivery_id'] === 293 && $e['destination_delivery_id'] === 353))[0];
check($first['distinct_image_count']['value'] === 1 && $first['release_record_count']['value'] === 2, 'Distinct images and release occurrences');
check($first['scope_discrepancies']['image_ids'] === [3151], 'Scope divergence');
check(count(array_filter($edges, fn($e) => $e['destination_delivery_id'] === 405)) === 2, 'Convergence');
check(count(array_filter($edges, fn($e) => $e['origin_delivery_id'] === 293)) === 2, 'Bifurcation');
check(count(array_filter($edges, fn($e) => $e['origin_delivery_id'] === $e['destination_delivery_id'])) === 1, 'Self-reference');
check(count(array_filter($edges, fn($e) => $e['destination_availability'] === 'missing')) === 1, 'Missing destination');
check(!in_array(121, array_column($edges, 'destination_delivery_id'), true), 'Cross-project release excluded');
check(count(array_filter($overview['quality_alerts'], fn($a) => $a['code'] === 'incomplete_release')) === 1, 'Unknown destination alert');
check(isset($overview['evidence']->{$first['evidence_refs'][0]}), 'Evidence resolves');

$delivery = request('entrega', ['obra_id' => 116, 'entrega_id' => 353, 'limit' => 1]);
$body = $delivery['data'];
check($body['delivery']['current_progress']['value']['delivered'] === 1, 'Reopened item excluded from current progress');
check($body['delivery']['dates']['confirmed_integral_completion']['value'] === null, 'Recorded finish is not integral finish');
$changes = $body['delivery']['planning']['items'][1]['changes'];
check($changes['forecast_delta_days'] === 7 && count($changes['changed_items']) === 1, 'Version and assignment comparison');
check($body['current_items']['page']['next_cursor'] !== null, 'Items cursor');
check(count($body['intervals']['items']) === 2, 'Cycle and hold interval');
check($body['indicators']['observed_cycle_hold_overlap_seconds']['value'] === 86400, 'Intersection of cycle and hold');

$p00 = request('entrega', ['obra_id' => 85, 'entrega_id' => 900])['data']['delivery'];
check($p00['current_item_count']['availability'] === 'not_applicable' && $p00['unit_count']['value'] === 1, 'P00 uses versions');
$b = request('overview', ['obra_id' => 85]);
check(in_array('invalid_date', array_column($b['quality_alerts'], 'code'), true), 'Invalid date alert');
check(in_array('aggregate_status_discrepancy', array_column($b['quality_alerts'], 'code'), true), 'Stored aggregate preserved');

$historic = request('imagem', ['obra_id' => 116, 'imagem_id' => 3151])['data'];
check($historic['image']['membership'] === 'historical_only' && count($historic['image']['deliveries']['items']) === 2, 'Historical image access');
$img = request('imagem', ['obra_id' => 133, 'imagem_id' => 3292])['data'];
check($img['rendering']['attempts']['items'][0]['resolution']['value'] === ['width' => 4000, 'height' => 5000], 'Resolution bound to attempt');
check($img['image']['completion_state']['customer_response']['value'] === 'awaiting_response', 'Open feedback');
check($img['image']['completion_state']['trajectory_closure']['value'] === 'unproven', 'Render does not prove closure');
check(count(request('imagens', ['obra_id' => 116, 'entrega_id' => 353])['data']['items']) === 3, 'Scoped list and historical members');

$people = request('participantes', ['obra_id' => 116]);
check(in_array('planned_responsible', array_column($people['data']['items'], 'role'), true), 'Historical plan');
check(in_array('possible_duplicate', array_column($people['quality_alerts'], 'code'), true), 'Potential duplicate preserved');
$events = request('acontecimentos', ['obra_id' => 116, 'categoria' => 'approval', 'limit' => 1]);
$next = request('acontecimentos', ['obra_id' => 116, 'categoria' => 'approval', 'limit' => 1, 'cursor' => $events['page']['next_cursor']]);
check($events['data']['items'][0]['id'] !== $next['data']['items'][0]['id'], 'Stable tie pagination');
$m = request('acontecimentos', ['obra_id' => 116, 'categoria' => 'manual']);
check($m['data']['items'][0]['time'] === null, 'Day precision avoids invented time');
request('acontecimentos', ['obra_id' => 85, 'categoria' => 'approval', 'cursor' => $events['page']['next_cursor']], 400);
request('entrega', ['obra_id' => 116, 'entrega_id' => 397], 404);
request('imagem', ['obra_id' => 116, 'imagem_id' => 3292], 404);
request('participantes', ['obra_id' => 116, 'colaborador_id' => 999], 404);
check(request('overview', ['obra_id' => 200])['data']['deliveries']['items'] === [], 'Empty work');
$large = request('overview', ['obra_id' => 250])['data'];
check(count($large['deliveries']['items']) === 60 && count($large['events']['items']) === 100 && $large['events']['summary'], 'Bounded macro events and complete graph');
check(count(request('imagens', ['obra_id' => 250])['data']['items']) === 50, 'Large images page');
check(count(request('acontecimentos', ['obra_id' => 250])['data']['items']) === 50, 'Large events page');
$db = ReadDatabase::connect();
try {
    $db->snapshot(static function () use ($db): void {
        $conn = $db->connection();
        $grantRows = $conn->query('SHOW GRANTS')->fetch_all(MYSQLI_NUM);
        $grants = implode("\n", array_column($grantRows, 0));
        check(str_contains($grants, 'GRANT SELECT ON') && !preg_match('/GRANT (?:ALL|INSERT|UPDATE|DELETE|ALTER|CREATE|DROP)/i', $grants), 'Only fixture read privileges');
        $plan = $conn->query('EXPLAIN SELECT e.id, COUNT(i.id) FROM entregas e JOIN entregas_itens i
            ON i.entrega_id = e.id WHERE e.obra_id = 250 GROUP BY e.id')->fetch_all(MYSQLI_ASSOC);
        foreach ($plan as $step) printf("EXPLAIN fixture %s access=%s key=%s rows=%s\n", $step['table'], $step['type'], $step['key'] ?? '-', $step['rows']);
        try {
            $db->rows('UPDATE obra SET status_obra=0', []);
            throw new RuntimeException('Write bypassed guard');
        } catch (LogicException) {
            throw new RuntimeException('intentional rollback');
        }
    });
} catch (RuntimeException $error) {
    check($error->getMessage() === 'intentional rollback', 'Exception escapes transaction');
}
try {
    $db->connection();
    throw new RuntimeException('Connection survived snapshot');
} catch (LogicException) {
    echo "SQL fixture checks passed, including transaction cleanup.\n";
}
