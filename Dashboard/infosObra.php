<?php

require_once __DIR__ . '/../config/session_bootstrap.php';
require_once __DIR__ . '/../conexao.php';
require_once __DIR__ . '/planned_function_helpers.php';
require_once __DIR__ . '/../helpers/pendencias_operacionais_helper.php';
require_once __DIR__ . '/../helpers/unidade_trabalho_helper.php';
require_once __DIR__ . '/../helpers/imagem_scope_order.php';
$scopeOrder = flow_imagem_scope_order_sql('ico');

header('Content-Type: application/json');

// Recebe o ID da obra via GET
$obraId = intval($_GET['obraId']);

// Verifica se o ID da obra foi passado corretamente
if ($obraId === null) {
    echo json_encode(["error" => "ID da obra não fornecido."]);
    exit;
}

$response = [];

// Primeiro SELECT: Detalhes das funções
$sqlFuncoes = "SELECT 
        fun.nome_funcao,
        COUNT(DISTINCT i.idimagens_cliente_obra) AS total_imagens,
        COUNT(DISTINCT CASE WHEN f.status = 'Finalizado' THEN i.idimagens_cliente_obra END) AS funcoes_finalizadas,
        ROUND(
            (COUNT(DISTINCT CASE WHEN f.status = 'Finalizado' THEN i.idimagens_cliente_obra END) * 100.0) 
            / COUNT(DISTINCT i.idimagens_cliente_obra), 2
        ) AS porcentagem_finalizada
    FROM 
        imagens_cliente_obra i
    JOIN 
        funcao_imagem f 
        ON f.imagem_id = i.idimagens_cliente_obra
    JOIN 
        funcao fun 
        ON fun.idfuncao = f.funcao_id
    WHERE 
        i.obra_id = ?
    GROUP BY 
        fun.nome_funcao
";

$stmtFuncoes = $conn->prepare($sqlFuncoes);
if ($stmtFuncoes === false) {
    die('Erro na preparação da consulta (funções): ' . $conn->error);
}

$stmtFuncoes->bind_param("i", $obraId);
$stmtFuncoes->execute();
$resultFuncoes = $stmtFuncoes->get_result();

// Processa os resultados do primeiro SELECT
$funcoes = [];
while ($row = $resultFuncoes->fetch_assoc()) {
    $funcoes[] = $row;
}
$response['funcoes'] = $funcoes;

$stmtFuncoes->close();

// Segundo SELECT: detalhes gerais da obra
$sqlObra = "SELECT
    o.*,
    cm.nome AS modelagem_complexidade_nome,
    COUNT(i.idimagens_cliente_obra) AS total_imagens,
    SUM(CASE WHEN i.is_bonus = 1 THEN 1 ELSE 0 END) AS total_bonus,
    MAX(i.cliente_id) AS cliente_id,
    SUM(CASE WHEN i.antecipada = 1 THEN 1 ELSE 0 END) AS total_imagens_antecipadas,
    MIN(i.data_inicio) AS primeira_imagem_data_inicio,
    MAX(i.prazo) AS max_imagem_prazo,
    SUM(i.dias_trabalhados) AS soma_dias_trabalhados
FROM obra o
JOIN imagens_cliente_obra i
    ON i.obra_id = o.idobra
LEFT JOIN complexidade_modelagem cm
    ON cm.id = o.complexidade_modelagem_id
WHERE i.obra_id = ?
GROUP BY o.idobra";

$stmtObra = $conn->prepare($sqlObra);

if ($stmtObra === false) {
    die('Erro na preparação da consulta (obra): ' . $conn->error);
}

$stmtObra->bind_param("i", $obraId);
$stmtObra->execute();

$resultObra = $stmtObra->get_result();
$obra = $resultObra->fetch_assoc();

$stmtObra->close();


// Quantidade de imagens por tipo
$sqlTiposImagem = "SELECT
    COALESCE(NULLIF(TRIM(tipo_imagem), ''), 'Sem tipo') AS tipo_imagem,
    COUNT(*) AS total
FROM imagens_cliente_obra
WHERE obra_id = ?
GROUP BY COALESCE(NULLIF(TRIM(tipo_imagem), ''), 'Sem tipo')
ORDER BY total DESC, tipo_imagem ASC";

$stmtTipos = $conn->prepare($sqlTiposImagem);

if ($stmtTipos === false) {
    die('Erro na preparação da consulta (tipos de imagem): ' . $conn->error);
}

