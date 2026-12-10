<?php
// Only the explicitly provisioned disposable instance; never uses conexao.php/.env.
if (PHP_SAPI !== 'cli' || getenv('FLOW_EF_TEST_HOST') !== '127.0.0.1' || getenv('FLOW_EF_TEST_PORT') !== '3348') {
    http_response_code(404); exit;
}
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
require_once __DIR__ . '/../render_ef_approval.php';
require_once __DIR__ . '/../deadline_flow.php';
require_once __DIR__ . '/../../helpers/render_finalidade_helper.php';
$conn = new mysqli(getenv('FLOW_EF_TEST_HOST'), getenv('FLOW_EF_TEST_USER'), getenv('FLOW_EF_TEST_PASSWORD'), '', (int)getenv('FLOW_EF_TEST_PORT'));
$schema = 'flow_ef_test_' . bin2hex(random_bytes(8));
$conn->query("CREATE DATABASE `$schema` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$conn->select_db($schema); $conn->set_charset('utf8mb4');
$checks = 0;
function manual_db_check(bool $ok, string $message): void { global $checks; if (!$ok) throw new RuntimeException($message); $checks++; }
function manual_db_blocked(callable $call, string $message): void {
    global $conn;
    $conn->begin_transaction();
    try { $call(); } catch (RuntimeException $e) { $conn->rollback(); manual_db_check(true, $message); return; }
    $conn->rollback(); throw new RuntimeException('Expected rejection: ' . $message);
}
try {
    $ddl = [
        'CREATE TABLE status_imagem (idstatus INT PRIMARY KEY,nome_status VARCHAR(50))',
        'CREATE TABLE imagens_cliente_obra (idimagens_cliente_obra INT PRIMARY KEY,obra_id INT,status_id INT,substatus_id INT)',
        'CREATE TABLE render_alta (idrender_alta INT PRIMARY KEY,imagem_id INT,status_id INT,responsavel_id INT,status VARCHAR(50),excluido_em DATETIME,deadline_job_id VARCHAR(64),tentativa_aprovada_id BIGINT UNSIGNED,data DATETIME,finalidade VARCHAR(20) DEFAULT \'PRODUCAO\')',
        'CREATE TABLE render_ef_solicitacoes (id INT PRIMARY KEY,imagem_id INT,render_origem_id INT,origem_tentativa_id BIGINT UNSIGNED,origem_job_id VARCHAR(64),render_ef_id INT,novo_job_id VARCHAR(64),preparacao_origem VARCHAR(16))',
        'CREATE TABLE funcao_imagem (idfuncao_imagem INT PRIMARY KEY,imagem_id INT,colaborador_id INT,funcao_id INT,status VARCHAR(50),requires_file_upload INT)',
        'CREATE TABLE usuario_cargo (usuario_id INT,cargo_id INT)',
        'CREATE TABLE cargo (id INT,nome VARCHAR(50))',
        'CREATE TABLE entregas (id INT,status_id INT,status VARCHAR(50))',
        'CREATE TABLE entregas_itens (id INT,entrega_id INT,imagem_id INT,status VARCHAR(50))',
        'CREATE TABLE pos_producao (render_id INT,status_pos INT)',
        'CREATE TABLE followup_angles (render_id INT,status VARCHAR(50))',
    ];
    foreach ($ddl as $sql) $conn->query($sql);
    // Execute the real queue/event DDL, excluding its unrelated legacy backfill.
    $workerSql = file_get_contents(__DIR__ . '/../../sql/2026-07-13_deadline_continuous_worker.sql');
    $workerSql = substr($workerSql, 0, strpos($workerSql, "SET\r\n") ?: strpos($workerSql, "SET\n"));
    foreach (explode(';', $workerSql) as $sql) if (trim($sql)) $conn->query($sql);
    $conn->query("INSERT INTO status_imagem VALUES (2,'R02'),(3,'R03')");
    $conn->query('INSERT INTO imagens_cliente_obra VALUES (10,1,2,4)');
    $conn->query("INSERT INTO render_alta VALUES (10,10,2,7,'Aprovado',NULL,'aaaaaaaaaaaaaaaaaaaaaaaa',100,NOW(),'PRODUCAO'),(20,10,2,7,'Em aprovação',NULL,'bbbbbbbbbbbbbbbbbbbbbbbb',NULL,NOW(),'ALTA_MANUAL')");
    $conn->query("INSERT INTO render_tentativas (id,render_id,imagem_id,status_id,numero_tentativa,deadline_job_id,status,ativa,motivo_encerramento) VALUES (100,10,10,2,1,'aaaaaaaaaaaaaaaaaaaaaaaa','APROVADA',0,'APROVADA_NO_FLOW'),(200,20,10,2,1,'bbbbbbbbbbbbbbbbbbbbbbbb','EM_APROVACAO',1,NULL)");
    $conn->query("INSERT INTO render_ef_solicitacoes VALUES (1,10,10,100,'aaaaaaaaaaaaaaaaaaaaaaaa',20,'bbbbbbbbbbbbbbbbbbbbbbbb','MANUAL_ALTA')");
    $conn->query("INSERT INTO funcao_imagem VALUES (1,10,7,6,'Em andamento',1),(2,10,9,5,'Não iniciado',0)");
    $conn->query("INSERT INTO entregas VALUES (1,2,'Pendente')");
    $conn->query("INSERT INTO entregas_itens VALUES (1,1,10,'Pendente')");
    $snapshot = static function () use ($conn) {
        $tables = ['imagens_cliente_obra','funcao_imagem','entregas','entregas_itens','pos_producao','followup_angles'];
        $data = [];
        foreach ($tables as $table) $data[$table] = $conn->query("SELECT * FROM `$table`")->fetch_all(MYSQLI_ASSOC);
        $data['source'] = $conn->query('SELECT * FROM render_alta WHERE idrender_alta=10')->fetch_all(MYSQLI_ASSOC);
        $data['source_attempt'] = $conn->query('SELECT * FROM render_tentativas WHERE id=100')->fetch_all(MYSQLI_ASSOC);
        return json_encode($data, JSON_THROW_ON_ERROR);
    };
    $before = $snapshot();
    $_SESSION = ['logado'=>true,'idcolaborador'=>7,'idusuario'=>7,'nivel_acesso'=>1,'render_ef_csrf'=>'test-only-csrf'];
    manual_db_blocked(fn()=>deadline_flow_rework_locked($conn,20,'Refazendo'), 'productive rework cannot replace a technical attempt');
    manual_db_blocked(fn()=>deadline_flow_reactivate_archived_locked($conn,20,7), 'productive reactivation cannot reuse a technical render');
    $conn->query("UPDATE render_alta SET status='Em andamento' WHERE idrender_alta=20");
    manual_db_blocked(fn()=>deadline_flow_complete_manually_locked($conn,20,7,true,'fixture'), 'manual completion cannot bypass worker output verification');
    $conn->query("UPDATE render_alta SET status='Em aprovação' WHERE idrender_alta=20");
    manual_db_blocked(fn()=>render_manual_high_approve_locked($conn,20,$_SESSION,'wrong'), 'CSRF failure preserves technical and productive records');
    $denied = array_merge($_SESSION,['idcolaborador'=>99,'idusuario'=>99,'nivel_acesso'=>0]);
    manual_db_blocked(fn()=>render_manual_high_approve_locked($conn,20,$denied,'test-only-csrf'), 'unauthorized approval blocked');
    $conn->begin_transaction();
    $result = render_manual_high_approve_locked($conn,20,$_SESSION,'test-only-csrf');
    $conn->commit();
    manual_db_check($result['technical_manual_high'] && $result['skip_pos_producao'], 'approval explicitly technical');
    manual_db_check($before === $snapshot(), 'image, stage, tasks, owners, delivery, source approval and Pós/Follow-up unchanged');
    $technical = $conn->query('SELECT * FROM render_alta WHERE idrender_alta=20')->fetch_assoc();
    manual_db_check($technical['status']==='Aprovado' && (int)$technical['tentativa_aprovada_id']===200 && (int)$technical['status_id']===2, 'technical render pointer approved in real stage R02');
    manual_db_check((int)$conn->query("SELECT COUNT(*) FROM render_tentativa_eventos WHERE tipo='APROVACAO_TECNICA_ALTA_MANUAL'")->fetch_row()[0]===1, 'manual technical audit persisted');
    manual_db_check((int)$conn->query('SELECT COUNT(*) FROM deadline_comandos')->fetch_row()[0]===1, 'only deletion command for isolated fake Job queued; no renderer called');
    $conn->begin_transaction(); render_manual_high_approve_locked($conn,20,$_SESSION,'test-only-csrf'); $conn->commit();
    manual_db_check((int)$conn->query('SELECT COUNT(*) FROM render_tentativa_eventos')->fetch_row()[0]===1, 'approval and audit idempotent');
    $conn->query("UPDATE render_tentativas SET status='ENCERRADA',ativa=0 WHERE id=200");
    $conn->query('UPDATE render_alta SET deadline_job_id=NULL WHERE idrender_alta=20');
    $conn->begin_transaction(); render_manual_high_approve_locked($conn,20,$_SESSION,'test-only-csrf'); $conn->commit();
    manual_db_check($before === $snapshot(), 'repeat approval after Deadline deletion preserves source and production');
    manual_db_check((int)$conn->query('SELECT COUNT(*) FROM render_tentativa_eventos')->fetch_row()[0]===1, 'approval after deletion keeps one audit');
    $condition = flow_render_productive_sql($conn, 'r');
    manual_db_check((int)$conn->query("SELECT r.idrender_alta FROM render_alta r WHERE r.imagem_id=10 AND r.status_id=2 AND $condition ORDER BY r.idrender_alta DESC LIMIT 1")->fetch_row()[0]===10, 'productive evidence ignores newer technical render');
    $conn->query("INSERT INTO render_alta VALUES (11,10,3,7,'Aprovado',NULL,'cccccccccccccccccccccccc',101,NOW(),'PRODUCAO')");
    manual_db_blocked(fn()=>render_manual_high_approve_locked($conn,20,$_SESSION,'test-only-csrf'), 'new revision blocks approving prior high');
    $conn->query('DELETE FROM render_alta WHERE idrender_alta=11');
    $conn->query("UPDATE render_ef_solicitacoes SET origem_tentativa_id=999 WHERE id=1");
    manual_db_blocked(fn()=>render_manual_high_approve_locked($conn,20,$_SESSION,'test-only-csrf'), 'source attempt mismatch blocks approval');
    manual_db_check($before === $snapshot(), 'all negative scenarios preserve production');
    $conn->query('ALTER TABLE render_alta DROP COLUMN finalidade');
    $legacyConn = new mysqli(getenv('FLOW_EF_TEST_HOST'), getenv('FLOW_EF_TEST_USER'), getenv('FLOW_EF_TEST_PASSWORD'), $schema, (int)getenv('FLOW_EF_TEST_PORT'));
    try {
        manual_db_check(flow_render_productive_sql($legacyConn, 'r') === '1=1', 'legacy schema uses compatible SQL before migration');
        manual_db_check((int)$legacyConn->query('SELECT COUNT(*) FROM render_alta r WHERE ' . flow_render_productive_sql($legacyConn, 'r'))->fetch_row()[0] === 2, 'legacy renders remain readable');
    } finally { $legacyConn->close(); }
    echo "$checks isolated database checks passed\n";
} finally {
    if (preg_match('/^flow_ef_test_[a-f0-9]{16}$/D', $schema)) $conn->query("DROP DATABASE `$schema`");
    $conn->close();
}
