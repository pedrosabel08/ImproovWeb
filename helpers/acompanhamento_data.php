<?php
// Datas escolhidas sem hora mantêm o dia informado e recebem a hora do registro.
function acompanhamento_data_com_hora(string $data): string
{
    $data = trim($data);
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $data)) {
        return $data . ' ' . date('H:i:s');
    }
    return str_replace('T', ' ', $data);
}
