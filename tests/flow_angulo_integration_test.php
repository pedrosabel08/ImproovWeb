<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
if (getenv('FLOW_ANGLE_QA') !== '1') throw new RuntimeException('Execução restrita à fixture local.');
$port = (int)(getenv('FLOW_ANGLE_QA_PORT') ?: 0);
$fixtureRoot = realpath(__DIR__.'/../.tmp_e1_db');
$expected = realpath(getenv('FLOW_ANGLE_QA_DATADIR') ?: $fixtureRoot.'/data');
if (!$fixtureRoot || !$expected || !str_starts_with(strtolower($expected), strtolower($fixtureRoot.DIRECTORY_SEPARATOR))
    || $port < 33000 || $port > 39999) throw new RuntimeException('Fixture inválida.');
$db = new mysqli('127.0.0.1','root','',null,$port);
$server = $db->query('SELECT @@datadir dir, @@port port, @@bind_address addr')->fetch_assoc();
if (strcasecmp((string)realpath($server['dir']),$expected)!==0 || (int)$server['port']!==$port || $server['addr']!=='127.0.0.1') {
    throw new RuntimeException('Servidor incompatível com a fixture.');
}
$db->set_charset('utf8mb4');
putenv('FLOW_CONNECT_REVIEW_ANGLE_MODE=off');
putenv('FLOW_CONNECT_FLOW_REVIEW_MODE=off');
require_once __DIR__.'/../config/secure_env.php';
require_once __DIR__.'/../helpers/flow_review_angulo_decisao.php';
require_once __DIR__.'/../helpers/flow_angulo_publicacao.php';
require_once __DIR__.'/../helpers/flow_angulo_revisao_especial.php';
require_once __DIR__.'/../helpers/flow_block_helper.php';
require_once __DIR__.'/../helpers/janela_operacional_helper.php';

if (isset($argv[1]) && $argv[1]==='race') {
    $name=$argv[2]??'';
    if (!preg_match('/^qa_angulos_[a-f0-9]{16}$/D',$name) || !isset($argv[3])) exit(2);
    $db->select_db($name);
    $_SESSION=['logado'=>true,'idusuario'=>1,'idcolaborador'=>21,'nivel_acesso'=>1];
    $logs=[];
    try {
        flow_review_decide_angle($db,[
            'imagem_id'=>50,'funcao_imagem_id'=>500,'historico_id'=>(int)$argv[3],'acao'=>'escolhido','observacao'=>'',
            'status_funcao_atual'=>'Em aprovação','statusNovo'=>'Não iniciado','statusIdR00'=>2,'responsavelColab'=>21,
            'colaborador_id'=>1,'obra_id'=>1,'funcao_id'=>4,'imagem_nome'=>'Corrida','funcao_nome'=>'Finalização','obra_nome'=>'QA',
        ],$logs);
        echo 'escolhido';
    } catch (Throwable $error) {
        if ($error->getCode()!==409) throw $error;
        echo 'conflito';
    }
    exit;
}
$schema = 'qa_angulos_'.bin2hex(random_bytes(8));
$db->query("CREATE DATABASE `$schema` CHARACTER SET utf8mb4");
$db->select_db($schema);

function executeSql(mysqli $db, string $sql): void
{
    $db->multi_query($sql);
    do { if ($result=$db->store_result()) $result->free(); }
    while ($db->more_results() && $db->next_result());
}

function expect(bool $ok, string $label): void
{
    if (!$ok) throw new RuntimeException($label);
    echo "OK $label", PHP_EOL;
}
function reject(callable $call,string $message): void
{
    try { $call(); } catch (RuntimeException $error) {
        expect(in_array($error->getCode(),[403,409],true),$message);
        return;
    }
    throw new RuntimeException($message);
}

