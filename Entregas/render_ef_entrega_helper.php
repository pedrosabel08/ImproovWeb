<?php

/** SQL expression for the latest analysis of this exact delivery item. */
function entrega_render_ef_resolucao_atendida_sql(mysqli $conn): string
{
    $result = $conn->query("SHOW TABLES LIKE 'render\\_ef\\_preparacoes'");
    if (!$result || !$result->num_rows) {
        return '0';
    }

    return "(UPPER(s.nome_status) = 'EF' AND EXISTS (
        SELECT 1 FROM render_ef_preparacoes efp
        WHERE efp.id = (SELECT MAX(efp2.id) FROM render_ef_preparacoes efp2
            WHERE efp2.entrega_id = e.id AND efp2.entrega_item_id = ei.id
              AND efp2.imagem_id = ei.imagem_id)
          AND efp.estado = 'DISPENSADO'
          AND JSON_UNQUOTE(JSON_EXTRACT(efp.evidencia_json, '$.decision')) = 'RESOLUCAO_ATENDIDA'
    ))";
}
