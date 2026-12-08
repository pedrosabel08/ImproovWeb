<?php
header('Content-Type: application/json');


require_once __DIR__ . '/../conexao.php';
require_once __DIR__ . '/image_dependency_helpers.php';
require_once __DIR__ . '/../helpers/pendencias_operacionais_helper.php';
require_once __DIR__ . '/image_import_helpers.php';
require_once __DIR__ . '/onboarding_commercial_helpers.php';
require_once __DIR__ . '/../helpers/obra_itens_helper.php';

// Verify DB connection (match pattern used in saveImages.php)
if (!isset($conn) || !$conn) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Sem conexão com o banco de dados.']);
    exit;
}

// Read JSON payload
$raw = file_get_contents('php://input');
$data = json_decode($raw, true);

if (json_last_error() !== JSON_ERROR_NONE) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'JSON inválido: ' . json_last_error_msg()]);
    exit;
}

// Validate required fields
$clienteId = isset($data['opcaoCliente']) ? (int)$data['opcaoCliente'] : 0;
$obraId = isset($data['opcaoObra']) ? (int)$data['opcaoObra'] : 0;
$imagem = isset($data['imagem']) ? trim($data['imagem']) : '';
$externalValue = trim((string)($data['valor'] ?? ''));
$taxPercent = trim((string)($data['imposto'] ?? ''));
$recebimento_arquivos = $data['arquivo'] ?? null;
$data_inicio = $data['data_inicio'] ?? null;
$prazo = $data['prazo'] ?? null;
$tipo_imagem = $data['tipo'] ?? null;
$antecipada = (isset($data['antecipada']) && ($data['antecipada'] == '1' || $data['antecipada'] === 1)) ? 1 : 0;
$isBonus = !empty($data['is_bonus']) ? 1 : 0;
$animacao = (isset($data['animacao']) && ($data['animacao'] == '1' || $data['animacao'] === 1)) ? 1 : 0;
$clima = $data['clima'] ?? '';
$imagemPrincipalId = dashboard_normalize_principal_id($data['imagem_principal_id'] ?? null);

// Provide default for dias_trabalhados required by DB
$dias_trabalhados = 0;

if ($clienteId <= 0 || $obraId <= 0) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Cliente e obra são necessários e devem ser inteiros.']);
    exit;
}

// Normalize date fields: accept only YYYY-MM-DD, otherwise NULL
$dateFields = ['recebimento_arquivos' => &$recebimento_arquivos, 'data_inicio' => &$data_inicio, 'prazo' => &$prazo];
foreach ($dateFields as $k => &$val) {
    if ($val === '' || $val === null) {
        $val = null;
    } else {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $val)) {
            $val = null;
        }
    }
}
unset($val);

// Ensure clima is not null (table may require NOT NULL)
if ($clima === null) $clima = '';

$conn->begin_transaction();

try {
    $obraStmt = $conn->prepare('SELECT idobra, nomenclatura, nome_obra FROM obra WHERE idobra=? AND cliente=? FOR UPDATE');
    $obraStmt->bind_param('ii', $obraId, $clienteId);
    $obraStmt->execute();
    $obra = $obraStmt->get_result()->fetch_assoc();
    $obraStmt->close();
    if (!$obra) throw new InvalidArgumentException('Projeto não encontrado ou cliente incompatível.');
    if ($externalValue === '') throw new InvalidArgumentException('Informe o valor cobrado do cliente para esta imagem.');
    custos_decimal($externalValue);
    if ($taxPercent === '') throw new InvalidArgumentException('Informe o percentual de imposto; use 0 quando não houver imposto.');
    $taxPercent = custos_decimal($taxPercent);
    if ((float)$taxPercent > 100) throw new InvalidArgumentException('O imposto deve estar entre 0 e 100.');
    $imageCode = trim((string)($obra['nomenclatura'] ?? '')) ?: trim((string)($obra['nome_obra'] ?? ''));
    $imagem = dashboard_format_image_name($imagem, $imageCode, dashboard_next_image_sequence($conn, $obraId));
} catch (Throwable $error) {
    $conn->rollback();
    http_response_code(422);
    echo json_encode(['success' => false, 'message' => $error->getMessage()]);
    exit;
}

// Prepare safe INSERT using binded parameters (types mirror saveImages.php)
$sql = "INSERT INTO imagens_cliente_obra (cliente_id, obra_id, imagem_nome, recebimento_arquivos, data_inicio, prazo, tipo_imagem, antecipada, animacao, clima, dias_trabalhados, is_bonus)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

$stmt = $conn->prepare($sql);
if (!$stmt) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Erro ao preparar consulta: ' . $conn->error]);
    exit;
}

// Bind types: i i s s s s s i i s i => "iisssssiisi"
if (!$stmt->bind_param('iisssssiisii', $clienteId, $obraId, $imagem, $recebimento_arquivos, $data_inicio, $prazo, $tipo_imagem, $antecipada, $animacao, $clima, $dias_trabalhados, $isBonus)) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Falha ao bind_param: ' . $stmt->error]);
    exit;
}

if (!$stmt->execute()) {
    $conn->rollback();
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Erro ao inserir imagem: ' . $stmt->error]);
    $stmt->close();
    $conn->close();
    exit;
}

$lastId = (int) ($stmt->insert_id ?? $conn->insert_id ?? 0);
$relation = dashboard_apply_image_principal($conn, $lastId, $imagemPrincipalId);
$plannedInserted = (int) (($relation['inserted'] ?? 0));

if (!$relation['success']) {
    $conn->rollback();
    $stmt->close();
    $conn->close();
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Imagem criada, mas o vínculo/processamento falhou: ' . (string) ($relation['message'] ?? $relation['reason'] ?? 'erro desconhecido'),
    ]);
    exit;
}

pendencias_operacionais_sync_image_checklist($conn, $lastId);
try {
    obra_item_save($conn, $obraId, [
        'categoria' => 'Imagem', 'tipo_item' => 'IMAGEM', 'descricao' => $imagem,
        'origem' => 'EXTRA', 'imagem_id' => $lastId, 'receita' => $externalValue,
        'modelo_custo' => 'TAREFAS',
    ], isset($_SESSION['idcolaborador']) ? (int)$_SESSION['idcolaborador'] : null);
    dashboard_onboarding_save_image_commercial($conn, $obraId, [[
        'imagem_id' => $lastId,
        'entry' => ['valor' => $externalValue, 'imposto' => $taxPercent, 'numero_contrato' => ''],
    ]]);
} catch (Throwable $error) {
    $conn->rollback();
    http_response_code(422);
    echo json_encode(['success' => false, 'message' => $error->getMessage()]);
    $stmt->close();
    $conn->close();
    exit;
}

$conn->commit();
$stmt->close();
$conn->close();

echo json_encode([
    'success' => true,
    'message' => 'Imagem cadastrada com sucesso!',
    'insert_id' => $lastId,
    'imagem_principal_id' => $imagemPrincipalId,
    'planned_functions_created' => $plannedInserted,
]);