$stmtTipos->bind_param("i", $obraId);
$stmtTipos->execute();

$resultTipos = $stmtTipos->get_result();

$imagensPorTipo = [];

while ($tipo = $resultTipos->fetch_assoc()) {
    $imagensPorTipo[] = [
        'tipo_imagem' => $tipo['tipo_imagem'],
        'total' => (int) $tipo['total']
    ];
}

$stmtTipos->close();


// Monta a resposta
$obra['total_imagens'] = (int) ($obra['total_imagens'] ?? 0);
$obra['total_imagens_antecipadas'] = (int) ($obra['total_imagens_antecipadas'] ?? 0);
$obra['imagens_por_tipo'] = $imagensPorTipo;

$response['obra'] = $obra;

// O Plano R00 só deve aparecer para gestores ou para os colaboradores 9 e 21,
// e somente quando já existe um planejamento de produção para a entrega R00.
$podeVerPlanoR00 = (int) ($_SESSION['nivel_acesso'] ?? 0) === 1
    || in_array((int) ($_SESSION['idcolaborador'] ?? 0), [9, 21], true);
$response['obra']['tem_planejamento_r00'] = false;
if ($podeVerPlanoR00) {
    $stmtPlanoR00 = $conn->prepare(
        'SELECT 1
           FROM entregas e
           JOIN entrega_planejamento_producao p ON p.entrega_id = e.id
          WHERE e.obra_id = ? AND e.status_id = 2
          LIMIT 1'
    );
    if ($stmtPlanoR00) {
        $stmtPlanoR00->bind_param('i', $obraId);
        $stmtPlanoR00->execute();
        $response['obra']['tem_planejamento_r00'] = $stmtPlanoR00->get_result()->num_rows > 0;
        $stmtPlanoR00->close();
    }
}

// Segundo SELECT: Detalhes gerais da obra
$sqlAprovacaoObra = "SELECT 
            f.idfuncao_imagem,
            f.funcao_id, 
            fun.nome_funcao, 
            f.status, 
            f.imagem_id, 
            i.imagem_nome, 
            f.colaborador_id, 
            c.nome_colaborador, 
            c.telefone,
            u.nome_slack,
            o.nome_obra,
            o.nomenclatura,
            o.idobra,
            s.nome_status,
            (SELECT MAX(h.data_aprovacao)
             FROM historico_aprovacoes h
             WHERE h.funcao_imagem_id = f.idfuncao_imagem) AS data_aprovacao,
            (SELECT h.status_novo

             FROM historico_aprovacoes h
             WHERE h.funcao_imagem_id = f.idfuncao_imagem
             ORDER BY h.data_aprovacao DESC 
             LIMIT 1) AS status_novo,
            (SELECT hi.imagem
             FROM historico_aprovacoes_imagens hi 
             WHERE hi.funcao_imagem_id = f.idfuncao_imagem
             ORDER BY hi.data_envio DESC 
             LIMIT 1) AS imagem
        FROM funcao_imagem f
        LEFT JOIN funcao fun ON fun.idfuncao = f.funcao_id
        LEFT JOIN colaborador c ON c.idcolaborador = f.colaborador_id
        LEFT JOIN usuario u ON u.idcolaborador = c.idcolaborador
        LEFT JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = f.imagem_id
        LEFT JOIN status_imagem s ON i.status_id = s.idstatus
        LEFT JOIN obra o ON i.obra_id = o.idobra
        WHERE f.funcao_id IN (1, 2, 3, 4, 5, 6, 7, 8, 9) 
          AND (f.status = 'Em aprovação' OR f.status = 'Ajuste' OR f.status = 'Aprovado com ajustes') AND o.idobra = ?
        ORDER BY data_aprovacao DESC";

$stmtAprovacaoObra = $conn->prepare($sqlAprovacaoObra);
if ($stmtAprovacaoObra === false) {
    die('Erro na preparação da consulta (obra): ' . $conn->error);
}

$stmtAprovacaoObra->bind_param("i", $obraId);
$stmtAprovacaoObra->execute();
$resultAprovacaoObra = $stmtAprovacaoObra->get_result();

// Processa os resultados do segundo SELECT
$aprovacaoObra = $resultAprovacaoObra->fetch_assoc(); // Deve retornar uma única linha
$response['aprovacaoObra'] = $aprovacaoObra;

