<?php

require __DIR__ . '/../conexao.php';

if ($conn->connect_error) {
    die("Falha na conexão: " . $conn->connect_error);
}

$conn->set_charset('utf8mb4');

$sql = "SELECT o.nome_obra, c.nome_colaborador, CASE WHEN a.data_horario_conhecido = 0 THEN DATE_FORMAT(a.data, '%Y-%m-%d') ELSE CAST(a.data AS CHAR) END AS data, assunto FROM acompanhamento_email a
        INNER JOIN obra o on o.idobra = a.obra_id
        INNER JOIN colaborador c on c.idcolaborador = a.colaborador_id
        ORDER BY a.data desc";

$result = $conn->query($sql);

$data = array();
if ($result->num_rows > 0) {
    while ($row = $result->fetch_assoc()) {
        $data[] = $row;
    }
}

echo json_encode($data);
