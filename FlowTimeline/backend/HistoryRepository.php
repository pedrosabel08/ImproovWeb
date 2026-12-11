<?php
declare(strict_types=1);

namespace FlowTimeline;

trait HistoryRepository
{
    public function issues(int $obra, ?int $image = null): ?array
    {
        if (!$this->has('flow_issue')) return null;
        $confirmed = $this->optional('flow_issue', 'i', 'confirmada_em');
        $confirmer = $this->optional('flow_issue', 'i', 'confirmada_por_colaborador_id');
        return $this->db->rows("SELECT i.id, i.status, i.tipo_id, i.bloqueante, i.criado_em, i.resolvido_em,
            $confirmed AS confirmada_em, $confirmer AS confirmed_by, i.responsavel_colaborador_id,
            i.resolvido_por_colaborador_id, i.criado_por_colaborador_id, f.imagem_id AS image_id, f.funcao_id AS function_id
            FROM flow_issue i JOIN funcao_imagem f ON f.idfuncao_imagem = i.funcao_imagem_id
            JOIN imagens_cliente_obra im ON im.idimagens_cliente_obra = f.imagem_id
            WHERE im.obra_id = ?" . ($image === null ? '' : ' AND im.idimagens_cliente_obra = ?') . ' ORDER BY i.id',
            $image === null ? [$obra] : [$obra, $image]);
    }

