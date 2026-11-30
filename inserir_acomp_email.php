<?php
header('Content-Type: application/json');

require __DIR__ . '/conexao.php';

if ($conn->connect_error) {
    echo json_encode(['status' => 'error', 'message' => 'Falha na conexão com o banco de dados']);
    exit();
}
$conn->set_charset('utf8mb4');

$data = json_decode(file_get_contents('php://input'), true);

if (!isset($data['obraAcomp']) || !isset($data['colab_id']) || !isset($data['assunto']) || !isset($data['date'])) {
    echo json_encode(['status' => 'error', 'message' => 'Dados insuficientes']);
    exit();
}

require_once __DIR__ . '/helpers/acompanhamento_data.php';
$data['date'] = acompanhamento_data_com_hora($data['date']);
$stmt = $conn->prepare("INSERT INTO acompanhamento_email (obra_id, colaborador_id, assunto, data) VALUES (?, ?, ?, ?)");

$stmt->bind_param('iiss', $data['obraAcomp'], $data['colab_id'], $data['assunto'], $data['date']);

if ($stmt->execute()) {
    echo json_encode(['status' => 'success', 'message' => 'Acompanhamento inserido com sucesso']);
} else {
    echo json_encode(['status' => 'error', 'message' => 'Erro ao inserir acompanhamento: ' . $stmt->error]);
}

$stmt->close();
$conn->close();
