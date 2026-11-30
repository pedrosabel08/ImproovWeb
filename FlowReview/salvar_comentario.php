<?php
require_once __DIR__ . '/../config/session_bootstrap.php';
require_once __DIR__ . '/../conexao.php';
require_once __DIR__ . '/approval_media_schema.php';
require_once __DIR__ . '/ws_notify.php';
require_once __DIR__ . '/../helpers/flow_angulo_contexto.php';

function tableHasColumn(mysqli $conn, string $table, string $column): bool
{
    $sql = "SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1";
    $stmt = $conn->prepare($sql);
    $stmt->bind_param('ss', $table, $column);
    $stmt->execute();
    $res = $stmt->get_result();
    return ($res && $res->num_rows > 0);
}

function ensurePdfCommentColumns(mysqli $conn): void
{
    // comentários em PDF: amarrados a arquivo_log
    if (!tableHasColumn($conn, 'comentarios_imagem', 'arquivo_log_id')) {
        @$conn->query("ALTER TABLE comentarios_imagem ADD COLUMN arquivo_log_id INT NULL");
    }
    if (!tableHasColumn($conn, 'comentarios_imagem', 'pagina')) {
        @$conn->query("ALTER TABLE comentarios_imagem ADD COLUMN pagina INT NULL");
    }
}

function ensureShapeColumns(mysqli $conn): void
{
    // coordenadas finais para formas geométricas (rect/circle)
    if (!tableHasColumn($conn, 'comentarios_imagem', 'x2')) {
        @$conn->query("ALTER TABLE comentarios_imagem ADD COLUMN x2 DOUBLE NULL");
    }
    if (!tableHasColumn($conn, 'comentarios_imagem', 'y2')) {
        @$conn->query("ALTER TABLE comentarios_imagem ADD COLUMN y2 DOUBLE NULL");
    }
    // caminho SVG para freehand
    if (!tableHasColumn($conn, 'comentarios_imagem', 'path_data')) {
        @$conn->query("ALTER TABLE comentarios_imagem ADD COLUMN path_data LONGTEXT NULL");
    }
    // cor do desenho
    if (!tableHasColumn($conn, 'comentarios_imagem', 'cor')) {
        @$conn->query("ALTER TABLE comentarios_imagem ADD COLUMN cor VARCHAR(20) NULL");
    }
}

// Agora os dados vêm de $_POST e $_FILES
$ap_imagem_id = (isset($_POST['ap_imagem_id']) && $_POST['ap_imagem_id'] !== '') ? intval($_POST['ap_imagem_id']) : null;
flow_angulo_guard_review_media($conn,(int)$ap_imagem_id,true);
$arquivo_log_id = (isset($_POST['arquivo_log_id']) && $_POST['arquivo_log_id'] !== '') ? intval($_POST['arquivo_log_id']) : null;
$pagina = (isset($_POST['pagina']) && $_POST['pagina'] !== '') ? intval($_POST['pagina']) : 1;

$x = (isset($_POST['x']) && $_POST['x'] !== '') ? floatval($_POST['x']) : null;
$y = (isset($_POST['y']) && $_POST['y'] !== '') ? floatval($_POST['y']) : null;
$video_time_ms = (isset($_POST['video_time_ms']) && $_POST['video_time_ms'] !== '') ? max(0, intval($_POST['video_time_ms'])) : null;
$x2 = (isset($_POST['x2']) && $_POST['x2'] !== '') ? floatval($_POST['x2']) : null;
$y2 = (isset($_POST['y2']) && $_POST['y2'] !== '') ? floatval($_POST['y2']) : null;
$texto = $_POST['texto'] ?? '';
$responsavel = $_SESSION['idcolaborador'];
// tipo do comentário: 'ponto', 'rect', 'circle' ou 'freehand' (default 'ponto')
$tipo = isset($_POST['tipo']) && in_array($_POST['tipo'], ['ponto', 'rect', 'circle', 'freehand']) ? $_POST['tipo'] : 'ponto';
$path_data = (isset($_POST['path_data']) && $_POST['path_data'] !== '') ? $_POST['path_data'] : null;
$cor = (isset($_POST['cor']) && preg_match('/^#[0-9a-fA-F]{6}$/', $_POST['cor'])) ? $_POST['cor'] : '#f59e0b';

