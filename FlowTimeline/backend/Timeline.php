<?php
declare(strict_types=1);

namespace FlowTimeline;

final class Timeline
{
    private array $filters = [];
    private array $alerts = [];
    private ?array $scope = null;

    public function __construct(private Repository $repo) {}

    public function read(string $endpoint, ?int $obra): array
    {
        $observedAt = gmdate(DATE_ATOM);
        $this->alerts = [];
        $this->scope = $obra === null ? [] : ['obra_id' => $obra];
        $this->filters = filters($endpoint);
        if ($obra !== null) {
            $project = $this->repo->obra($obra);
            if (!$project) throw new HttpError('Recurso indisponível neste contexto.', 404);
            if (isset($this->filters['entrega_id']) && !$this->repo->deliveries($obra, $this->filters['entrega_id'])) {
                throw new HttpError('Recurso indisponível neste contexto.', 404);
            }
            if (isset($this->filters['imagem_id']) && !$this->repo->images($obra, ['imagem_id' => $this->filters['imagem_id']], 0, 1)) {
                throw new HttpError('Recurso indisponível neste contexto.', 404);
            }
        }
        $data = match ($endpoint) {
            'obras' => $this->works(),
            'overview' => $this->overview($obra, $project),
            'entrega' => $this->delivery($obra, $this->filters['entrega_id']),
            'imagem' => $this->image($obra, $this->filters['imagem_id']),
            'imagens' => $this->images($obra),
            'participantes' => $this->participants($obra),
            'acontecimentos' => $this->events($obra, $this->filters),
        };
        $context = $this->scope + array_intersect_key($this->filters, array_flip(['entrega_id', 'imagem_id', 'colaborador_id', 'funcao_id']));
        return ['schema_version' => '1.0', 'scope' => (object)$this->scope,
            'snapshot' => ['observed_at' => $observedAt, 'consistency' => 'request_read_only_snapshot'],
            'filters_applied' => (object)$this->filters, 'navigation_context' => (object)$context,
            'related_ids' => (object)($data['related_ids'] ?? []), 'coverage' => $data['coverage'] ?? fact(),
            'quality_alerts' => $this->alerts, 'evidence' => evidenceIndex([$data, $this->alerts], $this->scope),
            'page' => $data['page'] ?? null, 'data' => $data];
    }

    private function works(): array
    {
        $items = $this->repo->obras(afterId(), limit() + 1, $this->filters['q'] ?? null, $this->filters['status'] ?? null);
        return idPage(array_map($this->project(...), $items));
    }

    private function project(array $row): array
    {
        return ['id' => (int)$row['id'], 'name' => $row['name'], 'code' => $row['code'],
            'current_status' => fact($row['status_obra'] === null ? null : (int)$row['status_obra'], 'obra'),
            'simulated' => false, 'evidence_refs' => ['obra:' . $row['id']]] +
            (isset($row['has_deliveries']) ? ['has_deliveries' => fact((bool)$row['has_deliveries'], 'entregas', 'derived')] : []);
    }

