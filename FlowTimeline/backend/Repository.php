<?php
declare(strict_types=1);

namespace FlowTimeline;

final class Repository
{
    use HistoryRepository;
    use DetailRepository;

    private ?array $schema = null;

    public function __construct(private ReadDatabase $db) {}

    public function has(string $table, ?string $column = null): bool
    {
        if ($this->schema === null) {
            $this->schema = [];
            foreach ($this->db->rows('SELECT TABLE_NAME AS tab, COLUMN_NAME AS col FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE()', []) as $row) {
                $this->schema[$row['tab']][$row['col']] = true;
            }
        }
        return $column === null ? isset($this->schema[$table]) : isset($this->schema[$table][$column]);
    }

    public function optional(string $table, string $alias, string $column): string
    {
        // Identifiers come from repository constants, never the request.
        return $this->has($table, $column) ? "$alias.$column" : 'NULL';
    }

    public function obras(int $after, int $limit, ?string $search, ?int $status): array
    {
        $where = ['o.idobra > ?'];
        $args = [$after];
        if ($search !== null) {
            $where[] = '(LOCATE(?, o.nome_obra) > 0 OR LOCATE(?, o.nomenclatura) > 0 OR CAST(o.idobra AS CHAR) = ?)';
            array_push($args, $search, $search, $search);
        }
        if ($status !== null) {
            $where[] = 'o.status_obra = ?';
            $args[] = $status;
        }
        $args[] = $limit;
        return $this->db->rows('SELECT o.idobra AS id, o.nome_obra AS name, o.nomenclatura AS code, o.status_obra,
            EXISTS (SELECT 1 FROM entregas e WHERE e.obra_id = o.idobra) AS has_deliveries
            FROM obra o WHERE ' . implode(' AND ', $where) . ' ORDER BY o.idobra LIMIT ?', $args);
    }

    public function obra(int $obra): ?array
    {
        return $this->db->rows('SELECT idobra AS id, nome_obra AS name, nomenclatura AS code, status_obra,
            recebimento_arquivos, data_final FROM obra WHERE idobra = ?', [$obra])[0] ?? null;
    }

    public function packages(int $obra): ?array
    {
        if (!$this->has('obra_pacote')) return null;
        return $this->db->rows('SELECT idobra_pacote AS id, tipo, quantidade, segundos, prazo_contratual,
            prazo_dias_corridos, data_inicio_sla, status FROM obra_pacote WHERE obra_id = ? ORDER BY idobra_pacote', [$obra]);
    }

    public function deliveries(int $obra, ?int $delivery = null): array
    {
        return $this->db->rows('SELECT e.id, e.status, e.status_id, e.tipo_entrega, e.data_recebimento, e.created_at,
            e.data_prevista, e.data_conclusao, e.em_hold, e.arquivada, s.nome_status AS stage
            FROM entregas e LEFT JOIN status_imagem s ON s.idstatus = e.status_id
            WHERE e.obra_id = ?' . ($delivery === null ? '' : ' AND e.id = ?') . ' ORDER BY e.id',
            $delivery === null ? [$obra] : [$obra, $delivery]);
    }

    public function itemGroups(int $obra, string $table, ?int $delivery = null): ?array
    {
        if (!$this->has($table)) return null;
        if (!in_array($table, ['entregas_itens', 'entregas_p00_versoes'], true)) throw new \LogicException();
        $label = $table === 'entregas_itens' ? 'ordinary' : 'p00';
        $where = $delivery === null ? '' : ' AND e.id = ?';
        return $this->db->rows("SELECT i.entrega_id, i.status, COUNT(*) AS total,
            MIN(CASE WHEN YEAR(i.data_entregue) > 0 THEN i.data_entregue END) AS first_delivery,
            COUNT(DISTINCT CASE WHEN YEAR(i.data_entregue) > 0 THEN i.imagem_id END) AS images_with_date,
            '$label' AS modality FROM $table i JOIN entregas e ON e.id = i.entrega_id
            WHERE e.obra_id = ? $where GROUP BY i.entrega_id, i.status ORDER BY i.entrega_id, i.status",
            $delivery === null ? [$obra] : [$obra, $delivery]);
    }

    public function deliveredImageCount(int $obra): int
    {
        $sql = 'SELECT i.imagem_id FROM entregas_itens i JOIN entregas e ON e.id = i.entrega_id
            WHERE e.obra_id = ? AND e.tipo_entrega = \'PADRAO\' AND YEAR(i.data_entregue) > 0';
        $args = [$obra];
        if ($this->has('entregas_p00_versoes')) {
            $sql .= ' UNION SELECT i.imagem_id FROM entregas_p00_versoes i JOIN entregas e ON e.id = i.entrega_id
                WHERE e.obra_id = ? AND e.tipo_entrega = \'P00\' AND YEAR(i.data_entregue) > 0';
            $args[] = $obra;
        }
        return (int)$this->db->rows("SELECT COUNT(DISTINCT x.imagem_id) AS total FROM ($sql) x", $args)[0]['total'];
    }

    public function deliveryImageCounts(int $obra): array
    {
        $sql = "SELECT i.entrega_id, COUNT(DISTINCT i.imagem_id) AS total FROM entregas_itens i
            JOIN entregas e ON e.id = i.entrega_id WHERE e.obra_id = ? AND e.tipo_entrega = 'PADRAO' GROUP BY i.entrega_id";
        $args = [$obra];
        if ($this->has('entregas_p00_versoes')) {
            $sql .= " UNION ALL SELECT i.entrega_id, COUNT(DISTINCT i.imagem_id) AS total FROM entregas_p00_versoes i
                JOIN entregas e ON e.id = i.entrega_id WHERE e.obra_id = ? AND e.tipo_entrega = 'P00' GROUP BY i.entrega_id";
            $args[] = $obra;
        }
        return array_map('intval', array_column($this->db->rows($sql, $args), 'total', 'entrega_id'));
    }

    public function items(int $obra, ?int $delivery, ?int $image, string $table): ?array
    {
        if (!$this->has($table)) return null;
        if (!in_array($table, ['entregas_itens', 'entregas_p00_versoes'], true)) throw new \LogicException();
        $extra = $table === 'entregas_p00_versoes' ? ', i.versao_num, i.versao_label' : '';
        $args = [$obra];
        $where = '';
        if ($delivery !== null) { $where .= ' AND e.id = ?'; $args[] = $delivery; }
        if ($image !== null) { $where .= ' AND i.imagem_id = ?'; $args[] = $image; }
        return $this->db->rows("SELECT i.id, i.entrega_id, i.imagem_id, i.status, i.data_prevista,
            i.data_entregue, e.tipo_entrega, s.nome_status AS stage $extra
            FROM $table i JOIN entregas e ON e.id = i.entrega_id
            LEFT JOIN status_imagem s ON s.idstatus = e.status_id
            WHERE e.obra_id = ? $where ORDER BY e.id, i.id", $args);
    }

    public function releases(int $obra, ?int $image = null): ?array
    {
        if (!$this->has('pre_alt_liberacao_itens') || !$this->has('pre_alt_lotes') || !$this->has('pre_alt_itens')) return null;
        return $this->db->rows('SELECT r.id, r.liberacao_id, r.pre_alt_item_id, p.entrega_id AS origin_id,
            r.entrega_destino_id AS destination_id, d.id AS present_destination, o.id AS present_origin,
            p.imagem_id AS image_id, p.resultado AS result, r.created_at AS released_at, r.prazo,
            EXISTS (SELECT 1 FROM entregas_itens ei WHERE ei.entrega_id = d.id AND ei.imagem_id = p.imagem_id) AS in_destination,
            d.tipo_entrega AS destination_type
            FROM pre_alt_lotes l JOIN pre_alt_itens p ON p.pre_alt_lote_id = l.id
            JOIN pre_alt_liberacao_itens r ON r.pre_alt_item_id = p.id
            LEFT JOIN entregas o ON o.id = p.entrega_id
            LEFT JOIN entregas d ON d.id = r.entrega_destino_id
            WHERE l.obra_id = ? AND (o.id IS NULL OR o.obra_id = l.obra_id)
              AND (d.id IS NULL OR d.obra_id = l.obra_id)' .
            ($image === null ? '' : ' AND p.imagem_id = ?') . ' ORDER BY r.created_at, r.id',
            $image === null ? [$obra] : [$obra, $image]);
    }

    public function imageStats(int $obra): array
    {
        $bonus = $this->optional('imagens_cliente_obra', 'i', 'is_bonus');
        return $this->db->rows("SELECT COUNT(*) AS total, SUM($bonus = 1) AS bonus FROM imagens_cliente_obra i WHERE i.obra_id = ?", [$obra])[0];
    }
}