// Garante colunas de forma geométrica
ensureShapeColumns($conn);
fr_approval_media_ensure_schema($conn);

if (!$ap_imagem_id && !$arquivo_log_id) {
    http_response_code(400);
    header('Content-Type: application/json');
    echo json_encode(['sucesso' => false, 'erro' => 'Informe ap_imagem_id (JPG) ou arquivo_log_id (PDF).']);
    exit;
}

if ($arquivo_log_id) {
    ensurePdfCommentColumns($conn);

    if (!tableHasColumn($conn, 'comentarios_imagem', 'arquivo_log_id') || !tableHasColumn($conn, 'comentarios_imagem', 'pagina')) {
        http_response_code(500);
        header('Content-Type: application/json');
        echo json_encode([
            'sucesso' => false,
            'erro' => 'Banco sem colunas para comentário em PDF (arquivo_log_id/pagina). Rode um ALTER TABLE em comentarios_imagem.'
        ]);
        exit;
    }
}

// Processar imagem (se enviada) — sempre envia para o VPS via SFTP
$imagem_path = null;
if (isset($_FILES['imagem']) && $_FILES['imagem']['error'] === UPLOAD_ERR_OK) {
    require_once __DIR__ . '/upload_comentario_vps.php';
    try {
        $imagem_path = uploadComentarioVps($_FILES['imagem']);
    } catch (RuntimeException $e) {
        http_response_code(500);
        header('Content-Type: application/json');
        echo json_encode(['sucesso' => false, 'erro' => 'Falha ao enviar imagem para o VPS: ' . $e->getMessage()]);
        exit;
    }
}

// 1. Buscar o número do comentário
if ($arquivo_log_id) {
    // numeração por documento PDF
    $stmt = $conn->prepare('SELECT IFNULL(MAX(numero_comentario), 0) + 1 AS proximo_numero FROM comentarios_imagem WHERE arquivo_log_id = ?');
    $stmt->bind_param('i', $arquivo_log_id);
} else {
    $stmt = $conn->prepare('SELECT IFNULL(MAX(numero_comentario), 0) + 1 AS proximo_numero FROM comentarios_imagem WHERE ap_imagem_id = ?');
    $stmt->bind_param('i', $ap_imagem_id);
}
$stmt->execute();
$result = $stmt->get_result();
$numero_comentario = $result->fetch_assoc()['proximo_numero'];

// 2. Inserir comentário
if ($arquivo_log_id) {
    $stmt = $conn->prepare(
        "INSERT INTO comentarios_imagem (arquivo_log_id, pagina, numero_comentario, x, y, video_time_ms, x2, y2, texto, imagem, tipo, responsavel_id, path_data, cor, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())"
    );
    $stmt->bind_param('iiiddiddsssiss', $arquivo_log_id, $pagina, $numero_comentario, $x, $y, $video_time_ms, $x2, $y2, $texto, $imagem_path, $tipo, $responsavel, $path_data, $cor);
    $stmt->execute();
} else {
    $stmt = $conn->prepare(
        "INSERT INTO comentarios_imagem (ap_imagem_id, numero_comentario, x, y, video_time_ms, x2, y2, texto, imagem, tipo, responsavel_id, path_data, cor, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())"
    );
    $stmt->bind_param('iiddiddsssiss', $ap_imagem_id, $numero_comentario, $x, $y, $video_time_ms, $x2, $y2, $texto, $imagem_path, $tipo, $responsavel, $path_data, $cor);
    $stmt->execute();
}

$comentario_id = $conn->insert_id; // ID do comentário recém-inserido

// 3. Procurar por menções (@Nome)
// Recebe os IDs mencionados do front-end
$mencionados = json_decode($_POST['mencionados'] ?? '[]', true);
if (!is_array($mencionados)) {
    $mencionados = [];
}