    private function overview(int $obra, array $project): array
    {
        $input = $this->repo->releases($obra);
        $graph = graph($obra, $input);
        $this->alerts = $graph['alerts'];
        $cycles = $this->repo->cycles($obra);
        $cycleGroups = groupRows($cycles ?? [], 'delivery_id');
        $rawVersions = $this->repo->versions($obra);
        $groupedVersions = groupRows($rawVersions ?? [], 'entrega_id');
        $groupedReviews = groupRows($this->repo->reviews($obra, null, null) ?? [], 'delivery_id');
        $ordinary = $this->repo->itemGroups($obra, 'entregas_itens');
        $p00 = $this->repo->itemGroups($obra, 'entregas_p00_versoes');
        $groupedOrdinary = groupRows($ordinary ?? [], 'entrega_id');
        $groupedP00 = groupRows($p00 ?? [], 'entrega_id');
        $imageCounts = $this->repo->deliveryImageCounts($obra);
        $fromReleases = groupRows($graph['releases'], 'destination_delivery_id');
        $deliveries = [];
        foreach ($this->repo->deliveries($obra) as $row) {
            $id = (int)$row['id'];
            $groups = $row['tipo_entrega'] === 'P00'
                ? ($p00 === null ? null : ($groupedP00[$id] ?? []))
                : ($ordinary === null ? null : ($groupedOrdinary[$id] ?? []));
            $historical = $input === null ? null : array_unique(array_column($fromReleases[$id] ?? [], 'image_id'));
            $node = normalizeDelivery($obra, $row, $groups, $historical,
                normalizeVersions($rawVersions === null ? null : ($groupedVersions[$id] ?? [])),
                $cycles === null ? null : ($cycleGroups[$id] ?? []), $groupedReviews[$id] ?? []);
            $node['distinct_image_count'] = fact($node['unit_count']['value'] === null ? null : ($imageCounts[$id] ?? 0),
                $node['unit'] === 'version' ? 'entregas_p00_versoes' : 'entregas_itens', 'derived');
            if ($historical) {
                $dates = array_filter(array_column(array_column($fromReleases[$id], 'released_at'), 'value'));
                $node['dates']['incoming_item_release'] = dateFact($dates ? min($dates) : null, 'pre_alt_liberacao_itens', 'partial');
            }
            array_push($this->alerts, ...$node['quality_alerts']);
            $deliveries[] = $node;
        }
        $events = $this->events($obra, [], true);
        $intervals = operationalIntervals(array_values(array_filter($cycles ?? [], static fn($r) => $r['delivery_id'] !== null)), []);
        $imageStats = $this->repo->imageStats($obra);
        $issues = $this->repo->issues($obra);
        $projectData = $this->project($project);
        $projectData['packages'] = collection($this->repo->packages($obra));
        $projectData['scope'] = ['images' => fact((int)$imageStats['total'], 'imagens_cliente_obra', 'derived'),
            'bonus' => fact($imageStats['bonus'] !== null ? (int)$imageStats['bonus'] : ($this->repo->has('imagens_cliente_obra', 'is_bonus') ? 0 : null),
                'imagens_cliente_obra', 'derived')];
        $milestones = ['recorded_file_receipt' => dateFact($project['recebimento_arquivos'], 'obra'),
            'recorded_project_end' => dateFact($project['data_final'], 'obra'), 'confirmed_project_end' => fact()];
        foreach (['recebimento_arquivos', 'data_final'] as $field) {
            if ($project[$field] !== null && dateValue($project[$field]) === null) {
                $this->alerts[] = alert('invalid_date', 'Data inválida registrada na obra.', ['field' => $field], ['obra:' . $obra]);
            }
        }
        $indicators = projectIndicators($deliveries, $input, $graph, $issues, $projectData, $milestones, $intervals);
        $indicators['images_with_registered_delivery'] = fact($this->repo->deliveredImageCount($obra), 'delivery_items_and_versions', 'partial');
        $planned = $this->repo->plannedPeople($obra);
        $original = array_unique(array_filter(array_map('intval', array_column($cycles ?? [], 'responsavel_original_id'))));
        $cyclePeople = array_unique(array_filter(array_map('intval', array_column($cycles ?? [], 'responsavel_atual_id'))));
        $indicators['participants_by_role'] = [
            'planned_responsible' => fact($planned === null ? null : count($planned), 'entrega_planejamento_item', 'partial'),
            'assigned_responsible' => fact($cycles === null ? null : count($original), 'janela_operacional_ciclo', 'partial'),
            'operational_cycle_responsible' => fact($cycles === null ? null : count($cyclePeople), 'janela_operacional_ciclo', 'partial'),
        ];
        $indicators['participant_count'] = fact($cycles === null && $planned === null ? null :
            count(array_unique(array_merge($planned ?? [], $original, $cyclePeople))), 'planning_and_cycles', 'partial');
        $indicators['replanning_count'] = fact($rawVersions === null ? null : count(array_filter($rawVersions,
            static fn($row) => $row['tipo'] === 'REPLANEJAMENTO')), 'entrega_planejamento_versao', 'derived');
        return ['obra' => $projectData, 'deliveries' => collection($deliveries),
            'connections' => collection($input === null ? null : $graph['edges']),
            'events' => $events, 'intervals' => collection($cycles === null ? null : $intervals, 'unknown', false),
            'milestones' => $milestones, 'represented_period' => $indicators['represented_period'], 'indicators' => $indicators,
            'coverage' => ['operational_details' => fact(null, null, 'confirmed', 'not_loaded')],
            'related_ids' => ['delivery_ids' => array_column($deliveries, 'id')]];
    }

