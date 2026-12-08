<?php
// Temporariamente habilita exibição de erros para diagnosticar 500
ini_set('display_errors', 1);
ini_set('display_startup_errors', 1);
error_reporting(E_ALL);

header('Content-Type: application/json');

require_once __DIR__ . '/../conexao.php';
require_once __DIR__ . '/image_dependency_helpers.php';
require_once __DIR__ . '/../helpers/pendencias_operacionais_helper.php';

// Verifica conexão
if (!isset($conn) || !$conn) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Sem conexão com o banco de dados.']);
    exit;
}

// Lê os dados enviados pelo JavaScript
$raw = file_get_contents("php://input");
$data = json_decode($raw, true);

if (json_last_error() !== JSON_ERROR_NONE) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'JSON inválido: ' . json_last_error_msg(), 'raw' => $raw]);
    exit;
}

if (!$data || !is_array($data)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Nenhum dado recebido ou formato inválido.']);
    exit;
}

// Prepara a consulta SQL para atualizar as informações
$sql = "UPDATE imagens_cliente_obra 
    SET recebimento_arquivos = ?, 
        data_inicio = ?, 
        prazo = ?, 
        imagem_nome = ?, 
        tipo_imagem = ?,
        antecipada = ?,
        animacao = ?,
        clima = ?,
        subtipo_id = ?,
        is_bonus = COALESCE(?, is_bonus)
    WHERE idimagens_cliente_obra = ?";

$stmt = $conn->prepare($sql);
if (!$stmt) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Erro ao preparar a consulta SQL.', 'error' => $conn->error]);
    exit;
}

// Itera pelos dados e executa as atualizações
$success = true;
$errors = [];
foreach ($data as $idx => $image) {
    // Uma alteração isolada de classificação não executa sincronizações operacionais.
    if (isset($image['idimagem']) && array_key_exists('is_bonus', $image) && count($image) === 2) {
        $bonusId = (int) $image['idimagem'];
        $bonusValue = !empty($image['is_bonus']) ? 1 : 0;
        if ($bonusId <= 0) {
            $success = false;
            $errors[] = "item $idx: idimagem inválido";
            continue;
        }
        $bonusStmt = $conn->prepare('UPDATE imagens_cliente_obra SET is_bonus = ? WHERE idimagens_cliente_obra = ?');
        if (!$bonusStmt) {
            $success = false;
            $errors[] = "item $idx: falha ao preparar classificação";
            continue;
        }
        $bonusStmt->bind_param('ii', $bonusValue, $bonusId);
        if (!$bonusStmt->execute()) {
            $success = false;
            $errors[] = "item $idx: falha ao atualizar classificação";
        }
        $bonusStmt->close();
        continue;
    }
    // Valida campos e aplica valores padrão
    $recebimento_arquivos = isset($image['recebimento_arquivos']) ? $image['recebimento_arquivos'] : null;
    $data_inicio = isset($image['data_inicio']) ? $image['data_inicio'] : null;
    $prazo = isset($image['prazo']) ? $image['prazo'] : null;
    $imagem_nome = isset($image['imagem_nome']) ? $image['imagem_nome'] : null;
    $tipo_imagem = isset($image['tipo_imagem']) ? $image['tipo_imagem'] : null;
    $antecipada = (isset($image['antecipada']) && ($image['antecipada'] == '1' || $image['antecipada'] === 1)) ? 1 : 0;
    $animacao = (isset($image['animacao']) && ($image['animacao'] == '1' || $image['animacao'] === 1)) ? 1 : 0;
    $clima = isset($image['clima']) ? $image['clima'] : null;
    $subtipo_id = (isset($image['subtipo_id']) && $image['subtipo_id'] !== '' && $image['subtipo_id'] !== null) ? (int)$image['subtipo_id'] : null;
    $is_bonus = array_key_exists('is_bonus', $image) ? (!empty($image['is_bonus']) ? 1 : 0) : null;
    $has_imagem_principal_id = array_key_exists('imagem_principal_id', $image);
    $imagem_principal_id = dashboard_normalize_principal_id($image['imagem_principal_id'] ?? null);
    $idimagem = isset($image['idimagem']) ? (int)$image['idimagem'] : 0;

    if ($idimagem <= 0) {
        $errors[] = "item $idx: idimagem inválido";
        $success = false;
        continue;
    }

    // Normaliza valores de data: MySQL em modos estritos não aceita string vazia para DATE
    $dateFields = ['recebimento_arquivos' => &$recebimento_arquivos, 'data_inicio' => &$data_inicio, 'prazo' => &$prazo];
    foreach ($dateFields as $key => &$val) {
        if ($val === '' || $val === null) {
            $val = null; // força NULL para o campo DATE
        } else {
            // aceita apenas formato YYYY-MM-DD, caso contrário força NULL
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $val)) {
                $val = null;
            }
        }
    }
    unset($val);

    // `clima` é NOT NULL na tabela; evita passar NULL
    if ($clima === null) $clima = '';

    // Tipos: recebimento_arquivos(s or null), data_inicio(s or null), prazo(s or null), imagem_nome(s), tipo_imagem(s), antecipada(i), animacao(i), clima(s), subtipo_id(i or null), idimagem(i)
    if (!$stmt->bind_param("sssssiisiii", $recebimento_arquivos, $data_inicio, $prazo, $imagem_nome, $tipo_imagem, $antecipada, $animacao, $clima, $subtipo_id, $is_bonus, $idimagem)) {
        $errors[] = "bind_param falhou no item $idx: " . $stmt->error;
        $success = false;
        continue;
    }

    $conn->begin_transaction();

    if (!$stmt->execute()) {
        $conn->rollback();
        $errors[] = "execute falhou no item $idx (id $idimagem): " . $stmt->error;
        $success = false;
        continue;
    }

    $relation = $has_imagem_principal_id
        ? dashboard_apply_image_principal($conn, $idimagem, $imagem_principal_id)
        : dashboard_insert_planned_functions_for_image($conn, $idimagem, (string) $tipo_imagem);
    if (!$relation['success']) {
        $conn->rollback();
        $errors[] = "vínculo/processamento falhou no item $idx (id $idimagem): " . (string) ($relation['message'] ?? $relation['reason'] ?? 'erro desconhecido');
        $success = false;
        continue;
    }

    $financeStmt = $conn->prepare('UPDATE obra_item_financeiro SET descricao=? WHERE imagem_id=?');
    if (!$financeStmt) {
        $conn->rollback();
        $errors[] = "atualização financeira falhou no item $idx (id $idimagem): " . $conn->error;
        $success = false;
        continue;
    }
    $financeStmt->bind_param('si', $imagem_nome, $idimagem);
    if (!$financeStmt->execute()) {
        $financeError = $financeStmt->error;
        $financeStmt->close();
        $conn->rollback();
        $errors[] = "atualização financeira falhou no item $idx (id $idimagem): " . $financeError;
        $success = false;
        continue;
    }
    $financeStmt->close();

    pendencias_operacionais_sync_image_checklist($conn, $idimagem);

    $conn->commit();
}

// Fecha a consulta e a conexão
$stmt->close();
$conn->close();

if ($success) {
    echo json_encode(['success' => true, 'message' => 'Alterações salvas com sucesso!']);
} else {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Erro ao salvar alterações.', 'errors' => $errors]);
}