if (!empty($mencionados)) {
    $stmtInsert = $conn->prepare("INSERT INTO mencoes (comentario_id, mencionado_id) VALUES (?, ?)");
    $mencaoIdsFlowConnect = [];

    foreach ($mencionados as $mencionado_id) {
        $mencionado_id = intval($mencionado_id);
        $stmtInsert->bind_param("ii", $comentario_id, $mencionado_id);
        $stmtInsert->execute();
        if ($mencionado_id > 0 && !isset($mencaoIdsFlowConnect[$mencionado_id])) {
            $mencaoIdsFlowConnect[$mencionado_id] = (int)$conn->insert_id;
        }
    }

    $stmtInsert->close();

    // Slack DM para cada mencionado
    require_once __DIR__ . '/mencao_slack_helper.php';
    $ctxMencao = null;
    if ($ap_imagem_id) {
        $stmtCtx = $conn->prepare(
            "SELECT COALESCE(fun.nome_funcao, funa.nome_funcao) AS nome_funcao, ico.imagem_nome, o.nome_obra,
                    fi.idfuncao_imagem, fa.id AS funcao_animacao_id,
                    COALESCE(fi.funcao_id, fa.funcao_id) AS funcao_id,
                    ico.idimagens_cliente_obra AS imagem_id, o.idobra AS obra_id
             FROM historico_aprovacoes_imagens hai
             LEFT JOIN funcao_imagem fi ON fi.idfuncao_imagem = hai.funcao_imagem_id
             LEFT JOIN funcao fun ON fun.idfuncao = fi.funcao_id
             LEFT JOIN funcao_animacao fa ON fa.id = hai.funcao_animacao_id
             LEFT JOIN funcao funa ON funa.idfuncao = fa.funcao_id
             LEFT JOIN animacao a ON a.idanimacao = fa.animacao_id
             INNER JOIN imagens_cliente_obra ico ON ico.idimagens_cliente_obra = COALESCE(fi.imagem_id, a.imagem_id)
             INNER JOIN obra o ON o.idobra = ico.obra_id
             WHERE hai.id = ? LIMIT 1"
        );
        $stmtCtx->bind_param('i', $ap_imagem_id);
        $stmtCtx->execute();
        $ctxMencao = $stmtCtx->get_result()->fetch_assoc();
        $stmtCtx->close();
    }
    $slackLog = enviarSlackMencoes(
        $conn,
        $mencionados,
        $_SESSION['nome_usuario'] ?? 'Alguém',
        $ctxMencao['nome_funcao'] ?? '',
        $ctxMencao['imagem_nome'] ?? '',
        $ctxMencao['nome_obra'] ?? '',
        $responsavel,
        [
            'comentario_id' => (int)$comentario_id,
            'resposta_id' => null,
            'mencao_ids' => $mencaoIdsFlowConnect,
            'comentario' => (string)$texto,
            'funcao_imagem_id' => isset($ctxMencao['idfuncao_imagem']) ? (int)$ctxMencao['idfuncao_imagem'] : null,
            'funcao_animacao_id' => isset($ctxMencao['funcao_animacao_id']) ? (int)$ctxMencao['funcao_animacao_id'] : null,
            'funcao_id' => isset($ctxMencao['funcao_id']) ? (int)$ctxMencao['funcao_id'] : null,
            'imagem_id' => isset($ctxMencao['imagem_id']) ? (int)$ctxMencao['imagem_id'] : null,
            'obra_id' => isset($ctxMencao['obra_id']) ? (int)$ctxMencao['obra_id'] : null,
        ]
    );
}

$response = [
    'sucesso' => true,
    'comentario_id' => $comentario_id,
    'mencionados' => $mencionados,
    'imagem' => $imagem_path,
    'slack_mencoes' => $slackLog ?? null,
];

notifyFlowReviewUpdate($conn, 'comment.created', [
    'comentario_id' => (int) $comentario_id,
    'historico_id' => $ap_imagem_id ? (int) $ap_imagem_id : null,
    'arquivo_log_id' => $arquivo_log_id ? (int) $arquivo_log_id : null,
    'pagina' => $arquivo_log_id ? (int) $pagina : null,
]);

header('Content-Type: application/json');
echo json_encode($response);
