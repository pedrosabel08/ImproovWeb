<?php
// Executar somente contra servidor local e isolado iniciado para o teste.
if (PHP_SAPI !== 'cli') exit(1);
if (getenv('FLOW_TEST_EXCECAO_ISOLADO') !== '1') throw new RuntimeException('Teste requer servidor temporário isolado na porta 3344.');
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$db = new mysqli('127.0.0.1', 'root', '', '', 3344);
$db->query('CREATE DATABASE excecao_test CHARACTER SET utf8mb4');
$db->select_db('excecao_test');
$db->query('CREATE TABLE historico_aprovacoes (id INT PRIMARY KEY, funcao_imagem_id INT, status_novo VARCHAR(50)) ENGINE=InnoDB');
$db->query('CREATE TABLE colaborador (idcolaborador INT PRIMARY KEY, nome_colaborador VARCHAR(100)) ENGINE=InnoDB');
$db->query(file_get_contents(__DIR__ . '/../sql/2026-12-09_liberacao_excepcional_dependencia.sql'));
require_once __DIR__ . '/../helpers/motor_requisitos_helper.php';
function expect_exception_test(bool $condition, string $message): void { if (!$condition) throw new RuntimeException($message); }
$db->query("INSERT INTO colaborador VALUES (21, 'Gestor')");
$db->query("INSERT INTO historico_aprovacoes VALUES (10,100,'Ajuste')");
$pending = motor_requisitos_item('FUNCAO_ANTERIOR_CONCLUIDA', 'Modelagem', 'PRODUCAO', 'NAO_ATENDIDO', true, 'Modelagem', 100, '', ['origem_tarefa' => ['id' => 100]]);
$item = flow_excecao_aplicar($db, 200, $pending);
expect_exception_test($item['bloqueia_inicio'] && $item['excecao']['ajuste_historico_id'] === 10, 'Pendência deve apontar para o ajuste sem liberar.');
$db->query("INSERT INTO liberacao_excepcional_dependencia (tarefa_id, predecessora_id, ajuste_historico_id, requisito_codigo, motivo, liberado_por) VALUES (200,100,10,'FUNCAO_ANTERIOR_CONCLUIDA','Pode prosseguir',21)");
$item = flow_excecao_aplicar($db, 200, $pending);
expect_exception_test(!$item['bloqueia_inicio'] && $item['estado'] === 'DISPENSADO' && $item['excecao']['liberacao']['gestor'] === 'Gestor', 'Exceção deve ser identificada e auditável.');
expect_exception_test(flow_excecao_aplicar($db, 201, $pending)['bloqueia_inicio'], 'Outra tarefa deve continuar bloqueada.');
$other = motor_requisitos_item('OUTRO', 'Outro requisito', 'PRODUCAO', 'NAO_ATENDIDO');
expect_exception_test(!motor_requisitos_resultado(true, [$item, $other])['elegivel'], 'Outra pendência deve continuar bloqueante.');
$db->query("UPDATE liberacao_excepcional_dependencia SET ativo=NULL, revogado_por=21, revogado_em=NOW(), motivo_revogacao='Reavaliado' WHERE tarefa_id=200");
expect_exception_test(flow_excecao_aplicar($db, 200, $pending)['bloqueia_inicio'], 'Revogação deve restaurar o bloqueio.');
$db->query("INSERT INTO liberacao_excepcional_dependencia (tarefa_id, predecessora_id, ajuste_historico_id, requisito_codigo, motivo, liberado_por) VALUES (200,100,10,'FUNCAO_ANTERIOR_CONCLUIDA','Pode prosseguir',21)");
$db->query("INSERT INTO historico_aprovacoes VALUES (11,100,'Ajuste')");
$item = flow_excecao_aplicar($db, 200, $pending);
expect_exception_test($item['bloqueia_inicio'] && $item['excecao']['ajuste_historico_id'] === 11, 'Novo ajuste não deve herdar a exceção anterior.');
$db->query("INSERT INTO historico_aprovacoes VALUES (12,100,'Aprovado')");
expect_exception_test(!isset(flow_excecao_aplicar($db, 200, $pending)['excecao']), 'A aprovação encerra a possibilidade de usar o ajuste anterior.');
echo "Liberação excepcional: OK\n";