$stmtAprovacaoObra->close();

// Segundo SELECT: Detalhes gerais da obra
$sqlValores = "SELECT 
    COALESCE(p.valor_producao, 0) AS custo_producao,
    COALESCE(c.custo_fixo, 0) AS custo_fixo,
    COALESCE(o.valor_orcamento, 0) AS valor_orcamento,
    COALESCE(o.valor_orcamento, 0) - (COALESCE(p.valor_producao, 0)) AS lucro
FROM (
    SELECT 
        ROUND(SUM(valor), 2) AS valor_producao 
    FROM funcao_imagem f
    JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra = f.imagem_id
    WHERE i.obra_id = ?
) p,
(
    SELECT 
        ROUND(SUM(valor), 2) AS valor_orcamento
    FROM orcamentos_obra
    WHERE obra_id = ?
) o,
(
    SELECT 
        custo_fixo
    FROM custos_fixos_obra
    WHERE obra_id = ?
) c
";


$stmtValores = $conn->prepare($sqlValores);
if ($stmtValores === false) {
    die('Erro na preparação da consulta (obra): ' . $conn->error);
}

$stmtValores->bind_param("iii", $obraId, $obraId, $obraId);
$stmtValores->execute();
$resultValores = $stmtValores->get_result();

// Processa os resultados do segundo SELECT
$valores = $resultValores->fetch_assoc(); // Deve retornar uma única linha
$response['valores'] = $valores;

$stmtValores->close();


$sqlImagens = "SELECT
        ico.idimagens_cliente_obra AS imagem_id,
        ico.imagem_nome,
        ico.is_bonus,
        s.nome_status AS imagem_status,
		su.nome_substatus AS imagem_sub_status,
        su.nome_completo,
        ico.prazo,
        ico.tipo_imagem,
        ico.antecipada,
        ico.status_id,
        ico.substatus_id,
        ico.subtipo_id,
        sti.nome AS subtipo_nome,
        ico.imagem_principal_id,
        principal.imagem_nome AS imagem_principal_nome,
        CASE WHEN ico.imagem_principal_id IS NULL THEN 'principal' ELSE 'secundaria' END AS tipo_relacao_imagem,
        MAX(CASE WHEN fi.funcao_id = 1 THEN c.nome_colaborador END) AS caderno_colaborador,
        MAX(CASE WHEN fi.funcao_id = 1 THEN fi.status END) AS caderno_status,
        MAX(CASE WHEN fi.funcao_id = 8 THEN c.nome_colaborador END) AS filtro_colaborador,
        MAX(CASE WHEN fi.funcao_id = 8 THEN fi.status END) AS filtro_status,
        MAX(CASE WHEN fi.funcao_id = 2 THEN c.nome_colaborador END) AS modelagem_colaborador,
        MAX(CASE WHEN fi.funcao_id = 2 THEN fi.status END) AS modelagem_status,
        MAX(CASE WHEN fi.funcao_id = 3 THEN c.nome_colaborador END) AS composicao_colaborador,
        MAX(CASE WHEN fi.funcao_id = 3 THEN fi.status END) AS composicao_status,
        MAX(CASE WHEN fi.funcao_id = 9 THEN c.nome_colaborador END) AS pre_colaborador,
        MAX(CASE WHEN fi.funcao_id = 9 THEN fi.status END) AS pre_status,
        MAX(CASE WHEN fi.funcao_id = 4 THEN c.nome_colaborador END) AS finalizacao_colaborador,
        MAX(CASE WHEN fi.funcao_id = 4 THEN fi.status END) AS finalizacao_status,
        MAX(CASE WHEN fi.funcao_id = 5 THEN c.nome_colaborador END) AS pos_producao_colaborador,
        MAX(CASE WHEN fi.funcao_id = 5 THEN fi.status END) AS pos_producao_status,
        MAX(CASE WHEN fi.funcao_id = 6 THEN c.nome_colaborador END) AS alteracao_colaborador,
        MAX(CASE WHEN fi.funcao_id = 6 THEN fi.status END) AS alteracao_status,
        MAX(CASE WHEN fi.funcao_id = 7 THEN c.nome_colaborador END) AS planta_colaborador,
        MAX(CASE WHEN fi.funcao_id = 7 THEN fi.status END) AS planta_status,
        (
            SELECT sh2.justificativa
            FROM status_hold sh2
            WHERE sh2.imagem_id = ico.idimagens_cliente_obra
            ORDER BY sh2.id DESC
            LIMIT 1
        ) AS hold_justificativa_recente
    FROM imagens_cliente_obra ico
    LEFT JOIN funcao_imagem fi ON fi.imagem_id = ico.idimagens_cliente_obra
    LEFT JOIN colaborador c ON fi.colaborador_id = c.idcolaborador
    LEFT JOIN status_imagem s ON ico.status_id = s.idstatus
    LEFT JOIN substatus_imagem su ON su.id = ico.substatus_id
    LEFT JOIN subtipo_imagem sti ON sti.id = ico.subtipo_id
    LEFT JOIN imagens_cliente_obra principal ON principal.idimagens_cliente_obra = ico.imagem_principal_id
    WHERE ico.obra_id = ?
    GROUP BY ico.idimagens_cliente_obra
    ORDER BY FIELD(ico.tipo_imagem, 'Fachada', 'Imagem Interna', 'Unidade', 'Imagem Externa', 'Planta Humanizada'), $scopeOrder