function testParallelChoice(mysqli $db, string $schema): void
{
    $db->query("INSERT INTO imagens_cliente_obra (idimagens_cliente_obra,cliente_id,obra_id,imagem_nome,status_id,antecipada,dias_trabalhados,clima)
        VALUES(50,1,1,'Corrida',1,0,0,'')");
    $db->query("INSERT INTO funcao_imagem (idfuncao_imagem,imagem_id,colaborador_id,funcao_id,status) VALUES (500,50,1,4,'Em aprovação')");
    $db->query("INSERT INTO historico_aprovacoes_imagens(funcao_imagem_id,imagem,indice_envio) VALUES
        (500,'toon-esquerda.jpg',1),(500,'toon-direita.jpg',1)");
    $first=$db->insert_id;
    $db->begin_transaction();
    $db->query("SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE idimagens_cliente_obra=50 FOR UPDATE");
    $processes=[];
    try {
        foreach ([$first,$first+1] as $history) {
            $handle=proc_open([PHP_BINARY,__FILE__,'race',$schema,(string)$history],
                [['pipe','r'],['pipe','w'],['redirect',1]],$pipes);
            if (!is_resource($handle)) throw new RuntimeException('Falha ao iniciar conexão concorrente.');
            fclose($pipes[0]);
            $processes[]=[$handle,$pipes[1]];
        }
    } finally {
        $db->commit();
    }
    $values=[];
    foreach ($processes as [$process,$pipe]) {
        $values[]=trim(stream_get_contents($pipe));
        fclose($pipe);
        if (proc_close($process)) throw new RuntimeException('Falha no processo concorrente.');
    }
    sort($values);
    expect($values===['conflito','escolhido'],'Duas conexões concorrentes registram uma decisão');
    $row=mp_row($db,'SELECT COUNT(*) total FROM flow_angulo_decisao WHERE imagem_id=50');
    expect((int)$row['total']===1,'A disputa grava um único histórico operacional');
}

try {
    $directory = realpath((string)getenv('FLOW_ANGLE_QA_STORAGE'));
    if (!$directory || !is_dir($directory)) throw new RuntimeException('Armazenamento descartável ausente.');
    $_SERVER['DOCUMENT_ROOT']=__DIR__.'/..';
    putenv('FLOW_PHOTO_STORAGE_ROOT='.$directory);
    $tables = ['obra','obra_pacote','colaborador','imagens_cliente_obra','status_imagem','funcao',
        'funcao_imagem','historico_imagens','historico_aprovacoes_imagens','historico_aprovacoes','angulos_imagens',
        'mapa_modelos_3d','mapa_modelo_3d_versoes','flow_issue','flow_issue_tipo','comentarios_imagem',
        'funcao_imagem_angulo_ciencia','entregas','entregas_itens','render_alta'];
    $read = fopen(__DIR__.'/../Backup/backup_completo_2026-11-24_02-00-01.sql','rb');
    $current = null;
    $db->query('SET FOREIGN_KEY_CHECKS=0');
    while (($line=fgets($read))!==false && $tables) {
        if (preg_match('/^CREATE TABLE `([a-z0-9_]+)` \(/',$line,$match) && in_array($match[1],$tables,true)) {
            $current=$match[1];
            $ddl='';
        }
        if ($current !== null) {
            $ddl.=$line;
            if (str_starts_with($line,') ENGINE=')) {
                $db->query(str_replace('utf8mb4_0900_ai_ci','utf8mb4_unicode_ci',$ddl));
                $tables=array_values(array_diff($tables,[$current]));
                $current=null;
            }
        }
    }
    fclose($read);
    if (in_array('funcao_imagem_angulo_ciencia',$tables,true)) {
        $db->query("CREATE TABLE funcao_imagem_angulo_ciencia (
          funcao_imagem_id INT PRIMARY KEY, historico_imagem_id INT, colaborador_id INT, escolhido_por_colaborador_id INT,
          escolhido_em DATETIME DEFAULT CURRENT_TIMESTAMP, visualizado_em DATETIME NULL) ENGINE=InnoDB");
        $tables=array_values(array_diff($tables,['funcao_imagem_angulo_ciencia']));
    }
    if ($tables) throw new RuntimeException('Tabelas da fixture ausentes: '.implode(',',$tables));
    for ($repeat=0;$repeat<2;$repeat++) {
        foreach (['2026-11-24_imagem_enquadramentos_3d.sql','2026-11-25_fluxo_angulos.sql'] as $migration) {
            executeSql($db,file_get_contents(__DIR__.'/../sql/'.$migration));
        }
    }
    expect(true,'Migrations reaplicadas ao DDL do backup');
    $db->query("INSERT INTO obra (idobra,nome_obra,nomenclatura,status_obra) VALUES (1,'Fixture A','QA',0)");
    $db->query("INSERT INTO colaborador (idcolaborador,nome_colaborador) VALUES (1,'Finalizador A'),(2,'Novo responsável'),(21,'Direção')");
    $db->query("INSERT INTO status_imagem VALUES (1,'P00'),(2,'R00'),(3,'R01')");
    $db->query("INSERT INTO funcao (idfuncao,nome_funcao,limite) VALUES (4,'Finalização',3),(5,'Pós-produção',2)");
    $db->query("INSERT INTO imagens_cliente_obra (idimagens_cliente_obra,cliente_id,obra_id,imagem_nome,status_id,antecipada,dias_trabalhados,clima)
        VALUES (10,1,1,'Fachada A',1,0,0,''),(20,1,1,'Fachada B',1,0,0,''),(30,1,1,'Fachada ambígua',2,0,0,'')");
    $db->query("INSERT INTO funcao_imagem (idfuncao_imagem,imagem_id,colaborador_id,funcao_id,status)
        VALUES (100,10,1,4,'Não iniciado'),(200,20,1,4,'Em aprovação'),(300,30,1,4,'Não iniciado')");
    $db->query("INSERT INTO mapa_modelos_3d (id,obra_id,nome,arquivo) VALUES (7,1,'Fixture','qa.glb')");
    $db->query("INSERT INTO mapa_modelo_3d_versoes (id,modelo_id,numero,arquivo,nome_original,tamanho_bytes,sha256) VALUES
        (71,7,1,'qa.glb','qa.glb',10,REPEAT('a',64)),(72,7,2,'qa2.glb','qa2.glb',10,REPEAT('b',64))");
    $matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
    $pose=$matrix;
    [$pose[12],$pose[13],$pose[14]]=[12.3,4.56,-7.89];
    $state=['schema'=>1,'source'=>'orbit','vertical'=>false,'unit'=>'m','projection'=>'perspective',
        'local'=>$pose,'modelToScene'=>$matrix,'focal'=>35,'aspect'=>1.0,'height'=>1.65,'roll'=>0,'shiftY'=>0,'fov'=>60,
        'solar'=>['enabled'=>false,'config'=>null]];
    $photo=$directory.'/origem.jpg';
    $bitmap=imagecreatetruecolor(2048,2048);
    imagejpeg($bitmap,$photo);
    unset($bitmap);
    $media=['file'=>$photo,'width'=>2048,'height'=>2048,'hash'=>hash_file('sha256',$photo)];
    $take=['operacao'=>'criar','imagem_id'=>10,'versao_id'=>71,'nome'=>'Primeiro enquadramento',
        'chave'=>'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa','composicao'=>$state];
    $_SESSION=['logado'=>true,'idusuario'=>7,'idcolaborador'=>1,'nivel_acesso'=>1];
    $first=enq_write($db,1,1,false,$take,$media);
    expect($first===enq_write($db,1,1,false,$take,$media),'Salvar é idempotente');
    expect(file_exists(enq_capture_path(1,$first,$media['hash']))&&file_exists(enq_capture_path(1,$first,$media['hash'],'miniatura')),
        'Captura e miniatura persistidas');
    expect(flow_angulo_contexto($db,10)['status']==='Não iniciado','Rascunho não avança a tarefa');
    $take['chave']='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
    $take['versao_id']=72;
    $second=enq_write($db,1,1,false,$take,$media);
    $envelope=['imagem_id'=>10,'enquadramentos'=>[$first,$second],'chave'=>'cccccccc-cccc-4ccc-cccc-cccccccccccc'];
    $sent=enq_submit($db,1,1,$envelope);
    expect($sent['indice_envio']===1 && count($sent['historicos'])===2,'Duas versões no mesmo envio');
    expect(!empty(enq_submit($db,1,1,$envelope)['repetido']),'Retry de envio preserva número e mídia');
    $envelope['chave']='dddddddd-dddd-4ddd-dddd-dddddddddddd';
    reject(fn()=>enq_submit($db,1,1,$envelope),'Segundo envio ativo bloqueado');
    $take['chave']='eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee';
    $draft=enq_write($db,1,1,false,$take,$media);
    $db->query('UPDATE funcao_imagem SET colaborador_id=2 WHERE idfuncao_imagem=100');
    reject(fn()=>enq_write($db,1,1,false,$take,$media),'Atribuição anterior perde escrita');
    $take['chave']='ffffffff-ffff-4fff-ffff-ffffffffffff';
    $replacement=enq_write($db,1,2,false,$take,$media);
    expect($replacement!==$draft,'Novo finalizador cria rascunho durante revisão');
    $candidate=$sent['historicos'][0];
    $decide=['imagem_id'=>10,'funcao_imagem_id'=>100,'historico_id'=>$candidate,'acao'=>'escolhido','observacao'=>'',
        'status_funcao_atual'=>'Em aprovação','statusNovo'=>'Não iniciado','statusIdR00'=>2,'responsavelColab'=>1,
        'colaborador_id'=>2,'obra_id'=>1,'funcao_id'=>4,'imagem_nome'=>'Fixture A','funcao_nome'=>'Finalização','obra_nome'=>'QA'];
    $logs=[];
    reject(fn()=>flow_review_decide_angle($db,$decide,$logs),'Finalizador sem competência não decide');
    $_SESSION=['logado'=>true,'idusuario'=>1,'idcolaborador'=>21,'nivel_acesso'=>1];
    $decide['responsavelColab']=21;
    $details=enq_review_detail($db,1,10);
    expect($details['pode_decidir'] && count($details['propostas'])===2,'Review lê propostas 3D sem GLB');
    flow_review_decide_angle($db,$decide,$logs);
    expect(!empty(flow_review_decide_angle($db,$decide,$logs)['repetida']),'Retry de escolha não duplica a decisão');
    $competing=array_replace($decide,['historico_id'=>$sent['historicos'][1]]);
    reject(fn()=>flow_review_decide_angle($db,$competing,$logs),'Proposta concorrente no mesmo envio não substitui escolha');
    $ctx=flow_angulo_contexto($db,10);
    expect($ctx['etapa']==='R00' && (int)flow_angulo_escolha($db,10,$ctx)['historico_id']===$candidate,'Escolha única avança para R00');
    $listed = array_column(enq_list($db, 1, 7)['imagens'], null, 'id')[10];
    expect((int)$listed['escolha_historico_id'] === $candidate && (int)$listed['escolha_preview'] === $first,
        'A Central recebe a captura escolhida mesmo com enquadramentos mais recentes');
    expect(!mp_row($db,'SELECT id FROM angulos_imagens WHERE imagem_id=10'),'Mídia privada não entra no leitor externo de ângulos');
    expect((bool)mp_row($db,'SELECT arquivado_em FROM imagem_enquadramentos_3d WHERE id=? AND arquivado_em IS NOT NULL','i',[$draft]),
        'Rascunhos restantes arquivados');
    $job=(int)mp_row($db,'SELECT id FROM flow_angulo_decisao WHERE imagem_id=10')['id'];
    expect(flow_angulo_publicar_job($db,10,$job,static fn()=>['clientes'=>true,'vps'=>false])==='pendente','VPS pendente após NAS concluído');
    $db->query("UPDATE flow_angulo_decisao SET tentar_em=NOW() WHERE id=$job");
    expect(flow_angulo_publicar_job($db,10,$job,static function ($db,$image,$id,$path,$note,$actor,$logs,$job) {
        expect((int)$job['publicado_nas']===1,'Retry conserva sucesso do NAS');
        return ['clientes'=>true,'vps'=>true];
    })==='publicado','Retry conclui publicação');
    $next=$sent['historicos'][1];
    flow_angulo_alterar_escolha($db,10,100,$candidate,$next,'Ajuste de direção');
    expect((int)flow_angulo_escolha($db,10,flow_angulo_contexto($db,10))['historico_id']===$next,'Troca apenas a escolha vigente');
    $listed = array_column(enq_list($db, 1, 7)['imagens'], null, 'id')[10];
    expect((int)$listed['escolha_historico_id'] === $next && (int)$listed['escolha_preview'] === $second,
        'A miniatura da Central acompanha a troca de escolha');
    $db->query("UPDATE flow_angulo_decisao SET tentar_em=NOW() WHERE id=$job");
    expect(flow_angulo_publicar_job($db,10,$job,static fn()=>throw new RuntimeException('Não deve publicar'))==='superado','Publicação obsoleta descartada');
    $db->query("INSERT INTO render_alta (imagem_id,status_id,status) VALUES(10,2,'Na fila')");
    reject(fn()=>flow_angulo_alterar_escolha($db,10,100,$next,null,'Teste de fila'),'Reabertura bloqueada com render em fila');
    $db->query("UPDATE render_alta SET status='Em andamento' WHERE imagem_id=10");
    reject(fn()=>flow_angulo_alterar_escolha($db,10,100,$next,null,'Teste de execução'),'Reabertura bloqueada com render em andamento');
    $db->query("UPDATE render_alta SET status='Finalizado' WHERE imagem_id=10");
    reject(fn()=>flow_angulo_alterar_escolha($db,10,100,$next,null,'Teste de render concluído'),'Render concluído permanece restrito');
    $db->query("UPDATE render_alta SET excluido_em=NOW() WHERE imagem_id=10");
    $db->query("INSERT INTO funcao_imagem (imagem_id,colaborador_id,funcao_id,status) VALUES (10,2,5,'Em andamento')");
    reject(fn()=>flow_angulo_alterar_escolha($db,10,100,$next,null,'Teste de pós'),'Reabertura bloqueada com pós em andamento');
    $db->query("UPDATE funcao_imagem SET status='Finalizado' WHERE imagem_id=10 AND funcao_id=5");
    reject(fn()=>flow_angulo_alterar_escolha($db,10,100,$next,null,'Teste de pós concluída'),'Pós concluída permanece restrita');
    $db->query("UPDATE funcao_imagem SET status='Não iniciado' WHERE imagem_id=10 AND funcao_id=5");
    $db->query("INSERT INTO entregas (id,status_id,tipo_entrega,obra_id) VALUES (901,2,'PADRAO',1)");
    $db->query("INSERT INTO entregas_itens (id,entrega_id,imagem_id,data_entregue) VALUES (911,901,10,NOW())");
    reject(fn()=>flow_angulo_alterar_escolha($db,10,100,$next,null,'Teste de entrega'),'Reabertura bloqueada depois de entrega aplicável');
    $db->query('UPDATE entregas_itens SET data_entregue=NULL WHERE id=911');
    $db->query('UPDATE imagens_cliente_obra SET status_id=3 WHERE idimagens_cliente_obra=10');
    reject(fn()=>flow_angulo_alterar_escolha($db,10,100,$next,null,'Teste de etapa'),'Reabertura bloqueada no R01');
    $db->query('UPDATE imagens_cliente_obra SET status_id=2 WHERE idimagens_cliente_obra=10');
    $db->query("UPDATE funcao_imagem SET status='Em andamento' WHERE idfuncao_imagem=100");
    flow_angulo_alterar_escolha($db,10,100,$next,null,'Novo ciclo');
    $ctx=flow_angulo_contexto($db,10);
    expect($ctx['etapa']==='P00' && !flow_angulo_escolha($db,10,$ctx)['historico_id'],'Reabertura permitida com Finalização em andamento');
    $origin=mp_row($db,'SELECT * FROM imagem_enquadramentos_3d WHERE id=?','i',[$second]);
    $copy=array_replace($take,['operacao'=>'duplicar','id'=>$second,'revisao'=>(int)$origin['revisao'],
        'chave'=>'d3124567-aaaa-4bbb-bbbb-bbbbbbbbbbbb']);
    $copyId=enq_write($db,1,2,false,$copy,$media);
    $resend=enq_submit($db,1,2,['imagem_id'=>10,'enquadramentos'=>[$copyId],'chave'=>'d3124567-cccc-4ddd-aaaa-bbbbbbbbbbbb']);
    expect($resend['indice_envio']===2,'Reabertura inicia novo ciclo numerado');
    $source=mp_row($db,'SELECT * FROM imagem_enquadramentos_3d WHERE id=?','i',[$copyId]);
    $derive=array_replace($take,['operacao'=>'sugerir_e_escolher','id'=>$copyId,'revisao'=>(int)$source['revisao'],
        'chave'=>'d3124567-eeee-4fff-aaaa-bbbbbbbbbbbb']);
    $derived=enq_write($db,1,21,false,$derive,$media);
    $saved=mp_row($db,'SELECT origem_id,autor_id,historico_id FROM imagem_enquadramentos_3d WHERE id=?','i',[$derived]);
    $current=flow_angulo_escolha($db,10,flow_angulo_contexto($db,10));
    expect((int)$saved['origem_id']===$copyId && (int)$saved['autor_id']===21 && $current['historico_id']===$saved['historico_id'],
        'Derivação e escolha são atômicas e preservam o original');
    $db->query("INSERT INTO historico_aprovacoes_imagens (funcao_imagem_id,imagem,indice_envio) VALUES
        (200,'qa-toon.jpg',1),(300,'qa-legado-1.jpg',1),(300,'qa-legado-2.jpg',1)");
    $traditional=(int)$db->insert_id;
    $db->query("INSERT INTO angulos_imagens (imagem_id,historico_id,liberada,sugerida) VALUES
        (30,".($traditional+1).",1,0),(30,".($traditional+2).",1,1)");
    expect(flow_angulo_escolha($db,30,flow_angulo_contexto($db,30))['ambiguo'],'Escolhas legadas ambíguas preservadas');
    $legacy=array_replace($decide,['imagem_id'=>20,'funcao_imagem_id'=>200,'historico_id'=>$traditional,
        'acao'=>'ajustes','observacao'=>'Rever a fachada','statusNovo'=>'Ajuste','statusIdR00'=>0]);
    flow_review_decide_angle($db,$legacy,$logs);
    $ctx=flow_angulo_contexto($db,20);
    expect($ctx['etapa']==='P00'&&$ctx['status']==='Ajuste','Toon tradicional recebe pedido de ajustes no P00');
    testParallelChoice($db,$schema);
    if (getenv('FLOW_ANGLE_QA_PHP_CGI')) {
        require_once __DIR__.'/flow_angulo_http_fixture.php';
        flowAngleCheckHttp($db,$schema,$port,$directory,$state,$photo);
    }
} finally {
    $db->query("DROP DATABASE `$schema`");
    if (isset($photo) && is_file($photo)) unlink($photo);
}
