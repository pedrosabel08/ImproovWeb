<?php

// Diagnóstico somente leitura da pré-condição de aprovação técnica EF.
// Execute no terminal: php Render/tests/diagnostico_aprovacao_ef.php [render_id]
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/../../conexao.php';

$renderId = isset($argv[1]) ? filter_var($argv[1], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) : 358587;
if (!$renderId) {
    fwrite(STDERR, "Uso: php Render/tests/diagnostico_aprovacao_ef.php [render_id]\n");
    exit(2);
}

function diagnosticoRows(mysqli $conn, string $sql, string $types = '', array $params = []): array
{
    $stmt = $conn->prepare($sql);
    if ($types !== '') {
        $stmt->bind_param($types, ...$params);
    }
    $stmt->execute();
    $rows = $stmt->get_result()->fetch_all(MYSQLI_ASSOC);
    $stmt->close();
    return $rows;
}

try {
    $render = diagnosticoRows($conn, 'SELECT r.idrender_alta,r.imagem_id,r.status,r.status_id,s.nome_status,r.tentativa_aprovada_id,r.submitted
        FROM render_alta r LEFT JOIN status_imagem s ON s.idstatus=r.status_id WHERE r.idrender_alta=?', 'i', [$renderId])[0] ?? null;
    if (!$render) {
        echo "Render {$renderId}: não encontrado.\n";
        exit(1);
    }

    $requests = diagnosticoRows($conn, 'SELECT id,render_origem_id,origem_tentativa_id,status,criado_em
        FROM render_ef_solicitacoes WHERE render_ef_id=? ORDER BY id', 'i', [$renderId]);
    $source = $requests[0]['render_origem_id'] ?? null;
    $sourceAttempt = $requests[0]['origem_tentativa_id'] ?? null;

    $sourceRender = $source === null ? null : (diagnosticoRows($conn, 'SELECT r.idrender_alta,r.imagem_id,r.status,r.status_id,r.excluido_em,r.tentativa_aprovada_id,s.nome_status
        FROM render_alta r LEFT JOIN status_imagem s ON s.idstatus=r.status_id WHERE r.idrender_alta=?', 'i', [(int)$source])[0] ?? null);
    $sourceAttempts = $source === null ? [] : diagnosticoRows($conn, 'SELECT id,render_id,imagem_id,status_id,status,motivo_encerramento
        FROM render_tentativas WHERE render_id=? ORDER BY id', 'i', [(int)$source]);
    $sourceAttemptRow = $sourceAttempt === null ? null : (diagnosticoRows($conn, 'SELECT id,render_id,imagem_id,status_id,status,motivo_encerramento
        FROM render_tentativas WHERE id=?', 'i', [(int)$sourceAttempt])[0] ?? null);
    $candidates = diagnosticoRows($conn, "SELECT DISTINCT old.idrender_alta,old.imagem_id,old.status,old.status_id,st.nome_status,old.tentativa_aprovada_id
        FROM render_alta old
        JOIN status_imagem st ON st.idstatus=old.status_id
        WHERE old.imagem_id=? AND old.idrender_alta<>? AND old.status='Aprovado'
          AND old.excluido_em IS NULL AND UPPER(TRIM(st.nome_status))<>'EF'
          AND (? IS NULL OR old.idrender_alta=?)
          AND EXISTS (SELECT 1 FROM render_tentativas t WHERE t.render_id=old.idrender_alta AND t.imagem_id=old.imagem_id
              AND (t.status='APROVADA' OR t.motivo_encerramento IN ('APROVADA_NO_FLOW','APROVADA_SEM_JOB'))
              AND (? IS NULL OR t.id=?)
              AND (old.tentativa_aprovada_id=t.id OR (old.tentativa_aprovada_id IS NULL AND
                (SELECT COUNT(*) FROM render_tentativas t2 WHERE t2.render_id=old.idrender_alta AND
                  (t2.status='APROVADA' OR t2.motivo_encerramento IN ('APROVADA_NO_FLOW','APROVADA_SEM_JOB')))=1)))
        ORDER BY old.idrender_alta", 'iiiiii', [$render['imagem_id'], $renderId, $source, $source, $sourceAttempt, $sourceAttempt]);

    $approvedAttempts = [];
    foreach ($candidates as $candidate) {
        $approvedAttempts[(string)$candidate['idrender_alta']] = diagnosticoRows($conn,
            "SELECT id,status,motivo_encerramento FROM render_tentativas
             WHERE render_id=? AND imagem_id=? AND (status='APROVADA' OR motivo_encerramento IN ('APROVADA_NO_FLOW','APROVADA_SEM_JOB'))
             ORDER BY id", 'ii', [(int)$candidate['idrender_alta'], (int)$candidate['imagem_id']]);
    }

    $approvalCutoff = $requests[0]['criado_em'] ?? $render['submitted'];
    $clientApprovals = empty($approvalCutoff) ? [] : diagnosticoRows($conn,
        "SELECT d.id,d.entrega_item_id,d.historico_imagem_id,d.decisao,d.created_at
         FROM imagem_decisoes d JOIN entregas_itens ei ON ei.id=d.entrega_item_id
         JOIN historico_aprovacoes_imagens hi ON hi.id=d.historico_imagem_id
         JOIN funcao_imagem fi ON fi.idfuncao_imagem=hi.funcao_imagem_id AND fi.imagem_id=ei.imagem_id
         WHERE ei.imagem_id=? AND d.decisao IN ('aprovado','aprovado_com_ajustes') AND d.created_at<=?
         ORDER BY d.created_at DESC,d.id DESC", 'is', [(int)$render['imagem_id'], $approvalCutoff]);

    $decision = count($requests) > 1
        ? 'Mais de uma solicitação de origem; a validação deve interromper com “Origem da aprovação EF ambígua”.'
        : (count($candidates) === 0
            ? 'Nenhuma aprovação anterior elegível: origem ausente/incompatível ou render/tentativa anterior não satisfaz os critérios.'
            : (count($candidates) > 1
                ? 'Aprovação anterior ambígua: mais de um render anterior satisfaz os critérios.'
                : (count($clientApprovals) === 0
                    ? 'Render/tentativa de origem válidos, mas sem decisão externa aprovada anterior à submissão EF.'
                    : 'Render/tentativa de origem válidos e decisão externa aprovada encontrada antes da submissão EF.')));

    echo "Diagnóstico de aprovação técnica EF\n";
    echo 'Render: ' . json_encode($render, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
    echo 'Solicitações EF: ' . json_encode($requests, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
    echo 'Render de origem informado: ' . json_encode($sourceRender, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
    echo 'Tentativa de origem informada: ' . json_encode($sourceAttemptRow, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
    echo 'Tentativas do render de origem: ' . json_encode($sourceAttempts, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
    echo 'Decisões externas de aprovação anteriores ao EF: ' . json_encode($clientApprovals, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
    echo 'Renders anteriores elegíveis: ' . json_encode($candidates, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
    echo 'Tentativas aprovadas dos candidatos: ' . json_encode($approvedAttempts, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
    echo "Conclusão: {$decision}\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'Falha no diagnóstico: ' . $e->getMessage() . "\n");
    exit(1);
} finally {
    if (isset($conn) && $conn instanceof mysqli) {
        $conn->close();
    }
}
