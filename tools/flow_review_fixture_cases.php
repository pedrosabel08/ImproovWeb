<?php
if (PHP_SAPI !== 'cli') exit;
$c = new mysqli('127.0.0.1', 'root', '', 'flow_review_fixture', 13317);
$c->set_charset('utf8mb4');
$c->query('SET FOREIGN_KEY_CHECKS=0');
foreach (['historico_aprovacoes', 'historico_aprovacoes_imagens', 'funcao_animacao'] as $table) $c->query('DELETE FROM `' . $table . '` WHERE id BETWEEN 990001 AND 990012');
$c->query('DELETE FROM animacao WHERE idanimacao=990001');
function fixture_clone(mysqli $c, string $table, string $key, array $changes): void
{
    $row = $c->query('SELECT * FROM `' . $table . '` LIMIT 1')->fetch_assoc();
    if (!$row) throw new RuntimeException('Missing template: ' . $table);
    $row = array_replace($row, $changes);
    $columns = implode(',', array_map(fn($x) => '`' . $x . '`', array_keys($row)));
    $values = implode(',', array_map(fn($x) => $x === null ? 'NULL' : "'" . $c->real_escape_string((string)$x) . "'", array_values($row)));
    $c->query('INSERT INTO `' . $table . '` (' . $columns . ') VALUES (' . $values . ')');
}
$image = $c->query("SELECT i.idimagens_cliente_obra,i.obra_id FROM imagens_cliente_obra i JOIN obra o ON o.idobra=i.obra_id JOIN funcao_imagem f ON f.imagem_id=i.idimagens_cliente_obra WHERE o.status_obra=0 AND i.substatus_id<>7 AND f.colaborador_id=14 LIMIT 1")->fetch_assoc();
fixture_clone($c, 'animacao', 'idanimacao', ['idanimacao' => 990001, 'imagem_id' => $image['idimagens_cliente_obra'], 'obra_id' => $image['obra_id']]);
foreach ([990001 => [5, 'Em aprovação'], 990002 => [4, 'Ajuste'], 990003 => [6, 'Aguardando Direção']] as $id => [$function, $status]) {
    fixture_clone($c, 'funcao_animacao', 'id', ['id' => $id, 'animacao_id' => 990001, 'funcao_id' => $function, 'status' => $status, 'colaborador_id' => 14]);
    fixture_clone($c, 'historico_aprovacoes', 'id', ['id' => $id, 'funcao_imagem_id' => null, 'funcao_animacao_id' => $id, 'status_novo' => $status, 'data_aprovacao' => '2026-12-07 09:00:00']);
    fixture_clone($c, 'historico_aprovacoes_imagens', 'id', ['id' => $id, 'funcao_imagem_id' => null, 'funcao_animacao_id' => $id, 'imagem' => 'fixture/video.mp4', 'poster_path' => 'fixture/poster.jpg', 'data_envio' => '2026-12-07 09:00:00']);
}
fixture_clone($c, 'historico_aprovacoes', 'id', ['id' => 990010, 'funcao_imagem_id' => null, 'funcao_animacao_id' => 990001, 'status_novo' => 'Aguardando Direção', 'data_aprovacao' => '2026-12-07 08:00:00']);
$task = $c->query("SELECT f.idfuncao_imagem FROM funcao_imagem f JOIN imagens_cliente_obra i ON i.idimagens_cliente_obra=f.imagem_id JOIN obra o ON o.idobra=i.obra_id WHERE f.funcao_id=5 AND o.status_obra=0 AND i.substatus_id<>7 LIMIT 1")->fetch_assoc();
foreach ([990011 => ['Em aprovação', '09:00:00'], 990012 => ['Aguardando Direção', '08:00:00']] as $id => [$status, $time]) fixture_clone($c, 'historico_aprovacoes', 'id', ['id' => $id, 'funcao_imagem_id' => $task['idfuncao_imagem'], 'funcao_animacao_id' => null, 'status_novo' => $status, 'data_aprovacao' => '2026-12-07 ' . $time]);
echo "Added 3 animation scenarios and histories with ID/chronological order divergence to local fixture only.\n";
