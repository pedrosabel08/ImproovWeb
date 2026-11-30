<?php

require_once __DIR__ . '/pre_alt_helpers.php';
require_once __DIR__ . '/../Entregas/prazo_entrega_helper.php';
require_once __DIR__ . '/../helpers/alteracoes_helper.php';
require_once __DIR__ . '/../helpers/funcao_imagem_prazo_helper.php';

function pre_alt_next_status_id(int $statusId): ?int
{
    $map = [
        2 => 3,
        3 => 4,
        4 => 5,
        5 => 14,
        14 => 15,
        15 => 15,
    ];

    return $map[$statusId] ?? null;
}

function pre_alt_status_nome(mysqli $conn, int $statusId): string
{
    $stmt = $conn->prepare('SELECT nome_status FROM status_imagem WHERE idstatus = ? LIMIT 1');
    if (!$stmt) {
        return 'Etapa ' . $statusId;
    }

    $stmt->bind_param('i', $statusId);
    $stmt->execute();
    $row = $stmt->get_result()->fetch_assoc();
    $stmt->close();

    return (string) ($row['nome_status'] ?? ('Etapa ' . $statusId));
}

function pre_alt_default_prazo(mysqli $conn, int $obraId, int $statusId, string $dataTriagem): string
{
    $calculo = entregas_calcular_prazo_previsto($conn, $obraId, $statusId, $dataTriagem);
    if ($calculo && !empty($calculo['data_prevista'])) {
        return (string) $calculo['data_prevista'];
    }

    return entregas_adicionar_dias_uteis($dataTriagem, 7);
}

function pre_alt_normalizar_data(?string $date, ?string $fallback = null): string
{
    $date = trim((string) ($date ?? ''));
    if ($date !== '' && entregas_valid_date($date)) {
        return $date;
    }

    if ($fallback && entregas_valid_date($fallback)) {
        return $fallback;
    }

    return date('Y-m-d');
}

/** Recebimento pertence ao retorno do cliente; a triagem e uma acao interna posterior. */
function pre_alt_data_recebimento_retorno(array $lote): string
{
    foreach (['data_finalizacao_cliente', 'lote_resolvido_em'] as $campo) {
        $data = substr(trim((string) ($lote[$campo] ?? '')), 0, 10);
        if (entregas_valid_date($data)) {
            return $data;
        }
    }
    throw new DomainException('O lote nao possui uma data de recebimento do retorno do cliente valida.');
}