";

$stmtImagens = $conn->prepare($sqlImagens);
if ($stmtImagens === false) {
    die('Erro na preparação da consulta (imagens): ' . $conn->error);
}

$stmtImagens->bind_param("i", $obraId);
$stmtImagens->execute();
$resultImagens = $stmtImagens->get_result();

// Processa os resultados do novo SELECT
$imagens = [];
while ($row = $resultImagens->fetch_assoc()) {
    // Mantém a chave legada consumida pelo frontend sem repetir a mesma
    // subconsulta correlacionada para cada imagem.
    $row['descricao'] = $row['hold_justificativa_recente'];
    $imagens[] = $row;
}

// Adiciona flag de par unificado (caderno+filtro) em cada imagem
try {
    $imagemIds = array_column($imagens, 'imagem_id');
    if (!empty($imagemIds)) {
        $placeholders = implode(',', array_fill(0, count($imagemIds), '?'));
        $types = str_repeat('i', count($imagemIds));
        $stmtPar = $conn->prepare("SELECT imagem_id, par_tipo FROM funcao_par_separado WHERE imagem_id IN ($placeholders)");
        if ($stmtPar) {
            $stmtPar->bind_param($types, ...$imagemIds);
            $stmtPar->execute();
            $resPar = $stmtPar->get_result();
            $separados = [];
            while ($rp = $resPar->fetch_assoc()) {
                $separados[$rp['imagem_id']][$rp['par_tipo']] = true;
            }
            $stmtPar->close();
            foreach ($imagens as &$img) {
                $iid = $img['imagem_id'];
                $cfColab     = $img['caderno_colaborador'] ?? null;
                $filtroColab = $img['filtro_colaborador'] ?? null;
                $img['caderno_filtro_unificado'] = (
                    $cfColab && $filtroColab && $cfColab === $filtroColab &&
                    empty($separados[$iid]['caderno_filtro'])
                ) ? 1 : 0;
            }
            unset($img);
        }
    }
} catch (Exception $e) {
    foreach ($imagens as &$img) {
        $img['caderno_filtro_unificado'] = 0;
    }
    unset($img);
}

$response['imagens'] = $imagens;
$unidadesPorImagem = flow_unidade_por_imagens($conn, array_column($imagens, 'imagem_id'));
foreach ($response['imagens'] as &$imageRow) {
    $imageRow['unidades_trabalho'] = $unidadesPorImagem[(int) ($imageRow['imagem_id'] ?? 0)] ?? [];
}
unset($imageRow);

$queueDataset = dashboard_fetch_planned_queue_dataset($conn, $obraId);
$queueByImage = [];
foreach (($queueDataset['groups'] ?? []) as $queueGroup) {
    foreach (($queueGroup['images'] ?? []) as $queueImage) {
        $queueByImage[(int) ($queueImage['imagem_id'] ?? 0)] = $queueImage;
    }
}

// A resposta desta rota é de leitura. Buscamos os checklists em lote, sem
// sincronizar ou escrever uma vez por imagem durante o refresh da tabela.
$checklistsPorImagem = pendencias_operacionais_image_checklists_for_cards(
    $conn,
    array_column($response['imagens'], 'imagem_id')
);

