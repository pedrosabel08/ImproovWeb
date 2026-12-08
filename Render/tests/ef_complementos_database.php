<?php
// Only the separately provisioned, disposable MariaDB instance is accepted.
if (PHP_SAPI !== 'cli' || getenv('FLOW_EF_TEST_PORT') !== '3327') { http_response_code(404); exit; }
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
define('FLOW_UPLOAD_WORKER_LIBRARY', true);
require __DIR__.'/../../scripts/upload_worker.php';
require __DIR__.'/../../helpers/render_ef_complementos_helper.php';
require __DIR__.'/../../helpers/render_ef_upload_intake.php';
require __DIR__.'/../render_ef_approval.php';
function verify($ok,$label) { if (!$ok) throw new RuntimeException($label); echo "PASS $label\n"; }
function blocked($fn,$label) { try {$fn();} catch(RuntimeException $e) {verify(true,$label);return;} throw new RuntimeException('Expected block: '.$label); }
$conn=new mysqli('127.0.0.1','root',getenv('FLOW_EF_TEST_PASSWORD'),'',(int)getenv('FLOW_EF_TEST_PORT'));
$schema='flow_ef_test_'.bin2hex(random_bytes(8));
$conn->query("CREATE DATABASE `$schema` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"); $conn->select_db($schema); $conn->set_charset('utf8mb4');
try {
    $ddl=[
        'CREATE TABLE status_imagem (idstatus INT PRIMARY KEY,nome_status VARCHAR(30))',
        'CREATE TABLE obra (idobra INT PRIMARY KEY,nomenclatura VARCHAR(50))',
        'CREATE TABLE imagens_cliente_obra (idimagens_cliente_obra INT PRIMARY KEY,status_id INT,obra_id INT,imagem_nome VARCHAR(255),tipo_imagem VARCHAR(100))',
        'CREATE TABLE funcao_imagem (idfuncao_imagem INT PRIMARY KEY,imagem_id INT,funcao_id INT,colaborador_id INT,status VARCHAR(50),requires_file_upload INT,file_uploaded_at DATETIME,requires_render_send INT DEFAULT 0)',
        'CREATE TABLE alteracoes (funcao_id INT,status_id INT)',
        'CREATE TABLE colaborador (idcolaborador INT PRIMARY KEY,nome_colaborador VARCHAR(50),ativo INT)',
        'CREATE TABLE render_ef_eventos (solicitacao_id BIGINT,etapa VARCHAR(50),status VARCHAR(30),mensagem TEXT)',
        'CREATE TABLE render_ef_solicitacoes (id BIGINT PRIMARY KEY,render_origem_id INT,origem_tentativa_id INT,render_ef_id INT,novo_job_id VARCHAR(24),status VARCHAR(30),criado_em DATETIME DEFAULT CURRENT_TIMESTAMP)',
        'CREATE TABLE render_alta (idrender_alta INT PRIMARY KEY,imagem_id INT,status_id INT,deadline_job_id VARCHAR(24),status VARCHAR(50),excluido_em DATETIME,tentativa_aprovada_id INT,submitted DATETIME DEFAULT CURRENT_TIMESTAMP)',
        'CREATE TABLE render_tentativas (id INT PRIMARY KEY,render_id INT,imagem_id INT,status VARCHAR(50),motivo_encerramento VARCHAR(50))',
        'CREATE TABLE entregas_itens (id INT PRIMARY KEY,imagem_id INT)',
        'CREATE TABLE historico_aprovacoes_imagens (id INT PRIMARY KEY,funcao_imagem_id INT)',
        'CREATE TABLE imagem_decisoes (id INT PRIMARY KEY,entrega_item_id INT,historico_imagem_id INT,decisao VARCHAR(30),created_at DATETIME)',
        'CREATE TABLE historico_aprovacoes (id INT PRIMARY KEY,funcao_imagem_id INT,status_novo VARCHAR(50),responsavel INT,observacoes TEXT)',
        'CREATE TABLE render_tentativa_eventos (tentativa_id INT,tipo VARCHAR(50),chave VARCHAR(80),dados_json TEXT,UNIQUE(tentativa_id,tipo,chave))',
        'CREATE TABLE arquivo_log (id INT AUTO_INCREMENT PRIMARY KEY,funcao_imagem_id INT,tipo_tarefa VARCHAR(20),funcao_animacao_id INT,caminho TEXT,nome_arquivo VARCHAR(255),tamanho BIGINT,tipo VARCHAR(20),colaborador_id INT,status VARCHAR(30))',
    ];
    foreach($ddl as $sql) $conn->query($sql);
    $conn->query(file_get_contents(__DIR__.'/../../sql/2026-12-03_render_ef_complementos.sql'));
    $conn->query("INSERT INTO status_imagem VALUES (3,'R00'),(4,'R01'),(6,'EF')");
    $conn->query("INSERT INTO obra VALUES (1,'QA')");
    $conn->query("INSERT INTO imagens_cliente_obra VALUES (1,6,1,'01.QA Fachada','Externa')");
    $conn->query("INSERT INTO funcao_imagem VALUES (10,1,6,7,'Não iniciado',1,NULL,0),(11,1,4,9,'Finalizado',0,NULL,0)");
    $conn->query('INSERT INTO alteracoes VALUES (10,6)');
    $conn->query("INSERT INTO colaborador VALUES (38,'Flow',1)");
    $conn->query("INSERT INTO render_alta (idrender_alta,imagem_id,status_id,deadline_job_id,status,excluido_em,tentativa_aprovada_id) VALUES (1,1,3,'aaaaaaaaaaaaaaaaaaaaaaaa','Aprovado',NULL,101),(2,1,6,'bbbbbbbbbbbbbbbbbbbbbbbb','Em aprovação',NULL,NULL)");
    $conn->query("INSERT INTO render_tentativas VALUES (101,1,1,'APROVADA',NULL),(102,2,1,'EM_APROVACAO',NULL)");
    $conn->query("INSERT INTO render_ef_solicitacoes (id,render_origem_id,origem_tentativa_id,render_ef_id,novo_job_id,status) VALUES (1,1,101,2,'bbbbbbbbbbbbbbbbbbbbbbbb','CONCLUIDO')");
    $conn->query('INSERT INTO entregas_itens VALUES (1,1)');
    $conn->query('INSERT INTO historico_aprovacoes_imagens VALUES (1,10)');
    $fp=['size'=>3,'sha256'=>hash('sha256','max')];
    $payload=['render_id'=>2,'imagem_id'=>1,'status_id'=>6,'job_id'=>str_repeat('b',24),'automatic'=>true,'owner'=>38,'actor'=>7,'source'=>'\\\\192.168.0.250\\clientes\\2026\\QA\\03.Models\\01.QA_Fachada\\Final\\R01\\scene.max','fingerprint'=>$fp];
    flow_ef_sql($conn,'INSERT INTO render_ef_complementos (solicitacao_id,payload_json) VALUES (1,?)',[json_encode($payload)]);
    $sftpCfg=['host'=>'fixture.invalid','port'=>2222,'user'=>'test','pass'=>'test']; $baseDir=__DIR__.'/../../.tmp_ef_storage_tests'; $redis=null;
    $conn->query('UPDATE render_ef_solicitacoes SET render_ef_id=NULL'); process_ef_complements();
    verify((int)$conn->query('SELECT colaborador_id FROM funcao_imagem WHERE idfuncao_imagem=10')->fetch_row()[0]===7,'no assignment before confirmed submission and binding');
    $conn->query('UPDATE render_ef_solicitacoes SET render_ef_id=2');
    flow_ef_assign($conn,1,$payload); flow_ef_assign($conn,1,$payload);
    verify((int)$conn->query('SELECT colaborador_id FROM funcao_imagem WHERE idfuncao_imagem=10')->fetch_row()[0]===38,'Flow assigned dynamically after submission');
    verify($conn->query("SELECT COUNT(*) FROM render_ef_eventos WHERE etapa='ATRIBUICAO_EF'")->fetch_row()[0]==1,'assignment audit idempotent');
    verify((int)$conn->query('SELECT colaborador_id FROM funcao_imagem WHERE idfuncao_imagem=11')->fetch_row()[0]===9,'other functions preserved');
    verify($conn->query('SELECT status FROM funcao_imagem WHERE idfuncao_imagem=10')->fetch_row()[0]==='Não iniciado','assignment preserves task status');
    $conn->query("UPDATE funcao_imagem SET colaborador_id=7,status='Em andamento' WHERE idfuncao_imagem=10");
    blocked(fn()=>flow_ef_assign($conn,1,$payload),'previous unfinished activity preserved');
    $conn->query("UPDATE funcao_imagem SET status='Não iniciado' WHERE idfuncao_imagem=10"); flow_ef_assign($conn,1,$payload);
    $conn->query("UPDATE colaborador SET ativo=0"); blocked(fn()=>flow_ef_assign($conn,1,$payload),'inactive Flow blocks independent assignment'); $conn->query('UPDATE colaborador SET ativo=1');
    blocked(fn()=>render_ef_technical_context($conn,2),'no customer approval is never presumed');
    $conn->query("INSERT INTO imagem_decisoes VALUES (1,1,1,'ajuste',DATE_SUB(NOW(),INTERVAL 1 MINUTE))");
    blocked(fn()=>render_ef_technical_context($conn,2),'external adjustment decision is not customer approval');
    $conn->query("UPDATE imagem_decisoes SET decisao='aprovado',created_at=DATE_SUB(NOW(),INTERVAL 1 MINUTE) WHERE id=1");
    verify(render_ef_technical_context($conn,2),'external client approval authorizes technical EF without internal Alteracao ledger');
    $conn->query("UPDATE imagem_decisoes SET created_at=DATE_ADD(NOW(),INTERVAL 1 MINUTE) WHERE id=1");
    blocked(fn()=>render_ef_technical_context($conn,2),'client approval recorded after EF submission does not authorize approval');
    $conn->query("UPDATE imagem_decisoes SET created_at=DATE_SUB(NOW(),INTERVAL 1 MINUTE) WHERE id=1");
    $conn->query('INSERT INTO funcao_imagem VALUES (12,2,6,7,\'Não iniciado\',1,NULL,0)');
    $conn->query('UPDATE historico_aprovacoes_imagens SET funcao_imagem_id=12 WHERE id=1');
    blocked(fn()=>render_ef_technical_context($conn,2),'external approval history from another image does not authorize approval');
    $conn->query('UPDATE historico_aprovacoes_imagens SET funcao_imagem_id=10 WHERE id=1');
    $conn->query('UPDATE render_ef_solicitacoes SET origem_tentativa_id=999'); blocked(fn()=>render_ef_technical_context($conn,2),'different approved attempt blocks technical approval');
    $conn->query('UPDATE render_ef_solicitacoes SET origem_tentativa_id=101');
    $conn->query('DELETE FROM render_ef_solicitacoes');
    verify(!render_ef_technical_context($conn,2),'manual EF keeps normal approval even with previous client approval');
    $conn->query('DELETE FROM imagem_decisoes');
    $conn->query("UPDATE render_alta SET status='Em aprovação',tentativa_aprovada_id=NULL WHERE idrender_alta=1");
    verify(!render_ef_technical_context($conn,2),'manual EF without previous render or client approval keeps normal approval');
    $conn->query("UPDATE render_alta SET status='Aprovado',tentativa_aprovada_id=101 WHERE idrender_alta=1");
    $conn->query("INSERT INTO imagem_decisoes VALUES (1,1,1,'aprovado',DATE_SUB(NOW(),INTERVAL 1 MINUTE))");
    verify(!render_ef_technical_context($conn,1),'R00 preserves customer approval policy');
    $conn->query("UPDATE render_alta SET status_id=4 WHERE idrender_alta=2");verify(!render_ef_technical_context($conn,2),'R01 preserves customer approval policy');$conn->query('UPDATE render_alta SET status_id=6 WHERE idrender_alta=2');
    $conn->query("INSERT INTO render_ef_solicitacoes (id,render_origem_id,origem_tentativa_id,render_ef_id,novo_job_id,status) VALUES (1,1,101,2,'bbbbbbbbbbbbbbbbbbbbbbbb','CONCLUIDO')");
    $_SESSION=['idcolaborador'=>7]; render_ef_record_technical_approval($conn,102); render_ef_record_technical_approval($conn,102);
    verify($conn->query('SELECT COUNT(*) FROM render_tentativa_eventos')->fetch_row()[0]==1,'technical approval audit idempotent');
    $event=json_decode($conn->query('SELECT dados_json FROM render_tentativa_eventos')->fetch_row()[0],true);
    verify($event['colaborador_id']===7 && $event['observacao']===FLOW_EF_TECHNICAL_NOTE,'technical actor and standard observation recorded');
    verify($conn->query('SELECT COUNT(*) FROM imagem_decisoes')->fetch_row()[0]==1,'technical approval creates no customer decision');
    $sftpCfg=['host'=>'fixture.invalid','port'=>2222,'user'=>'test','pass'=>'test']; $baseDir=__DIR__.'/../../.tmp_ef_storage_tests'; $redis=null;
    $fake=new class {function login($u,$p){return true;}};
    $copy=fn()=> 'UPLOAD_VPS';
    if (!is_dir($baseDir)) mkdir($baseDir);
    $tmp=$baseDir.'/incoming.tmp'; file_put_contents($tmp,'max');
    $secret=str_repeat('test-only-key-',3); $stamp=(string)time();
    $headers=['id'=>'1','time'=>$stamp,'signature'=>hash_hmac('sha256','1.'.$stamp.'.'.$fp['sha256'],$secret)];
    $file=['error'=>UPLOAD_ERR_OK,'tmp_name'=>$tmp];
    $invalid=$headers; $invalid['signature']='invalid';
    blocked(fn()=>flow_ef_receive_upload($conn,$invalid,$file,$baseDir,$secret,fn($a,$b)=>copy($a,$b)),'forged worker signature rejected');
    $expired=$headers;$expired['time']=(string)(time()-1000);$expired['signature']=hash_hmac('sha256','1.'.$expired['time'].'.'.$fp['sha256'],$secret);
    blocked(fn()=>flow_ef_receive_upload($conn,$expired,$file,$baseDir,$secret,fn($a,$b)=>copy($a,$b)),'expired worker signature rejected');
    file_put_contents($tmp,'corrupted');
    blocked(fn()=>flow_ef_receive_upload($conn,$headers,$file,$baseDir,$secret,fn($a,$b)=>copy($a,$b)),'corrupted HTTP upload rejected before queue');
    file_put_contents($tmp,'max'); clearstatcache(true,$tmp);
    $received=flow_ef_receive_upload($conn,$headers,$file,$baseDir,$secret,fn($a,$b)=>copy($a,$b));
    flow_ef_receive_upload($conn,$headers,$file,$baseDir,$secret,fn($a,$b)=>copy($a,$b));
    verify($received['queued'] && is_file($baseDir.'/ef-1.json'),'authenticated upload enters existing JSON queue');
    verify(count(glob($baseDir.'/ef-1.json'))===1,'HTTP retry preserves a single queue envelope');
    verify($conn->query('SELECT COUNT(*) FROM arquivo_log')->fetch_row()[0]==0,'intake does not confirm NAS storage');
    verify($conn->query('SELECT requires_file_upload FROM funcao_imagem WHERE idfuncao_imagem=10')->fetch_row()[0]==1,'intake preserves file pending');
    // Simulate successful copy then DB failure. Receipt/pending update must roll back.
    $conn->query("CREATE TRIGGER reject_max BEFORE INSERT ON arquivo_log FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='simulated registration failure'");
    process_ef_complements(fn()=>$fake,$copy);
    verify($conn->query('SELECT requires_file_upload FROM funcao_imagem WHERE idfuncao_imagem=10')->fetch_row()[0]==1,'DB failure retains pending upload');
    verify($conn->query('SELECT arquivo_status FROM render_ef_complementos')->fetch_row()[0]==='PENDENTE','DB failure leaves durable retry');
    $conn->query('DROP TRIGGER reject_max'); $conn->query('UPDATE render_ef_complementos SET tentar_em=NOW()');
    process_ef_complements(fn()=>$fake,$copy); process_ef_complements(fn()=>$fake,$copy);
    verify($conn->query('SELECT arquivo_status FROM render_ef_complementos')->fetch_row()[0]==='CONCLUIDO','retry confirms storage and registry');
    verify($conn->query('SELECT requires_file_upload FROM funcao_imagem WHERE idfuncao_imagem=10')->fetch_row()[0]==0,'pending resolved only after registry');
    verify($conn->query('SELECT COUNT(*) FROM arquivo_log')->fetch_row()[0]==1,'reprocessing does not duplicate uploads');
    file_put_contents($baseDir.'/ef-1.max','max');
    $conn->query("UPDATE render_ef_complementos SET arquivo_status='PENDENTE',tentar_em=NOW()"); process_ef_complements(fn()=>$fake,$copy);
    verify($conn->query('SELECT COUNT(*) FROM arquivo_log')->fetch_row()[0]==1,'identical preexisting receipt reused');
    $conn->query("UPDATE render_ef_complementos SET arquivo_status='PENDENTE',staged_path='".$conn->real_escape_string($baseDir.'/ef-1.max')."',tentar_em=NOW()");
    process_ef_complements(fn()=>$fake,fn()=>throw new RuntimeException('MAX temporário ausente'));
    verify($conn->query('SELECT staged_path FROM render_ef_complementos')->fetch_row()[0]===null,'lost VPS temporary file schedules automatic resend');
    unlink($tmp);unlink($baseDir.'/ef-1.json');
    echo "Database fixtures complete\n";
} finally { $conn->select_db('information_schema'); $conn->query("DROP DATABASE `$schema`"); $conn->close(); }
