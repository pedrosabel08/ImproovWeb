<?php

/** No NAS IO while holding database locks. Worker repeats file validation before submission. */
function render_ef_auto_context(mysqli $conn, array $request): void
{
    if (($request['preparacao_origem'] ?? '') === 'MANUAL_ALTA') {
        $image = render_ef_rows($conn, "SELECT i.imagem_id FROM
            (SELECT idimagens_cliente_obra imagem_id,obra_id,tipo_imagem FROM imagens_cliente_obra) i
            JOIN obra o ON o.idobra=i.obra_id WHERE i.imagem_id=? AND o.status_obra=0
            AND LOWER(TRIM(COALESCE(i.tipo_imagem,'')))<>'planta humanizada'", 'i', [(int)$request['imagem_id']]);
        $candidates = render_ef_approval_candidates($conn, (int)$request['imagem_id'], null);
        if (!$image || count($candidates) !== 1 || (int)$candidates[0]['render_id'] !== (int)$request['render_origem_id']
            || (int)$candidates[0]['id'] !== (int)$request['origem_tentativa_id']) {
            throw new RuntimeException('A revisão ou tentativa aprovada mudou ou está ambígua. Prepare novamente.');
        }
        $preparations = render_ef_rows($conn, 'SELECT estado FROM render_ef_preparacoes WHERE solicitacao_id=? FOR UPDATE', 'i', [(int)$request['id']]);
        foreach ($preparations as $preparation) {
            if (in_array($preparation['estado'], ['DESCARTADO','INVALIDADO','CANCELADO','DISPENSADO','NAO_APLICAVEL','RENDER_EXISTENTE'], true)) {
                throw new RuntimeException('Preparação encerrada. Recarregue a fila.');
            }
        }
        return;
    }
    if (($request['preparacao_origem'] ?? '') !== 'AUTOMATICA') {
        return;
    }
    $link = render_ef_rows($conn, "SELECT ei.id FROM entregas_itens ei JOIN entregas e ON e.id=ei.entrega_id
        JOIN obra o ON o.idobra=e.obra_id JOIN status_imagem s ON s.idstatus=e.status_id
        JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=ei.imagem_id
        WHERE ei.imagem_id=? AND e.obra_id=i.obra_id AND UPPER(s.nome_status)='EF' AND o.status_obra=0
        AND LOWER(TRIM(COALESCE(i.tipo_imagem,''))) <> 'planta humanizada'
        AND e.id=? AND ei.id=?
        AND COALESCE(e.arquivada,0)=0 AND COALESCE(e.em_hold,0)=0 AND LOWER(COALESCE(e.status,'')) NOT LIKE 'cancel%' LIMIT 1", 'iii', [(int)$request['imagem_id'],(int)$request['entrega_id'],(int)$request['entrega_item_id']]);
    if (!$link) {
        throw new RuntimeException('A imagem não possui mais vínculo com entrega EF elegível.');
    }
    $preparations = render_ef_rows($conn, 'SELECT estado FROM render_ef_preparacoes WHERE solicitacao_id=? FOR UPDATE', 'i', [(int)$request['id']]);
    foreach ($preparations as $preparation) {
        if (in_array($preparation['estado'], ['DESCARTADO','INVALIDADO','CANCELADO','DISPENSADO','NAO_APLICAVEL','RENDER_EXISTENTE'], true)) {
            throw new RuntimeException('Preparação encerrada. Recarregue a fila antes de autorizar.');
        }
    }
    $owners = render_ef_rows($conn, "SELECT idcolaborador FROM colaborador WHERE LOWER(TRIM(nome_colaborador))='flow' AND ativo=1");
    if (count($owners) !== 1 || (int)$owners[0]['idcolaborador'] !== (int)$request['responsavel_ef_id']) {
        throw new RuntimeException('Colaborador Flow não localizado de maneira inequívoca.');
    }
}