function pre_alt_fetch_conclusao_summary(mysqli $conn, int $loteId, ?string $dataTriagem = null): array
{
    pre_alt_ensure_schema($conn);
    entregas_ensure_data_recebimento_schema($conn);

    $dataTriagem = pre_alt_normalizar_data($dataTriagem);

    $stmt = $conn->prepare(
        "SELECT
            l.id,
            l.obra_id,
            l.status_id,
            l.status,
            l.data_finalizacao_cliente,
            l.prazo,
            o.nomenclatura AS obra_nome,
            c.nome_cliente,
            COALESCE(si.nome_status, CONCAT('Etapa ', l.status_id)) AS status_nome,
            MAX(COALESCE(cr.resolved_at, CASE WHEN rb.status = 'RESOLVED' THEN rb.updated_at ELSE NULL END)) AS lote_resolvido_em
         FROM pre_alt_lote l
         JOIN obra o ON o.idobra = l.obra_id
         LEFT JOIN cliente c ON c.idcliente = o.cliente
         LEFT JOIN status_imagem si ON si.idstatus = l.status_id
         LEFT JOIN pre_alt_lote_batches plb ON plb.pre_alt_lote_id = l.id
         LEFT JOIN review_batch rb ON rb.id = plb.review_batch_id
         LEFT JOIN cobranca_review cr ON cr.review_batch_id = rb.id
         WHERE l.id = ?
         GROUP BY l.id, l.obra_id, l.status_id, l.status, l.data_finalizacao_cliente, l.prazo, o.nomenclatura, c.nome_cliente, si.nome_status
         LIMIT 1"
    );
    if (!$stmt) {
        throw new RuntimeException('Nao foi possivel preparar a consulta do lote.');
    }

    $stmt->bind_param('i', $loteId);
    $stmt->execute();
    $lote = $stmt->get_result()->fetch_assoc();
    $stmt->close();

    if (!$lote) {
        throw new RuntimeException('Lote de triagem nao encontrado.');
    }

    $stmtItens = $conn->prepare(
        "SELECT
            pai.id AS item_id,
            pai.imagem_id,
            pai.entrega_id AS entrega_origem_id,
            ico.imagem_nome,
            pai.acao,
            pai.resultado,
            pai.nivel_complexidade,
            pai.necessita_retorno,
            pai.reanalise_pos_retorno,
            pli.id AS liberacao_item_id,
            pli.liberacao_id,
            pli.entrega_destino_id,
            pli.status_destino_id,
            pli.prazo AS prazo_liberado,
            pli.created_at AS liberado_em,
            COALESCE(pai.quantidade_comentarios, 0) AS quantidade_comentarios
         FROM pre_alt_itens pai
         JOIN imagens_cliente_obra ico ON ico.idimagens_cliente_obra = pai.imagem_id
         LEFT JOIN pre_alt_liberacao_itens pli ON pli.pre_alt_item_id = pai.id
         WHERE pai.pre_alt_lote_id = ? AND " . pre_alt_filtro_itens_triagem('pai') . "
         ORDER BY ico.imagem_nome ASC, pai.id ASC"
    );
    if (!$stmtItens) {
        throw new RuntimeException('Nao foi possivel preparar a consulta das imagens.');
    }

    $stmtItens->bind_param('i', $loteId);
    $stmtItens->execute();
    $resultItens = $stmtItens->get_result();

    $itens = [];
    while ($row = $resultItens->fetch_assoc()) {
        $row['item_id'] = (int) $row['item_id'];
        $row['imagem_id'] = (int) $row['imagem_id'];
        $row['entrega_origem_id'] = isset($row['entrega_origem_id']) ? (int) $row['entrega_origem_id'] : null;
        $row['nivel_complexidade'] = $row['nivel_complexidade'] !== null ? (int) $row['nivel_complexidade'] : null;
        $row['necessita_retorno'] = (int) $row['necessita_retorno'];
        $row['reanalise_pos_retorno'] = (int) ($row['reanalise_pos_retorno'] ?? 0);
        $row['liberacao_item_id'] = isset($row['liberacao_item_id']) ? (int) $row['liberacao_item_id'] : null;
        $row['liberacao_id'] = isset($row['liberacao_id']) ? (int) $row['liberacao_id'] : null;
        $row['entrega_destino_id'] = isset($row['entrega_destino_id']) ? (int) $row['entrega_destino_id'] : null;
        $row['status_destino_id'] = isset($row['status_destino_id']) ? (int) $row['status_destino_id'] : null;
        $row['quantidade_comentarios'] = (int) $row['quantidade_comentarios'];
        $itens[] = $row;
    }
    $stmtItens->close();

    $pendencias = [];
    $remanescentes = [];
    $liberadas = [];
    $aguardando = [];
    $incompletas = [];
    $aprovadas = [];
    $alteracoes = [];
    $retornosEf = [];
    $niveis = [1 => 0, 2 => 0, 3 => 0, 4 => 0, 5 => 0];
    $retornoParaEf = (int) ($lote['status_id'] ?? 0) === 6;

    if (in_array(($lote['status'] ?? ''), ['PLANEJADO', 'CANCELADO'], true)) {
        $pendencias[] = 'Este lote ja foi planejado.';
    }

    if (empty($itens)) {
        $pendencias[] = 'O lote nao possui imagens para liberar.';
    }

    foreach ($itens as $item) {
        $nomeImagem = trim((string) ($item['imagem_nome'] ?? ('Imagem ' . $item['imagem_id'])));
        $resultado = strtoupper(trim((string) ($item['resultado'] ?? '')));

        if ($item['liberacao_item_id'] !== null) {
            $liberadas[] = $item;
            continue;
        }

        if ($resultado === '') {
            $incompletas[] = $item;
            $remanescentes[] = $nomeImagem . ': informe o resultado da triagem.';
            continue;
        }

        if ($resultado === 'AGUARDANDO_CLIENTE' || $item['necessita_retorno'] === 1) {
            $aguardando[] = $item;
            $remanescentes[] = $nomeImagem . ': ainda necessita retorno do cliente.';
            continue;
        }

        if ($item['reanalise_pos_retorno'] === 1) {
            $incompletas[] = $item;
            $remanescentes[] = $nomeImagem . ': requer reanalise apos o retorno do cliente.';
            continue;
        }

        if ($resultado === 'ALTERACAO') {
            if ($item['nivel_complexidade'] === null || $item['nivel_complexidade'] < 1 || $item['nivel_complexidade'] > 5) {
                $incompletas[] = $item;
                $remanescentes[] = $nomeImagem . ': informe o nivel de complexidade.';
                continue;
            }

            if ($retornoParaEf) {
                $retornosEf[] = $item;
            } else {
                $alteracoes[] = $item;
            }
            $niveis[$item['nivel_complexidade']]++;
            continue;
        }

        if ($resultado === 'SEM_ALTERACAO') {
            $aprovadas[] = $item;
            continue;
        }

        $incompletas[] = $item;
        $remanescentes[] = $nomeImagem . ': resultado de triagem invalido.';
    }

    if (!empty($itens) && empty($aprovadas) && empty($alteracoes) && empty($retornosEf) && !in_array(($lote['status'] ?? ''), ['PLANEJADO', 'CANCELADO'], true)) {
        $pendencias[] = 'Nenhuma imagem esta pronta para EF ou alteracao.';
    }

    $statusAtual = (int) $lote['status_id'];
    $statusAlteracao = !empty($alteracoes) ? pre_alt_next_status_id($statusAtual) : null;
    if (!empty($alteracoes) && $statusAlteracao === null) {
        foreach ($alteracoes as $item) {
            $incompletas[] = $item;
            $remanescentes[] = trim((string) $item['imagem_nome']) . ': a etapa atual nao possui proxima etapa de alteracao configurada.';
        }
        $alteracoes = [];
        $niveis = [1 => 0, 2 => 0, 3 => 0, 4 => 0, 5 => 0];
        if (empty($aprovadas)) {
            $pendencias[] = 'A etapa atual nao possui proxima etapa de alteracao configurada.';
        }
    }

    $dataRecebimento = pre_alt_data_recebimento_retorno($lote);
    $prazoEf = !empty($aprovadas)
        ? pre_alt_default_prazo($conn, (int) $lote['obra_id'], 6, $dataRecebimento)
        : null;
    $prazoAlteracao = (!empty($alteracoes) && $statusAlteracao !== null)
        ? pre_alt_default_prazo($conn, (int) $lote['obra_id'], $statusAlteracao, $dataRecebimento)
        : null;
    $prazoRetornoEf = !empty($retornosEf)
        ? pre_alt_default_prazo($conn, (int) $lote['obra_id'], 6, $dataRecebimento)
        : null;

    return [
        'success' => true,
        'eligible' => empty($pendencias) && (!empty($aprovadas) || !empty($alteracoes) || !empty($retornosEf)),
        'pendencias' => array_values(array_unique($pendencias)),
        'remanescentes' => array_values(array_unique($remanescentes)),
        'data_triagem' => $dataTriagem,
        'data_recebimento' => $dataRecebimento,
        'lote' => [
            'id' => (int) $lote['id'],
            'obra_id' => (int) $lote['obra_id'],
            'obra_nome' => (string) ($lote['obra_nome'] ?? ''),
            'cliente_nome' => (string) ($lote['nome_cliente'] ?? ''),
            'status_id' => $statusAtual,
            'status_nome' => (string) ($lote['status_nome'] ?? ''),
            'status' => (string) ($lote['status'] ?? ''),
            'retorno_para_ef' => $retornoParaEf,
            'data_resolvida_cliente' => $lote['lote_resolvido_em']
                ? substr((string) $lote['lote_resolvido_em'], 0, 10)
                : (string) ($lote['data_finalizacao_cliente'] ?? ''),
        ],
        'totais' => [
            'imagens' => count($itens),
            'liberadas' => count($liberadas),
            'prontas' => count($aprovadas) + count($alteracoes) + count($retornosEf),
            'restantes' => count($itens) - count($liberadas),
            'pendentes' => count($aguardando) + count($incompletas),
            'aguardando' => count($aguardando),
            'incompletas' => count($incompletas),
            'aprovadas' => count($aprovadas),
            'alteracoes' => count($alteracoes) + count($retornosEf),
            'retornos_ef' => count($retornosEf),
            'niveis' => $niveis,
        ],
        'grupos' => [
            'ef' => [
                'total' => $retornoParaEf ? 0 : count($aprovadas),
                'status_id' => 6,
                'status_nome' => pre_alt_status_nome($conn, 6),
                'prazo' => $prazoEf,
                'itens' => array_map(static function (array $item): array {
                    return [
                        'item_id' => $item['item_id'],
                        'imagem_id' => $item['imagem_id'],
                        'imagem_nome' => $item['imagem_nome'],
                    ];
                }, $retornoParaEf ? [] : $aprovadas),
            ],
            'alteracao' => [
                'total' => count($alteracoes),
                'status_id' => $statusAlteracao,
                'status_nome' => $statusAlteracao ? pre_alt_status_nome($conn, $statusAlteracao) : '',
                'prazo' => $prazoAlteracao,
                'niveis' => $niveis,
                'itens' => array_map(static function (array $item): array {
                    return [
                        'item_id' => $item['item_id'],
                        'imagem_id' => $item['imagem_id'],
                        'imagem_nome' => $item['imagem_nome'],
                        'nivel_complexidade' => $item['nivel_complexidade'],
                    ];
                }, $alteracoes),
            ],
            'retorno_ef' => [
                'total' => count($retornosEf),
                'status_id' => 6,
                'status_nome' => pre_alt_status_nome($conn, 6),
                'prazo' => $prazoRetornoEf,
                'niveis' => $niveis,
                'itens' => array_map(static function (array $item): array {
                    return [
                        'item_id' => $item['item_id'],
                        'imagem_id' => $item['imagem_id'],
                        'imagem_nome' => $item['imagem_nome'],
                        'nivel_complexidade' => $item['nivel_complexidade'],
                        'acao' => $item['acao'],
                    ];
                }, $retornosEf),
            ],
            'sem_alteracao_origem_ef' => [
                'total' => $retornoParaEf ? count($aprovadas) : 0,
                'itens' => $retornoParaEf ? array_map(static function (array $item): array {
                    return [
                        'item_id' => $item['item_id'],
                        'imagem_id' => $item['imagem_id'],
                        'imagem_nome' => $item['imagem_nome'],
                        'entrega_origem_id' => $item['entrega_origem_id'],
                    ];
                }, $aprovadas) : [],
            ],
        ],
    ];
}