foreach ($response['imagens'] as &$imageRow) {
    $imagemId = (int) ($imageRow['imagem_id'] ?? 0);
    $statusId = (int) ($imageRow['status_id'] ?? 0);

    $queueRow = $queueByImage[$imagemId] ?? null;

    $imageRow['fila_planejada_todo'] = (int) ($queueRow['fila_planejada'] ?? 0);
    $imageRow['fila_execucao_pendente'] = (int) ($queueRow['fila_execucao'] ?? 0);
    $imageRow['fila_total_operacional'] =
        $imageRow['fila_planejada_todo']
        + $imageRow['fila_execucao_pendente'];

    // Funcao_ids planejadas mas sem funcao_imagem criada
    $unlinked = [];

    foreach (($queueRow['planned'] ?? []) as $plannedRow) {
        if (empty($plannedRow['funcao_imagem_id'])) {
            $fid = (int) ($plannedRow['funcao_id'] ?? 0);

            if ($fid > 0) {
                $unlinked[$fid] = true;
            }
        }
    }

    $imageRow['planned_unlinked_funcoes'] = array_keys($unlinked);

    $checklistCard = $checklistsPorImagem[$imagemId] ?? null;
    if ($checklistCard) {
        $imageRow['imagem_checklist_pendente'] = $checklistCard ? 1 : 0;
        $imageRow['imagem_checklist_id'] = $checklistCard['checklist_id'] ?? null;
        $imageRow['imagem_checklist_items'] = $checklistCard['items'] ?? [];
        $imageRow['imagem_checklist_status'] = $checklistCard['status'] ?? null;
        $imageRow['checklist_origem_imagem_id'] = $checklistCard['origem_imagem_id'] ?? $imagemId;
        $imageRow['checklist_origem_imagem_nome'] = $checklistCard['origem_imagem_nome'] ?? $imageRow['imagem_nome'];
    } else {
        $imageRow['imagem_checklist_pendente'] = 0;
        $imageRow['imagem_checklist_id'] = null;
        $imageRow['imagem_checklist_items'] = [];
        $imageRow['imagem_checklist_status'] = null;
        $imageRow['checklist_origem_imagem_id'] = null;
        $imageRow['checklist_origem_imagem_nome'] = null;
    }
}

unset($imageRow);

$response['fila_operacional'] = $queueDataset['summary'] ?? [
    'planning_ready' => false,
    'planned_todo' => 0,
    'execution_pending' => 0,
    'total_backlog' => 0,
    'images_without_planning' => 0,
    'images_without_template' => 0,
];

$stmtImagens->close();


$sqlInfos = "SELECT * from observacao_obra where obra_id = ? ORDER BY ordem ASC;";

$stmtInfos = $conn->prepare($sqlInfos);
if ($stmtInfos === false) {
    die('Erro na preparação da consulta (imagens): ' . $conn->error);
}

$stmtInfos->bind_param("i", $obraId);
$stmtInfos->execute();
$resultInfos = $stmtInfos->get_result();

// Processa os resultados do novo SELECT
$infos = [];
while ($row = $resultInfos->fetch_assoc()) {
    $infos[] = $row;
}
$response['infos'] = $infos;

$stmtInfos->close();

$sqlTotalObra = "SELECT 
    COUNT(*) AS total_funcoes,
    COUNT(CASE WHEN f.status = 'Finalizado' THEN 1 END) AS funcoes_finalizadas,
    ROUND(
        (COUNT(CASE WHEN f.status = 'Finalizado' THEN 1 END) * 100.0) 
        / COUNT(*), 
        2
    ) AS porcentagem_finalizada
FROM 
    funcao fun
LEFT JOIN 
    funcao_imagem f 
    ON fun.idfuncao = f.funcao_id
LEFT JOIN 
    imagens_cliente_obra i 
    ON f.imagem_id = i.idimagens_cliente_obra
WHERE 
    i.obra_id = ?";

$stmtTotalObra = $conn->prepare($sqlTotalObra);
if ($stmtTotalObra === false) {
    die('Erro na preparação da consulta (totalObra): ' . $conn->error);
}

$stmtTotalObra->bind_param("i", $obraId);
$stmtTotalObra->execute();
$resultTotalObra = $stmtTotalObra->get_result();

// Processa os resultados do novo SELECT
$totalObra = [];
while ($row = $resultTotalObra->fetch_assoc()) {
    $totalObra[] = $row;
}
$response['totalObra'] = $totalObra;

$stmtTotalObra->close();

$sqlBriefing = "SELECT 
    *
    FROM briefing
