<?php
declare(strict_types=1);

namespace FlowTimeline;

trait DetailRepository
{
    public function versions(int $obra, ?int $delivery = null): ?array
    {
        if (!$this->has('entrega_planejamento_versao') || !$this->has('entrega_planejamento_producao')) return null;
        return $this->db->rows('SELECT v.id, p.entrega_id, p.estado, p.baseline_versao_id, p.versao_atual_id,
            v.numero, v.tipo, v.vigente, v.data_inicio, v.prazo_r00, v.fim_previsto, v.status_plano,
            v.motivo_codigo, v.confirmado_por_colaborador_id, v.confirmado_em
            FROM entrega_planejamento_versao v JOIN entrega_planejamento_producao p ON p.id = v.planejamento_id
            JOIN entregas e ON e.id = p.entrega_id WHERE e.obra_id = ?' .
            ($delivery === null ? '' : ' AND e.id = ?') . ' ORDER BY e.id, v.numero, v.id',
            $delivery === null ? [$obra] : [$obra, $delivery]);
    }

    public function planItems(int $obra, ?int $delivery, ?int $image): ?array
    {
        if (!$this->has('entrega_planejamento_item')) return null;
        $where = '';
        $args = [$obra];
        if ($delivery !== null) { $where .= ' AND e.id = ?'; $args[] = $delivery; }
        if ($image !== null) { $where .= ' AND ei.imagem_id = ?'; $args[] = $image; }
        return $this->db->rows("SELECT pi.id, pi.versao_id, pi.entrega_item_id, pi.responsavel_planejado_id AS person,
            pi.inicio_planejado, pi.fim_planejado, ei.imagem_id AS image_id, e.id AS delivery_id,
            f.funcao_id AS function_id, c.nome_colaborador AS person_name
            FROM entrega_planejamento_item pi JOIN entrega_planejamento_versao v ON v.id = pi.versao_id
            JOIN entrega_planejamento_producao p ON p.id = v.planejamento_id
            JOIN entregas_itens ei ON ei.id = pi.entrega_item_id AND ei.entrega_id = p.entrega_id
            JOIN entregas e ON e.id = p.entrega_id
            LEFT JOIN funcao_imagem f ON f.idfuncao_imagem = pi.funcao_imagem_id AND f.imagem_id = ei.imagem_id
            LEFT JOIN colaborador c ON c.idcolaborador = pi.responsavel_planejado_id
            WHERE e.obra_id = ? $where ORDER BY pi.versao_id, pi.id", $args);
    }

    public function planFunctions(int $obra, int $delivery): ?array
    {
        if (!$this->has('entrega_planejamento_funcao')) return null;
        return $this->db->rows('SELECT f.id, f.versao_id, f.codigo_etapa, f.nome_etapa, f.volume,
            f.pessoas_alocadas, f.data_inicio, f.data_limite, f.duracao_dias_uteis
            FROM entrega_planejamento_funcao f JOIN entrega_planejamento_versao v ON v.id = f.versao_id
            JOIN entrega_planejamento_producao p ON p.id = v.planejamento_id JOIN entregas e ON e.id = p.entrega_id
            WHERE e.obra_id = ? AND e.id = ? ORDER BY v.numero, f.ordem_apresentacao, f.id', [$obra, $delivery]);
    }

    public function plannedPeople(int $obra): ?array
    {
        if (!$this->has('entrega_planejamento_item')) return null;
        return array_map('intval', array_column($this->db->rows('SELECT DISTINCT pi.responsavel_planejado_id AS id
            FROM entrega_planejamento_item pi JOIN entrega_planejamento_versao v ON v.id = pi.versao_id
            JOIN entrega_planejamento_producao p ON p.id = v.planejamento_id
            JOIN entregas_itens i ON i.id = pi.entrega_item_id AND i.entrega_id = p.entrega_id
            JOIN entregas e ON e.id = p.entrega_id WHERE e.obra_id = ?', [$obra]), 'id'));
    }

    public function cycles(int $obra, ?int $delivery = null, ?int $image = null): ?array
    {
        if (!$this->has('janela_operacional_ciclo') || !$this->has('janela_operacional_ciclo_item')) return null;
        $link = $this->optional('janela_operacional_ciclo', 'j', 'entrega_item_id');
        $args = [$obra, $obra];
        $where = '(e.id IS NOT NULL OR (raw_e.id IS NULL AND ico.obra_id = ?))';
        if ($delivery !== null) { $where .= ' AND e.id = ?'; $args[] = $delivery; }
        if ($image !== null) { $where .= ' AND f.imagem_id = ?'; $args[] = $image; }
        return $this->db->rows("SELECT j.id, j.ciclo_anterior_id, j.inicio_em, j.encerrado_em, j.situacao,
            j.responsavel_original_id, j.responsavel_atual_id, j.limite_data_original, j.limite_data_atual,
            c1.nome_colaborador AS original_name, c2.nome_colaborador AS current_name,
            e.id AS delivery_id, ei.id AS item_id, f.imagem_id AS image_id, f.funcao_id AS function_id, f.idfuncao_imagem AS task_id
            FROM janela_operacional_ciclo j JOIN janela_operacional_ciclo_item ji ON ji.ciclo_id = j.id
            JOIN funcao_imagem f ON f.idfuncao_imagem = ji.funcao_imagem_id
            JOIN imagens_cliente_obra ico ON ico.idimagens_cliente_obra = f.imagem_id
            LEFT JOIN entregas_itens ei ON ei.id = $link AND ei.imagem_id = f.imagem_id
            LEFT JOIN entregas raw_e ON raw_e.id = ei.entrega_id
            LEFT JOIN entregas e ON e.id = raw_e.id AND e.obra_id = ?
            LEFT JOIN colaborador c1 ON c1.idcolaborador = j.responsavel_original_id
            LEFT JOIN colaborador c2 ON c2.idcolaborador = j.responsavel_atual_id
            WHERE $where ORDER BY j.inicio_em, j.id, ji.funcao_imagem_id", $args);
    }

    public function pauses(array $cycleIds): ?array
    {
        if (!$this->has('janela_operacional_pausa')) return null;
        $result = [];
        foreach (array_chunk(array_values(array_unique($cycleIds)), 500) as $part) {
            $placeholders = implode(',', array_fill(0, count($part), '?'));
            array_push($result, ...$this->db->rows("SELECT id, ciclo_id, inicio_em, fim_em, origem, flow_issue_id
                FROM janela_operacional_pausa WHERE ciclo_id IN ($placeholders) ORDER BY inicio_em, id", $part));
        }
        return $result;
    }

    public function reviews(int $obra, ?int $delivery, ?int $image): ?array
    {
        if (!$this->has('review_batch') || ($image !== null && !$this->has('review_batch_items'))) return null;
        $args = [$obra];
        $where = '';
        if ($delivery !== null) { $where .= ' AND e.id = ?'; $args[] = $delivery; }
        $items = $image !== null;
        if ($items) { $where .= ' AND ri.imagem_id = ?'; $args[] = $image; }
        $join = $items ? 'JOIN review_batch_items ri ON ri.review_batch_id = b.id' : '';
        $projection = $items ? 'ri.id AS item_id, ri.imagem_id AS image_id, ri.entered_rvw_at, ri.left_rvw_at' :
            'NULL AS item_id, NULL AS image_id, NULL AS entered_rvw_at, NULL AS left_rvw_at';
        return $this->db->rows("SELECT b.id, e.id AS delivery_id, b.data_entrega_lote, b.status, b.review_round,
            b.created_at, $projection FROM review_batch b JOIN entregas e ON e.id = b.entrega_id
            $join WHERE e.obra_id = ? $where ORDER BY b.id, item_id", $args);
    }

    private function imageScope(int $obra): array
    {
        $queries = ['SELECT i.idimagens_cliente_obra AS image_id FROM imagens_cliente_obra i WHERE i.obra_id = ?',
            'SELECT i.imagem_id FROM entregas_itens i JOIN entregas e ON e.id = i.entrega_id WHERE e.obra_id = ?'];
        $args = [$obra, $obra];
        if ($this->has('entregas_p00_versoes')) {
            $queries[] = 'SELECT i.imagem_id FROM entregas_p00_versoes i JOIN entregas e ON e.id = i.entrega_id WHERE e.obra_id = ? AND i.imagem_id IS NOT NULL';
            $args[] = $obra;
        }
        if ($this->has('pre_alt_liberacao_itens') && $this->has('pre_alt_lotes') && $this->has('pre_alt_itens')) {
            $queries[] = 'SELECT p.imagem_id FROM pre_alt_lotes l JOIN pre_alt_itens p ON p.pre_alt_lote_id = l.id
                JOIN pre_alt_liberacao_itens r ON r.pre_alt_item_id = p.id
                LEFT JOIN entregas o ON o.id = p.entrega_id LEFT JOIN entregas d ON d.id = r.entrega_destino_id
                WHERE l.obra_id = ? AND (o.id IS NULL OR o.obra_id = l.obra_id)
                AND (d.id IS NULL OR d.obra_id = l.obra_id)';
            $args[] = $obra;
        }
        return [implode(' UNION ', $queries), $args];
    }

    public function images(int $obra, array $filters, int $after, int $limit, ?array $eligible = null): array
    {
        [$scope, $args] = $this->imageScope($obra);
        $bonus = $this->optional('imagens_cliente_obra', 'i', 'is_bonus');
        $where = ['x.image_id > ?'];
        $args[] = $obra;
        $args[] = $after;
        if (isset($filters['imagem_id'])) { $where[] = 'x.image_id = ?'; $args[] = $filters['imagem_id']; }
        if (isset($filters['q'])) {
            $where[] = '(LOCATE(?, i.imagem_nome) > 0 OR CAST(x.image_id AS CHAR) = ?)';
            array_push($args, $filters['q'], $filters['q']);
        }
        foreach (['categoria' => 'i.tipo_imagem', 'etapa' => 's.nome_status', 'bonus' => $bonus] as $key => $field) {
            if (isset($filters[$key])) { $where[] = "$field = ?"; $args[] = $filters[$key]; }
        }
        if ($eligible !== null) {
            if ($eligible === []) return [];
            $where[] = 'x.image_id IN (' . implode(',', array_fill(0, count($eligible), '?')) . ')';
            array_push($args, ...$eligible);
        }
        $args[] = $limit;
        return $this->db->rows("SELECT x.image_id AS id, i.idimagens_cliente_obra AS current_id,
            i.imagem_nome AS name, i.tipo_imagem AS category, s.nome_status AS last_known_stage,
            i.status_id, i.substatus_id, $bonus AS is_bonus FROM ($scope) x
            LEFT JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = x.image_id AND i.obra_id = ?
            LEFT JOIN status_imagem s ON s.idstatus = i.status_id WHERE " . implode(' AND ', $where) .
            ' ORDER BY x.image_id LIMIT ?', $args);
    }

    public function tasks(int $obra, ?int $image): array
    {
        return $this->db->rows('SELECT f.idfuncao_imagem AS id, f.imagem_id AS image_id, f.funcao_id AS function_id,
            f.colaborador_id AS person, f.status, f.prazo, c.nome_colaborador AS person_name, fn.nome_funcao
            FROM funcao_imagem f JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = f.imagem_id
            LEFT JOIN colaborador c ON c.idcolaborador = f.colaborador_id
            LEFT JOIN funcao fn ON fn.idfuncao = f.funcao_id WHERE i.obra_id = ?' .
            ($image === null ? '' : ' AND i.idimagens_cliente_obra = ?') . ' ORDER BY f.idfuncao_imagem',
            $image === null ? [$obra] : [$obra, $image]);
    }

    public function imageMemberships(int $obra, array $images): array
    {
        if (!$images) return [];
        $marks = implode(',', array_fill(0, count($images), '?'));
        $members = [];
        foreach (['entregas_itens', 'entregas_p00_versoes'] as $source) {
            if (!$this->has($source)) continue;
            foreach ($this->db->rows("SELECT i.id, i.imagem_id, e.id AS delivery_id, i.data_entregue
                FROM $source i JOIN entregas e ON e.id = i.entrega_id
                WHERE e.obra_id = ? AND i.imagem_id IN ($marks) ORDER BY i.id", [$obra, ...$images]) as $row) {
                $key = (int)$row['imagem_id'];
                $delivery = (int)$row['delivery_id'];
                $member = $members[$key][$delivery] ?? ['delivery_id' => $delivery, 'scope' => 'current', 'evidence_refs' => []];
                $date = dateValue($row['data_entregue']);
                $previous = $member['first_registered_delivery']['value'] ?? null;
                if ($previous === null || ($date !== null && $date < $previous)) {
                    $member['first_registered_delivery'] = dateFact($date, $source, 'derived');
                }
                $member['evidence_refs'][] = "$source:{$row['id']}";
                $members[$key][$delivery] = $member;
            }
        }
        if ($this->has('pre_alt_lotes') && $this->has('pre_alt_itens') && $this->has('pre_alt_liberacao_itens')) {
            foreach ($this->db->rows("SELECT r.id, p.imagem_id, p.entrega_id, r.entrega_destino_id, r.created_at
                FROM pre_alt_lotes l JOIN pre_alt_itens p ON p.pre_alt_lote_id = l.id
                JOIN pre_alt_liberacao_itens r ON r.pre_alt_item_id = p.id
                LEFT JOIN entregas o ON o.id = p.entrega_id LEFT JOIN entregas d ON d.id = r.entrega_destino_id
                WHERE l.obra_id = ? AND p.imagem_id IN ($marks) AND (o.id IS NULL OR o.obra_id = l.obra_id)
                AND (d.id IS NULL OR d.obra_id = l.obra_id) ORDER BY r.created_at, r.id", [$obra, ...$images]) as $row) {
                $key = (int)$row['imagem_id'];
                foreach (['entrega_id', 'entrega_destino_id'] as $side) {
                    $delivery = (int)$row[$side];
                    if (!$delivery) continue;
                    $member = $members[$key][$delivery] ?? ['delivery_id' => $delivery, 'scope' => 'historical', 'evidence_refs' => []];
                    $member['evidence_refs'][] = 'pre_alt_liberacao_itens:' . $row['id'];
                    if ($side === 'entrega_destino_id' && !isset($member['entry'])) {
                        $member['entry'] = dateFact($row['created_at'], 'pre_alt_liberacao_itens', 'partial');
                    }
                    $members[$key][$delivery] = $member;
                }
            }
        }
        return $members;
    }

    public function renders(int $obra, int $image): array
    {
        $result = ['renders' => null, 'attempts' => null, 'postproduction' => null];
        if ($this->has('render_alta')) {
            $approved = $this->optional('render_alta', 'r', 'tentativa_aprovada_id');
            $delivery = $this->optional('render_alta', 'r', 'entrega_id');
            $result['renders'] = $this->db->rows("SELECT r.idrender_alta AS id, r.status, r.status_id, r.data, r.submitted,
                r.has_error, $approved AS approved_attempt_id, e.id AS delivery_id
                FROM render_alta r JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = r.imagem_id
                LEFT JOIN entregas e ON e.id = $delivery AND e.obra_id = i.obra_id
                WHERE i.obra_id = ? AND i.idimagens_cliente_obra = ? ORDER BY r.idrender_alta", [$obra, $image]);
        }
        if ($this->has('render_tentativas')) {
            $snapshot = $this->has('render_job_snapshots');
            $join = $snapshot ? 'LEFT JOIN render_job_snapshots s ON s.tentativa_id = t.id AND s.imagem_id = t.imagem_id AND s.deadline_job_id = t.deadline_job_id' : '';
            $projection = $snapshot ? 's.id AS snapshot_id, s.capturado_em, s.normalizado_json' :
                'NULL AS snapshot_id, NULL AS capturado_em, NULL AS normalizado_json';
            $result['attempts'] = $this->db->rows("SELECT t.id, t.render_id, t.numero_tentativa, t.status, t.deadline_job_id,
                t.criado_em, t.iniciado_em, t.concluido_em, t.reprovado_em, t.encerrado_em, $projection
                FROM render_tentativas t JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = t.imagem_id
                JOIN render_alta r ON r.idrender_alta = t.render_id AND r.imagem_id = i.idimagens_cliente_obra
                $join WHERE i.obra_id = ? AND i.idimagens_cliente_obra = ? ORDER BY t.render_id, t.numero_tentativa, t.id", [$obra, $image]);
        }
        if ($this->has('pos_producao')) {
            $result['postproduction'] = $this->db->rows('SELECT idpos_producao AS id, render_id, status_pos,
                status_id, data_pos, colaborador_id, responsavel_id FROM pos_producao
                WHERE obra_id = ? AND imagem_id = ? ORDER BY idpos_producao', [$obra, $image]);
        }
        $result['preparations'] = !$this->has('render_ef_preparacoes') ? null : $this->db->rows('SELECT p.id, p.entrega_id,
            p.entrega_item_id, p.solicitacao_id, p.estado, p.criado_em, p.atualizado_em
            FROM render_ef_preparacoes p JOIN entregas e ON e.id = p.entrega_id
            WHERE e.obra_id = ? AND p.imagem_id = ? ORDER BY p.id', [$obra, $image]);
        return $result;
    }
}