    public function issueCycles(int $obra, int $image): ?array
    {
        if (!$this->has('flow_issue_ciclo')) return null;
        return $this->db->rows('SELECT c.id, c.issue_id, c.iniciado_em, c.finalizado_em, c.status_inicial, c.status_final
            FROM flow_issue_ciclo c JOIN flow_issue i ON i.id = c.issue_id
            JOIN funcao_imagem f ON f.idfuncao_imagem = i.funcao_imagem_id
            JOIN imagens_cliente_obra im ON im.idimagens_cliente_obra = f.imagem_id
            WHERE im.obra_id = ? AND im.idimagens_cliente_obra = ? ORDER BY c.issue_id, c.iniciado_em, c.id', [$obra, $image]);
    }

    public function approvals(int $obra, ?int $image): ?array
    {
        if (!$this->has('historico_aprovacoes')) return null;
        return $this->db->rows('SELECT h.id, h.funcao_imagem_id AS task_id, f.imagem_id AS image_id,
            f.funcao_id AS function_id, h.status_anterior, h.status_novo, h.data_aprovacao,
            h.colaborador_id AS actor, h.responsavel AS recorded_responsible, c.nome_colaborador AS person_name
            FROM historico_aprovacoes h JOIN funcao_imagem f ON f.idfuncao_imagem = h.funcao_imagem_id
            JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = f.imagem_id
            LEFT JOIN colaborador c ON c.idcolaborador = h.colaborador_id
            WHERE i.obra_id = ?' . ($image === null ? '' : ' AND f.imagem_id = ?') . ' ORDER BY h.data_aprovacao, h.id',
            $image === null ? [$obra] : [$obra, $image]);
    }

    public function eventPage(int $obra, array $filters, ?array $cursor, int $limit, bool $macro): array
    {
        $selects = [];
        $args = [];
        $add = function (string $table, string $cat, string $type, string $title, string $at, string $end,
            string $actor, string $delivery, string $image, string $fn, string $nature, string $id, string $from,
            string $duplicate = '0') use (&$selects, &$args, $obra): void {
            $selects[] = "SELECT '$table' AS source, $id AS record_id, $cat AS category, $type AS event_type,
                $title AS title, CAST($at AS CHAR) AS at_text, CAST($end AS CHAR) AS end_text, $actor AS actor,
                $delivery AS delivery_id, $image AS image_id, $fn AS function_id, '$nature' AS temporal_nature,
                $duplicate AS possible_duplicate
                FROM $from";
            $args[] = $obra;
        };
        if ($this->has('acompanhamento_email')) {
            $time = $this->optional('acompanhamento_email', 'a', 'data_horario_conhecido');
            $d = $this->optional('acompanhamento_email', 'a', 'entrega_id');
            $f = $this->optional('acompanhamento_email', 'a', 'arquivo_id');
            $skip = $this->has('arquivos') ? "AND NOT EXISTS (SELECT 1 FROM arquivos ar WHERE ar.idarquivo = $f AND ar.obra_id = a.obra_id)" : '';
            $add('acompanhamento_email', "CASE WHEN LOWER(a.tipo) IN ('entrega','entregas') THEN 'delivery'
                WHEN LOWER(a.tipo) IN ('arquivo','arquivos','file','upload','anexo') THEN 'files' ELSE 'manual' END",
                'a.tipo', "'Registro de acompanhamento'", "CASE WHEN $time = 1 THEN CAST(a.data AS CHAR) ELSE CAST(DATE(a.data) AS CHAR) END",
                'NULL', 'NULL', 'e.id', 'NULL', 'NULL', 'unknown', 'a.idacompanhamento_email',
                "acompanhamento_email a LEFT JOIN entregas e ON e.id = $d AND e.obra_id = a.obra_id WHERE a.obra_id = ? $skip");
        }
        if ($this->has('arquivos')) {
            $image = $this->optional('arquivos', 'a', 'imagem_id');
            $add('arquivos', "'files'", "'file_received'", "'Arquivo recebido'", 'a.recebido_em', 'NULL', 'a.colaborador_id',
                'NULL', 'i.idimagens_cliente_obra', 'NULL', 'occurred', 'a.idarquivo',
                "arquivos a LEFT JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = $image AND i.obra_id = a.obra_id WHERE a.obra_id = ?");
        }
        if ($this->has('eventos_obra')) {
            $archived = $this->optional('eventos_obra', 'e', 'arquivado_em');
            $add('eventos_obra', "'manual'", 'e.tipo_evento', "'Evento cadastrado na obra'",
                "CASE WHEN e.hora_evento IS NULL THEN CAST(e.data_evento AS CHAR) ELSE CONCAT(e.data_evento, ' ', e.hora_evento) END",
                'NULL', 'NULL', 'NULL', 'NULL', 'NULL', 'unknown', 'e.id',
                "eventos_obra e WHERE e.obra_id = ? AND $archived IS NULL");
        }
        if ($this->has('feed_atualizacoes')) {
            $add('feed_atualizacoes', "'delivery'", 'f.tipo_evento',
                "CASE f.tipo_evento WHEN 'entrega_criada' THEN 'Entrega criada' WHEN 'entrega_parcial' THEN 'Entrega parcial registrada' ELSE 'Entrega registrada no feed' END",
                'f.data_evento', 'NULL', 'f.colaborador_id', 'e.id', 'NULL', 'NULL', 'occurred', 'f.id',
                "feed_atualizacoes f JOIN entregas e ON e.id = f.entrega_id WHERE e.obra_id = ?
                 AND f.tipo_evento IN ('entrega_criada','entrega_parcial','entrega_concluida')");
        }
        if ($this->has('pre_alt_liberacao_itens') && $this->has('pre_alt_lotes') && $this->has('pre_alt_itens')) {
            $add('pre_alt_liberacao_itens', "'release'", "'item_released'", "'Liberação de item da triagem'",
                'r.created_at', 'NULL', 'NULL', 'o.id', 'p.imagem_id', 'NULL', 'occurred', 'r.id',
                'pre_alt_lotes l JOIN pre_alt_itens p ON p.pre_alt_lote_id = l.id
                 JOIN pre_alt_liberacao_itens r ON r.pre_alt_item_id = p.id
                 LEFT JOIN entregas o ON o.id = p.entrega_id LEFT JOIN entregas d ON d.id = r.entrega_destino_id
                 WHERE l.obra_id = ? AND (o.id IS NULL OR o.obra_id = l.obra_id) AND (d.id IS NULL OR d.obra_id = l.obra_id)');
        }
        if ($this->has('entrega_planejamento_versao')) {
            $add('entrega_planejamento_versao', "'replan'", 'v.tipo', "'Versão de planejamento confirmada'",
                'v.confirmado_em', 'NULL', 'v.confirmado_por_colaborador_id', 'e.id', 'NULL', 'NULL', 'occurred', 'v.id',
                'entrega_planejamento_versao v JOIN entrega_planejamento_producao p ON p.id = v.planejamento_id
                 JOIN entregas e ON e.id = p.entrega_id WHERE e.obra_id = ?');
        }
        if ($this->has('flow_issue')) {
            $add('flow_issue', "'block'", "'issue_opened'", "'Impedimento registrado'", 'x.criado_em', 'x.resolvido_em',
                'x.criado_por_colaborador_id', 'NULL', 'f.imagem_id', 'f.funcao_id', 'occurred', 'x.id',
                'flow_issue x JOIN funcao_imagem f ON f.idfuncao_imagem = x.funcao_imagem_id
                 JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = f.imagem_id WHERE i.obra_id = ?');
            if ($this->has('flow_issue_ciclo')) {
                $add('flow_issue_ciclo', "'block'", "'issue_cycle'", "'Ciclo do impedimento'", 'x.iniciado_em', 'x.finalizado_em',
                    'NULL', 'NULL', 'f.imagem_id', 'f.funcao_id', 'occurred', 'x.id',
                    'flow_issue_ciclo x JOIN flow_issue issue ON issue.id = x.issue_id
                    JOIN funcao_imagem f ON f.idfuncao_imagem = issue.funcao_imagem_id
                    JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = f.imagem_id WHERE i.obra_id = ?');
            }
        }
        if ($this->has('janela_operacional_pausa') && $this->has('janela_operacional_ciclo', 'entrega_item_id')) {
            $add('janela_operacional_pausa', "'hold'", "'cycle_pause'", "'Suspensão de ciclo registrada'", 'p.inicio_em', 'p.fim_em',
                'NULL', 'e.id', 'ei.imagem_id', 'NULL', 'occurred', 'p.id',
                'janela_operacional_pausa p JOIN janela_operacional_ciclo c ON c.id = p.ciclo_id
                JOIN entregas_itens ei ON ei.id = c.entrega_item_id JOIN entregas e ON e.id = ei.entrega_id WHERE e.obra_id = ?');
        }
        if ($this->has('review_batch')) {
            if (isset($filters['imagem_id']) && $this->has('review_batch_items')) {
                $add('review_batch_items', "'feedback'", "'review_entered'", "'Entrada em avaliação externa'",
                    'ri.entered_rvw_at', 'ri.left_rvw_at', 'NULL', 'e.id', 'ri.imagem_id', 'NULL', 'occurred', 'ri.id',
                    'review_batch_items ri JOIN review_batch b ON b.id = ri.review_batch_id
                     JOIN entregas e ON e.id = b.entrega_id WHERE e.obra_id = ?');
            } else {
                $add('review_batch', "'feedback'", "'review_opened'", "'Lote de avaliação registrado'",
                    'b.created_at', 'NULL', 'NULL', 'e.id', 'NULL', 'NULL', 'occurred', 'b.id',
                    'review_batch b JOIN entregas e ON e.id = b.entrega_id WHERE e.obra_id = ?');
            }
        }
        if (!$macro) {
            $tasks = 'JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = f.imagem_id WHERE i.obra_id = ?';
            if ($this->has('historico_aprovacoes')) {
                $add('historico_aprovacoes', "'approval'", 'h.status_novo', "'Transição de aprovação'", 'h.data_aprovacao',
                    'NULL', 'h.colaborador_id', 'NULL', 'f.imagem_id', 'f.funcao_id', 'occurred', 'h.id',
                    "historico_aprovacoes h JOIN funcao_imagem f ON f.idfuncao_imagem = h.funcao_imagem_id $tasks",
                    'EXISTS (SELECT 1 FROM historico_aprovacoes d WHERE d.funcao_imagem_id = h.funcao_imagem_id
                    AND d.data_aprovacao = h.data_aprovacao AND d.status_anterior <=> h.status_anterior
                    AND d.status_novo <=> h.status_novo AND d.colaborador_id <=> h.colaborador_id
                    AND d.responsavel <=> h.responsavel AND d.id <> h.id)');
            }
            if ($this->has('log_alteracoes')) {
                $add('log_alteracoes', "'operations'", 'h.status_novo', "'Movimentação de função'", 'h.data',
                    'NULL', 'h.colaborador_id', 'NULL', 'f.imagem_id', 'f.funcao_id', 'occurred', 'h.idlog',
                    "log_alteracoes h JOIN funcao_imagem f ON f.idfuncao_imagem = h.funcao_imagem_id $tasks");
            }
            if ($this->has('render_tentativas')) {
                $add('render_tentativas', "'render'", 't.status', "'Tentativa de render'",
                    't.criado_em', 'NULL', 'NULL', 'NULL', 'i.idimagens_cliente_obra', 'NULL', 'occurred', 't.id',
                    'render_tentativas t JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = t.imagem_id WHERE i.obra_id = ?');
            }
            if ($this->has('pos_producao')) {
                $add('pos_producao', "'post'", "'postproduction_record'", "'Registro de pós-produção'",
                    'p.data_pos', 'NULL', 'p.colaborador_id', 'NULL', 'p.imagem_id', 'NULL', 'unknown', 'p.idpos_producao',
                    'pos_producao p WHERE p.obra_id = ?');
            }
        }
        if (!$selects) return ['rows' => [], 'sources' => false];
        $where = ['1 = 1'];
        foreach (['categoria' => 'category', 'entrega_id' => 'delivery_id', 'imagem_id' => 'image_id',
            'funcao_id' => 'function_id', 'autor_id' => 'actor', 'natureza' => 'temporal_nature'] as $key => $column) {
            if (isset($filters[$key])) { $where[] = "$column = ?"; $args[] = $filters[$key]; }
        }
        if (isset($filters['inicio'])) { $where[] = 'sort_at >= ?'; $args[] = $filters['inicio']; }
        if (isset($filters['fim'])) { $where[] = 'sort_at < ?'; $args[] = $filters['fim'] . ' 24:00:00'; }
        if (isset($filters['q'])) {
            $where[] = '(LOCATE(?, title) > 0 OR LOCATE(?, event_type) > 0 OR CAST(delivery_id AS CHAR) = ? OR CAST(image_id AS CHAR) = ?)';
            array_push($args, $filters['q'], $filters['q'], $filters['q'], $filters['q']);
        }
        if ($cursor !== null) {
            $where[] = '(sort_at < ? OR (sort_at = ? AND (source > ? OR (source = ? AND record_id > ?))))';
            array_push($args, $cursor[0], $cursor[0], $cursor[1], $cursor[1], $cursor[2]);
        }
        $args[] = $limit;
        $sql = "SELECT source, record_id, category, event_type, title, at_text, end_text, actor, delivery_id,
            image_id, function_id, temporal_nature, possible_duplicate, sort_at FROM (
                SELECT source, record_id, category, event_type, title, at_text, end_text, actor, delivery_id, image_id, function_id,
                    temporal_nature, possible_duplicate, CASE WHEN at_text IS NULL OR LEFT(at_text, 4) = '0000' THEN '' ELSE at_text END AS sort_at
                FROM (" . implode(' UNION ALL ', $selects) . ') u
            ) events WHERE ' . implode(' AND ', $where) . ' ORDER BY sort_at DESC, source, record_id LIMIT ?';
        return ['rows' => $this->db->rows($sql, $args), 'sources' => true];
    }
}