function pre_alt_criar_entrega_conclusao(
    mysqli $conn,
    int $obraId,
    int $statusId,
    string $dataRecebimento,
    string $prazo,
    array $imagemIds,
    ?string $observacao
): int {
    if (empty($imagemIds)) {
        return 0;
    }

    $tipoEntrega = 'PADRAO';
    $stmt = $conn->prepare("INSERT INTO entregas (obra_id, status_id, tipo_entrega, data_recebimento, data_prevista, observacoes) VALUES (?, ?, ?, ?, ?, ?)");
    if (!$stmt) {
        throw new RuntimeException('Nao foi possivel criar a entrega.');
    }
    $stmt->bind_param('iissss', $obraId, $statusId, $tipoEntrega, $dataRecebimento, $prazo, $observacao);
    $stmt->execute();
    $entregaId = (int) $stmt->insert_id;
    $stmt->close();

    $stmtItem = $conn->prepare("INSERT INTO entregas_itens (entrega_id, imagem_id, data_prevista) VALUES (?, ?, ?)");
    if (!$stmtItem) {
        throw new RuntimeException('Nao foi possivel criar os itens da entrega.');
    }
    foreach ($imagemIds as $imagemId) {
        $imagemId = (int) $imagemId;
        $stmtItem->bind_param('iis', $entregaId, $imagemId, $prazo);
        $stmtItem->execute();
    }
    $stmtItem->close();

    $statusNome = pre_alt_status_nome($conn, $statusId);
    $nextOrdem = 1;
    $stmtOrdem = $conn->prepare("SELECT IFNULL(MAX(ordem), 0) + 1 AS next_ordem FROM acompanhamento_email WHERE obra_id = ?");
    if ($stmtOrdem) {
        $stmtOrdem->bind_param('i', $obraId);
        $stmtOrdem->execute();
        $row = $stmtOrdem->get_result()->fetch_assoc();
        $nextOrdem = (int) ($row['next_ordem'] ?? 1);
        $stmtOrdem->close();
    }

    $assunto = 'Nova entrega registrada pela Pre-Alteracao para a etapa ' . $statusNome . ', com ' . count($imagemIds) . ' imagem(ns).';
    $hoje = date('Y-m-d H:i:s');
    $stmtAcomp = $conn->prepare("INSERT INTO acompanhamento_email (obra_id, colaborador_id, assunto, data, ordem, entrega_id, tipo, status) VALUES (?, NULL, ?, ?, ?, ?, 'entrega', '')");
    if ($stmtAcomp) {
        $stmtAcomp->bind_param('issii', $obraId, $assunto, $hoje, $nextOrdem, $entregaId);
        $stmtAcomp->execute();
        $stmtAcomp->close();
    }

    return $entregaId;
}