    private function delivery(int $obra, int $id): array
    {
        $row = $this->repo->deliveries($obra, $id)[0];
        $source = $row['tipo_entrega'] === 'P00' ? 'entregas_p00_versoes' : 'entregas_itens';
        $items = normalizeItems($this->repo->items($obra, $id, null, $source), $source);
        $rawGroups = $this->repo->itemGroups($obra, $source, $id);
        $groups = $rawGroups === null ? null : (groupRows($rawGroups, 'entrega_id')[$id] ?? []);
        $graphRows = $this->repo->releases($obra);
        $graph = graph($obra, $graphRows === null ? null : array_values(array_filter($graphRows, static fn($r) =>
            (int)$r['origin_id'] === $id || (int)$r['destination_id'] === $id)), true);
        $incoming = array_values(array_filter($graph['edges'], static fn($edge) => $edge['destination_delivery_id'] === $id));
        $historical = array_values(array_unique(array_merge([], ...array_map(static fn($e) => $e['image_ids']['value'], $incoming))));
        $plans = $this->repo->planItems($obra, $id, null);
        $versions = normalizeVersions($this->repo->versions($obra, $id), $plans, $this->repo->planFunctions($obra, $id));
        $cycles = $this->repo->cycles($obra, $id);
        $pauses = $this->repo->pauses(array_column($cycles ?? [], 'id'));
        $issueIds = array_values(array_unique(array_filter(array_map('intval', array_column($pauses ?? [], 'flow_issue_id')))));
        $issueRows = $issueIds ? $this->repo->issues($obra) : [];
        $obstacles = $pauses === null || $issueRows === null ? null : array_values(array_filter($issueRows,
            static fn($row) => in_array((int)$row['id'], $issueIds, true)));
        $reviews = $this->repo->reviews($obra, $id, null);
        $node = normalizeDelivery($obra, $row, $groups, $graphRows === null ? null : $historical, $versions, $cycles, $reviews ?? []);
        $intervals = operationalIntervals($cycles ?? [], $pauses ?? []);
        $people = people($plans ?? [], $cycles ?? [], [], [], $this->scope);
        $this->alerts = array_merge($node['quality_alerts'], $graph['alerts']);
        $dates = array_filter(array_column(array_column($incoming, 'release_date'), 'value'));
        if ($dates) $node['dates']['incoming_item_release'] = dateFact(min($dates), 'pre_alt_liberacao_itens', 'partial');
        if ($source === 'entregas_p00_versoes') {
            $last = $items ? $items[count($items) - 1]['recorded_deadline']['value'] : null;
            $node['dates']['p00_version_deadline'] = dateFact($last, $source);
        }
        $metric = operationalMetrics($intervals);
        $metric['distinct_images'] = fact($items === null ? null : count(array_unique(array_filter(array_column($items, 'image_id')))), $source, 'derived');
        $node['distinct_image_count'] = $metric['distinct_images'];
        $metric['replanning_count'] = fact($versions === null ? null : count(array_filter($versions, static fn($v) => $v['type'] === 'REPLANEJAMENTO')), 'entrega_planejamento_versao', 'derived');
        $metric['participant_count'] = fact($plans === null && $cycles === null ? null : count(array_unique(array_column($people, 'collaborator_id'))), 'participations', 'partial');
        return ['delivery' => $node, 'current_items' => $items === null ? collection(null) : page($items),
            'historical_image_ids' => fact($graphRows === null ? null : $historical, 'pre_alt_liberacao_itens', 'derived'),
            'connections' => collection($graphRows === null ? null : $graph['edges']),
            'participants' => collection($plans === null && $cycles === null ? null : $people, 'unknown', false),
            'reviews' => collection($reviews), 'events' => $this->events($obra, ['entrega_id' => $id], true),
            'obstacles' => collection($obstacles, 'unknown', false), 'intervals' => collection($cycles === null ? null : $intervals, 'unknown', false),
            'indicators' => $metric, 'coverage' => $node['coverage'],
            'related_ids' => ['origin_delivery_ids' => array_column($incoming, 'origin_delivery_id'),
                'next_delivery_ids' => array_column(array_filter($graph['edges'], static fn($e) => $e['origin_delivery_id'] === $id), 'destination_delivery_id')]];
    }

    private function images(int $obra): array
    {
        $filters = $this->filters;
        $eligible = null;
        if (isset($filters['entrega_id'])) {
            $d = $filters['entrega_id'];
            $items = array_merge($this->repo->items($obra, $d, null, 'entregas_itens') ?? [],
                $this->repo->items($obra, $d, null, 'entregas_p00_versoes') ?? []);
            $releaseRows = array_filter($this->repo->releases($obra) ?? [], static fn($r) =>
                (int)$r['origin_id'] === $d || (int)$r['destination_id'] === $d);
            $eligible = array_values(array_unique(array_filter(array_merge(array_column($items, 'imagem_id'), array_column($releaseRows, 'image_id')))));
        }
        if (isset($filters['colaborador_id']) || isset($filters['funcao_id'])) {
            $participantFilters = array_intersect_key($filters, array_flip(['entrega_id', 'imagem_id', 'colaborador_id', 'funcao_id']));
            $byPerson = array_values(array_unique(array_filter(array_column($this->personRows($obra, $participantFilters), 'image_id'))));
            $eligible = $eligible === null ? $byPerson : array_values(array_intersect($eligible, $byPerson));
        }
        $result = idPage(array_map($this->imageIdentity(...), $this->repo->images($obra, $filters, afterId(), limit() + 1, $eligible)));
        $ids = array_column($result['items'], 'id');
        $memberships = $this->repo->imageMemberships($obra, $ids);
        foreach ($result['items'] as &$item) {
            $item['deliveries'] = collection($memberships[$item['id']] ?? []);
        }
        unset($item);
        return $result;
    }

