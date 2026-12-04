<?php

declare(strict_types=1);

/** Numbered scope first; legacy/unprefixed names last, with stable tie breakers. */
function flow_imagem_scope_order_sql(string $alias = 'ico'): string
{
    if (!preg_match('/^[a-zA-Z_][a-zA-Z0-9_]*$/D', $alias)) throw new InvalidArgumentException('Alias inválido.');
    $name = $alias . '.imagem_nome';
    $valid = "TRIM($name) REGEXP '^[0-9]+[.]'";
    return "CASE WHEN $valid THEN 0 ELSE 1 END, "
        . "CASE WHEN $valid THEN CAST(SUBSTRING_INDEX(TRIM($name), '.', 1) AS UNSIGNED) ELSE 0 END, "
        . "$name, $alias.idimagens_cliente_obra";
}
