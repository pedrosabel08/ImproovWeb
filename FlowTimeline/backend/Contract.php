<?php
declare(strict_types=1);

namespace FlowTimeline;

use DateTimeImmutable;
use DateTimeZone;

function fact(mixed $value = null, ?string $source = null, string $confidence = 'confirmed', string $absent = 'unknown'): array
{
    return ['availability' => $value === null ? $absent : 'available', 'value' => $value,
        'confidence' => $value === null ? null : $confidence, 'source' => $source];
}

function collection(?array $items, string $absent = 'unknown', bool $complete = true): array
{
    return ['availability' => $items === null ? $absent : 'available', 'loaded' => $items !== null || $absent !== 'not_loaded',
        'complete' => $items !== null && $complete, 'items' => array_values($items ?? [])];
}

function dateValue(?string $value): ?string
{
    if ($value === null || !preg_match('/^(\d{4})-(\d{2})-(\d{2})(?:[ T]([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,6})?)?$/D', $value, $parts)
        || !checkdate((int)$parts[2], (int)$parts[3], (int)$parts[1])) {
        return null;
    }
    return str_replace('T', ' ', $value);
}

function dateFact(?string $value, string $source, string $confidence = 'confirmed'): array
{
    $date = dateValue($value);
    return fact($date, $source, $confidence) + [
        'precision' => $date === null ? null : (strlen($date) === 10 ? 'day' : 'second'), 'timezone' => null,
    ];
}

function elapsedDays(?string $start, ?string $end): ?int
{
    $a = dateValue($start);
    $b = dateValue($end);
    if ($a === null || $b === null) return null;
    $utc = new DateTimeZone('UTC');
    return (int)(new DateTimeImmutable(substr($a, 0, 10), $utc))->diff(new DateTimeImmutable(substr($b, 0, 10), $utc))->format('%r%a');
}

function timestamp(string $value): int
{
    // UTC here is only a neutral coordinate for wall-clock arithmetic.
    return (new DateTimeImmutable($value, new DateTimeZone('UTC')))->getTimestamp();
}

function interval(string $type, ?string $start, ?string $end, string $source, int|string $id, array $scope, bool $open = false): array
{
    $a = dateValue($start);
    $b = dateValue($end);
    $hasTimes = $a !== null && $b !== null && strlen($a) >= 19 && strlen($b) >= 19;
    $reversed = $a !== null && $b !== null && ($hasTimes ? $b < $a : substr($b, 0, 10) < substr($a, 0, 10));
    $state = $b === null ? ($open ? 'open' : 'unknown') : ($open || $reversed ? 'unknown' : 'closed');
    return ['id' => $source . ':' . $id, 'type' => $type, 'start' => dateFact($start, $source),
        'end' => dateFact($end, $source), 'state' => $state,
        'precision' => $a === null ? null : (strlen($a) === 10 ? 'day' : 'second'),
        'duration_seconds' => fact($state === 'closed' && $hasTimes ? timestamp($b) - timestamp($a) : null, $source, 'derived'),
        'source' => $source, 'evidence_refs' => [$source . ':' . $id],
        'limitations' => ['Tempo no estado, com relógio local da fonte e sem aferição de esforço.']] + $scope;
}

function intervalMetrics(array $intervals): array
{
    $closed = [];
    $sum = 0;
    foreach ($intervals as $row) {
        if ($row['duration_seconds']['value'] === null) continue;
        $start = timestamp($row['start']['value']);
        $end = timestamp($row['end']['value']);
        $closed[] = [$start, $end];
        $sum += $end - $start;
    }
    sort($closed);
    $union = 0;
    $last = null;
    foreach ($closed as [$start, $end]) {
        $union += max(0, $end - max($start, $last ?? $start));
        $last = max($end, $last ?? $end);
    }
    $confidence = count($closed) < count($intervals) ? 'partial' : 'derived';
    return ['accumulated_seconds' => fact($closed ? $sum : null, 'closed_intervals', $confidence),
        'union_seconds' => fact($closed ? $union : null, 'closed_intervals', $confidence),
        'coverage' => ['eligible' => count($closed), 'total' => count($intervals)],
        'productive_effort' => fact()];
}

function intervalIntersection(array $left, array $right): ?array
{
    if ($left['duration_seconds']['value'] === null || $right['duration_seconds']['value'] === null) return null;
    $start = max($left['start']['value'], $right['start']['value']);
    $end = min($left['end']['value'], $right['end']['value']);
    return $start < $end ? [$start, $end] : null;
}

function delivered(?string $status): bool
{
    return in_array($status, ['Entregue no prazo', 'Entregue com atraso', 'Entrega antecipada'], true);
}

function alert(string $code, string $description, array $related = [], array $evidence = []): array
{
    return ['code' => $code, 'description' => $description, 'related_ids' => $related, 'evidence_refs' => $evidence];
}