    private function imageIdentity(array $row): array
    {
        $current = $row['current_id'] !== null;
        return ['id' => (int)$row['id'], 'name' => $row['name'], 'category' => fact($row['category'], 'imagens_cliente_obra'),
            'is_bonus' => fact($row['is_bonus'] === null ? null : (bool)$row['is_bonus'], 'imagens_cliente_obra'),
            'last_known_stage' => fact($row['last_known_stage'], 'status_imagem'),
            'current_status' => fact($current ? ['status_id' => $row['status_id'], 'substatus_id' => $row['substatus_id']] : null, 'imagens_cliente_obra'),
            'membership' => $current ? 'current' : 'historical_only',
            'evidence_refs' => $current ? ['imagens_cliente_obra:' . $row['id']] : []];
    }

    private function image(int $obra, int $id): array
    {
        $image = $this->imageIdentity($this->repo->images($obra, ['imagem_id' => $id], 0, 1)[0]);
        $scope = $this->scope + ['type' => 'image', 'image_id' => $id];
        $items = normalizeItems($this->repo->items($obra, null, $id, 'entregas_itens'), 'entregas_itens');
        $versions = normalizeItems($this->repo->items($obra, null, $id, 'entregas_p00_versoes'), 'entregas_p00_versoes');
        $releaseRows = $this->repo->releases($obra, $id);
        $graph = graph($obra, $releaseRows, true);
        $cycles = $this->repo->cycles($obra, null, $id);
        $plans = $this->repo->planItems($obra, null, $id);
        $tasks = $this->repo->tasks($obra, $id);
        $approvals = $this->repo->approvals($obra, $id);
        $reviews = $this->repo->reviews($obra, null, $id);
        $issues = $this->repo->issues($obra, $id);
        $issueCycles = $this->repo->issueCycles($obra, $id);
        $renders = $this->repo->renders($obra, $id);
        $intervals = operationalIntervals($cycles ?? [], $this->repo->pauses(array_column($cycles ?? [], 'id')) ?? [], true);
        foreach ($reviews ?? [] as $review) {
            $intervals[] = interval('external_review', $review['entered_rvw_at'], $review['left_rvw_at'], 'review_batch_items',
                $review['item_id'], $scope + ['delivery_id' => (int)$review['delivery_id']],
                $review['left_rvw_at'] === null && in_array($review['status'], ['OPEN','OVERDUE','NOTIFIED','SNOOZED'], true));
        }
        foreach ($issueCycles ?? [] as $cycle) {
            $intervals[] = interval('obstacle', $cycle['iniciado_em'], $cycle['finalizado_em'], 'flow_issue_ciclo',
                $cycle['id'], $scope + ['issue_id' => (int)$cycle['issue_id']], $cycle['finalizado_em'] === null);
        }
        foreach ($renders['attempts'] ?? [] as $attempt) {
            $intervals[] = interval('render', $attempt['iniciado_em'], $attempt['concluido_em'] ?? $attempt['encerrado_em'],
                'render_tentativas', $attempt['id'], $scope, $attempt['iniciado_em'] !== null &&
                $attempt['concluido_em'] === null && $attempt['reprovado_em'] === null && $attempt['encerrado_em'] === null);
        }
        $people = people($plans ?? [], $cycles ?? [], $tasks, $approvals ?? [], $scope);
        $records = array_merge($items ?? [], $versions ?? []);
        $image['deliveries'] = collection($this->repo->imageMemberships($obra, [$id])[$id] ?? []);
        $hasDelivery = array_filter($records, static fn($r) => $r['first_registered_delivery']['value'] !== null);
        $image['completion_state'] = dimensions($scope, $hasDelivery ? 'recorded' : null, $reviews ?? []);
        $this->alerts = array_merge($graph['alerts'], duplicateApprovals($approvals ?? []),
            [alert('closure_unproven', 'Encerramento da trajetória não comprovado.', $scope)]);
        $indicators = operationalMetrics($intervals);
        foreach (['releases' => $releaseRows, 'cycles' => $cycles, 'functions' => $tasks, 'participations' => $people,
            'impediments' => $issues, 'render_attempts' => $renders['attempts']] as $key => $rows) {
            $indicators[$key . '_count'] = fact($rows === null ? null : count($rows), $key, 'partial');
        }
        $indicators['delivery_count'] = fact(count($image['deliveries']['items']), 'image_membership', 'derived');
        return ['image' => $image, 'current_items' => collection($items), 'p00_versions' => collection($versions),
            'releases' => collection($releaseRows === null ? null : $graph['releases']), 'connections' => collection($releaseRows === null ? null : $graph['edges']),
            'functions' => collection($tasks, 'unknown', false), 'cycles' => collection($cycles), 'planning' => collection($plans),
            'approvals' => collection($approvals), 'obstacles' => collection($issues), 'obstacle_cycles' => collection($issueCycles),
            'reviews' => collection($reviews), 'intervals' => collection($intervals, 'unknown', false),
            'rendering' => normalizeRenders($renders), 'participants' => collection($people, 'unknown', false),
            'events' => $this->events($obra, ['imagem_id' => $id], false, true), 'indicators' => $indicators,
            'coverage' => ['image_history' => fact('partial', 'linked_sources', 'partial')],
            'related_ids' => ['delivery_ids' => array_column($image['deliveries']['items'], 'delivery_id')]];
    }