function pre_alt_upsert_funcao_alteracao(mysqli $conn, int $imagemId, string $prazo, bool $planejamentoObrigatorio = false): int
{
    $funcaoId = 0;
    $stmt = $conn->prepare('SELECT idfuncao_imagem, status FROM funcao_imagem WHERE imagem_id = ? AND funcao_id = 6 LIMIT 1 FOR UPDATE');
    if (!$stmt) {
        throw new RuntimeException('Nao foi possivel consultar a funcao de alteracao.');
    }
    $stmt->bind_param('i', $imagemId);
    $stmt->execute();
    $stmt->bind_result($funcaoIdExistente, $statusExistente);
    if ($stmt->fetch()) {
        $funcaoId = (int) $funcaoIdExistente;
    }
    $stmt->close();

    if ($funcaoId > 0) {
        if ($planejamentoObrigatorio) {
            require_once __DIR__ . '/../helpers/janela_operacional_helper.php';
            if (!flow_janela_schema_disponivel($conn)) {
                throw new RuntimeException('A migration da Janela Operacional precisa estar aplicada antes de liberar a alteracao.');
            }
            // Regulariza ciclos que ficaram abertos depois da conclusão da unidade.
            // O helper preserva o bloqueio se qualquer tarefa vinculada não terminou.
            if (in_array((string) $statusExistente, ['Finalizado', 'Aprovado', 'Aprovado com ajustes'], true)) {
                flow_janela_encerrar_se_unidade_finalizada(
                    $conn,
                    $funcaoId,
                    !empty($_SESSION['idcolaborador']) ? (int) $_SESSION['idcolaborador'] : null,
                    !empty($_SESSION['idusuario']) ? (int) $_SESSION['idusuario'] : null
                );
            }
            if (flow_janela_ciclo_ativo_por_tarefa($conn, $funcaoId, true)) {
                throw new DomainException('A imagem possui um ciclo operacional anterior ainda ativo. Encerre-o antes de liberar a nova rodada.');
            }
            if (flow_wip_status_ativo($statusExistente) || strcasecmp((string) $statusExistente, 'HOLD') === 0) {
                throw new DomainException('A imagem ainda esta em execucao na rodada anterior. Encerre-a antes de liberar a nova rodada.');
            }
            $stmtLimpar = $conn->prepare('UPDATE funcao_imagem SET colaborador_id = NULL WHERE idfuncao_imagem = ?');
            $stmtLimpar->bind_param('i', $funcaoId);
            $stmtLimpar->execute();
            $stmtLimpar->close();
        }
        $status = 'Não iniciado';
        $prazoResult = funcao_imagem_prazo_atualizar(
            $conn,
            $funcaoId,
            $prazo,
            [
                'origem' => 'pre_alteracao',
                'status_novo' => $status,
            ]
        );
        if (!$prazoResult['alterado']) {
            $stmtUpdate = $conn->prepare('UPDATE funcao_imagem SET status = ? WHERE idfuncao_imagem = ?');
            if (!$stmtUpdate) {
                throw new RuntimeException('Nao foi possivel atualizar a funcao de alteracao.');
            }
            $stmtUpdate->bind_param('si', $status, $funcaoId);
            if (!$stmtUpdate->execute()) {
                $error = $stmtUpdate->error;
                $stmtUpdate->close();
                throw new RuntimeException('Nao foi possivel atualizar a funcao de alteracao: ' . $error);
            }
            $stmtUpdate->close();
        }
        return $funcaoId;
    }

    $status = 'Não iniciado';
    $stmtInsert = $conn->prepare('INSERT INTO funcao_imagem (imagem_id, colaborador_id, funcao_id, prazo, status) VALUES (?, NULL, 6, NULL, ?)');
    if (!$stmtInsert) {
        throw new RuntimeException('Nao foi possivel criar a funcao de alteracao.');
    }
    $stmtInsert->bind_param('is', $imagemId, $status);
    if (!$stmtInsert->execute()) {
        $error = $stmtInsert->error;
        $stmtInsert->close();
        throw new RuntimeException('Nao foi possivel criar a funcao de alteracao: ' . $error);
    }
    $funcaoId = (int) $stmtInsert->insert_id;
    $stmtInsert->close();

    funcao_imagem_prazo_atualizar($conn, $funcaoId, $prazo, [
        'origem' => 'pre_alteracao',
        'status_novo' => $status,
    ]);

    return $funcaoId;
}