WHERE 
    briefing.obra_id = ?";

$stmtBriefing = $conn->prepare($sqlBriefing);
if ($stmtBriefing === false) {
    die('Erro na preparação da consulta (imagens): ' . $conn->error);
}

$stmtBriefing->bind_param("i", $obraId);
$stmtBriefing->execute();
$resultBriefing = $stmtBriefing->get_result();

// Processa os resultados do novo SELECT
$briefing = [];
while ($row = $resultBriefing->fetch_assoc()) {
    $briefing[] = $row;
}
$response['briefing'] = $briefing;

$stmtBriefing->close();

$sqlPrazos = "SELECT 
    GROUP_CONCAT(i.idimagens_cliente_obra) AS idImagens, 
    COUNT(i.idimagens_cliente_obra) AS totalImagens, -- Adiciona contagem
    s.nome_status, 
    i.prazo
FROM imagens_cliente_obra i 
JOIN status_imagem s ON i.status_id = s.idstatus 
WHERE i.obra_id = ?
GROUP BY s.nome_status, i.prazo;

";

$stmtPrazos = $conn->prepare($sqlPrazos);
if ($stmtPrazos === false) {
    die('Erro na preparação da consulta (imagens): ' . $conn->error);
}


$stmtPrazos->bind_param("i", $obraId);
$stmtPrazos->execute();
$resultPrazos = $stmtPrazos->get_result();

// Processa os resultados do novo SELECT
$prazos = [];
while ($row = $resultPrazos->fetch_assoc()) {
    $row['idImagens'] = $row['idImagens'] ? explode(',', $row['idImagens']) : [];
    $row['totalImagens'] = (int) $row['totalImagens']; // Converte para número
    $prazos[] = $row;
}
$response['prazos'] = $prazos;


$stmtPrazos->close();

// $sqlAlteracao = "SELECT COUNT(*) AS total_revisoes
// FROM alteracoes a
// JOIN imagens_cliente_obra i ON a.imagem_id = i.idimagens_cliente_obra
// WHERE i.obra_id = ?;";

// $stmtAlts = $conn->prepare($sqlAlteracao);
// if ($stmtAlts === false) {
//     die('Erro na preparação da consulta (imagens): ' . $conn->error);
// }

// $stmtAlts->bind_param("i", $obraId);
// $stmtAlts->execute();
// $resultAlts = $stmtAlts->get_result();

// // Processa os resultados do SELECT
// $row = $resultAlts->fetch_assoc();
// $response['alt'] = $row['total_revisoes'];  // Atribui o valor diretamente


// $stmtAlts->close();



$sqlRecebimento = "SELECT 
        tipo_imagem,
        GROUP_CONCAT(DISTINCT recebimento_arquivos ORDER BY recebimento_arquivos ASC SEPARATOR ', ') AS datas_recebimento
    FROM 
        imagens_cliente_obra
    WHERE 
        obra_id = ?
    GROUP BY 
        tipo_imagem;
";

$stmtRecebimento = $conn->prepare($sqlRecebimento);
if ($stmtRecebimento === false) {
    die('Erro na preparação da consulta (recebimento): ' . $conn->error);
}

$stmtRecebimento->bind_param("i", $obraId);
$stmtRecebimento->execute();
$resultRecebimento = $stmtRecebimento->get_result();

// Processa os resultados
$recebimentos = [];
while ($row = $resultRecebimento->fetch_assoc()) {
    $recebimentos[] = $row;
}
$response['recebimentos'] = $recebimentos;

$stmtRecebimento->close();

$sqlEventos = "SELECT e.*, c.nome_colaborador AS nome_responsavel FROM eventos_obra e JOIN colaborador c ON e.responsavel_id = c.idcolaborador 
    WHERE e.obra_id = ? ORDER BY e.data_evento DESC;";
$stmtEventos = $conn->prepare($sqlEventos);
if ($stmtEventos === false) {
    die('Erro na preparação da consulta (eventos): ' . $conn->error);
}
$stmtEventos->bind_param("i", $obraId);
$stmtEventos->execute();
$resultEventos = $stmtEventos->get_result();

// Processa os resultados
$eventos = [];
while ($row = $resultEventos->fetch_assoc()) {
    $eventos[] = $row;
}
$response['eventos'] = $eventos;

$stmtEventos->close();
// Retorna o resultado como JSON
echo json_encode($response);

$conn->close();