    private function personRows(int $obra, ?array $filters = null): array
    {
        $f = $filters ?? $this->filters;
        $d = $f['entrega_id'] ?? null;
        $i = $f['imagem_id'] ?? null;
        $approvals = $d === null ? $this->repo->approvals($obra, $i) : [];
        array_push($this->alerts, ...duplicateApprovals($approvals ?? []));
        $rows = people($this->repo->planItems($obra, $d, $i) ?? [], $this->repo->cycles($obra, $d, $i) ?? [],
            $d === null ? $this->repo->tasks($obra, $i) : [], $approvals ?? [], $this->scope);
        if (isset($f['colaborador_id']) && !in_array($f['colaborador_id'], array_column($rows, 'collaborator_id'), true)) {
            throw new HttpError('Recurso indisponível neste contexto.', 404);
        }
        return array_values(array_filter($rows, static function (array $r) use ($f): bool {
            foreach (['colaborador_id' => 'collaborator_id', 'funcao_id' => 'function_id', 'papel' => 'role'] as $key => $field) {
                if (isset($f[$key]) && $r[$field] !== $f[$key]) return false;
            }
            if (isset($f['q']) && mb_stripos(implode(' ', [$r['name'], $r['collaborator_id'], $r['role'], $r['function_id']]), $f['q']) === false) return false;
            $date = $r['effective_start']['value'] ?? $r['planned_start']['value'];
            if (!isset($f['inicio']) && !isset($f['fim'])) return true;
            if ($date === null) return false;
            $day = substr($date, 0, 10);
            return (!isset($f['inicio']) || $day >= $f['inicio']) && (!isset($f['fim']) || $day <= $f['fim']);
        }));
    }

    private function participants(int $obra): array
    {
        $rows = $this->personRows($obra);
        $group = $this->filters['agrupar'] ?? 'collaborator_id';
        return page($rows) + ['groups' => groupPeople($rows, $group), 'group_by' => $group,
            'coverage' => ['roles_without_homologated_evidence' => ['proven_executor', 'completion_responsible'],
                'historical_completeness' => fact('partial', 'linked_sources', 'partial')]];
    }

    private function events(int $obra, array $filters, bool $macro = false, bool $embedded = false): array
    {
        $limit = $macro ? 100 : ($embedded ? 50 : limit());
        $cursor = $macro || $embedded ? null : eventCursor($filters, $obra);
        $page = $this->repo->eventPage($obra, $filters, $cursor, $limit + 1, $macro);
        $rows = array_slice($page['rows'], 0, $limit);
        $items = array_map(static fn($r) => normalizeEvent($obra, $r), $rows);
        $next = count($page['rows']) > $limit ? makeEventCursor($rows[count($rows) - 1], $filters, $obra) : null;
        return collection($page['sources'] ? $items : null, 'unknown', $next === null && !$macro) + [
            'summary' => $macro, 'page' => ['limit' => $limit, 'next_cursor' => $macro ? null : $next],
            'coverage' => ['source_history' => fact('partial', 'normalized_sources', 'partial')]];
    }
}
