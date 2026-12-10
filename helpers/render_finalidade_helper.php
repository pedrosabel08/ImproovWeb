<?php

/** Rolling-deployment-safe SQL for evidence of productive rendering only. */
function flow_render_productive_sql(mysqli $conn, string $alias = ''): string
{
    if ($alias !== '' && !preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/D', $alias)) {
        throw new InvalidArgumentException('Alias de render inválido.');
    }
    static $schema = null;
    $schema ??= new WeakMap();
    if (!isset($schema[$conn])) {
        $result = $conn->query("SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='render_alta' AND COLUMN_NAME='finalidade'");
        $schema[$conn] = $result && $result->num_rows > 0;
    }
    return $schema[$conn] ? "COALESCE(" . ($alias !== '' ? $alias . '.' : '') . "finalidade,'PRODUCAO')='PRODUCAO'" : '1=1';
}
