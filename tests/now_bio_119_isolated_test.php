<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
require_once __DIR__.'/../scripts/now_bio_119/transaction.php';
require_once __DIR__.'/../scripts/now_bio_119/rollback.php';
$bundle=$argv[1]??(__DIR__.'/../output/now_bio_119_phase_b_preflight');
$fixture=json_decode(file_get_contents($bundle.'/isolated-fixture.json'),true,512,JSON_THROW_ON_ERROR);
$baseline=json_decode(file_get_contents($bundle.'/database-backup.json'),true,512,JSON_THROW_ON_ERROR)['tables'];
$schema=json_decode(file_get_contents($bundle.'/schema-backup.json'),true,512,JSON_THROW_ON_ERROR);
$read=fn($f)=>json_decode(file_get_contents($bundle.'/'.$f),true,512,JSON_THROW_ON_ERROR);
mysqli_report(MYSQLI_REPORT_ERROR|MYSQLI_REPORT_STRICT);
// No environment connection settings accepted: this test can only reach localhost.
$db=new mysqli('127.0.0.1','root','',null,34319);$db->set_charset('utf8mb4');
$identity=nb_rows($db,'SELECT @@datadir dir,@@port port,@@bind_address address,@@event_scheduler events,VERSION() version')[0];
$expected=realpath(__DIR__.'/../output/now_bio_119_isolated/data');
nb_assert($expected!==false&&strcasecmp((string)realpath($identity['dir']),$expected)===0&&(int)$identity['port']===34319&&$identity['address']==='127.0.0.1'&&$identity['events']==='OFF','Instância não corresponde ao isolamento esperado.');
$reuse=in_array('--exercise-existing',$argv,true);
$exists=(bool)nb_rows($db,"SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='flowdb'");
nb_assert($reuse?$exists:!$exists,'Fixture existente: use somente a opção explícita de reensaio.');
if(!$reuse)$db->query('CREATE DATABASE flowdb CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');$db->select_db('flowdb');
$stage='schema';$foreignKeys=[];$inserted=0;
try{
 if(!$reuse){
 $db->query("SET SESSION sql_mode='NO_ENGINE_SUBSTITUTION'");
 foreach($fixture['ddl'] as $table=>$ddl){
  // Build all empty tables first; add the actual foreign keys before testing DML.
  $lines=explode("\n",$ddl);$keep=[];
  foreach($lines as $line){if(preg_match('/^\s*CONSTRAINT .*FOREIGN KEY /',$line)){$foreignKeys[]=[$table,rtrim(trim($line),',')];continue;}$keep[]=$line;}
  $ddl=implode("\n",$keep);$ddl=preg_replace('/,\s*\n\)/',"\n)",$ddl);$db->query($ddl);
 }
 $stage='rows';
 foreach($fixture['tables'] as $table=>$rows)foreach($rows as $row){
  foreach($row as $column=>&$value){if(preg_match('/(?:VIRTUAL|STORED) GENERATED/',$schema['columns'][$table][$column]['EXTRA']??'')){unset($row[$column]);continue;}if(is_array($value)&&isset($value['__base64']))$value=base64_decode($value['__base64'],true);}unset($value);
  $sql='INSERT INTO '.nb_ident($table).' ('.implode(',',array_map('nb_ident',array_keys($row))).') VALUES ('.implode(',',array_fill(0,count($row),'?')).')';
  $stmt=$db->prepare($sql);$stmt->execute(array_values($row));$inserted++;
 }
 $stage='foreign_keys';foreach($foreignKeys as [$table,$fk])$db->query('ALTER TABLE '.nb_ident($table).' ADD '.$fk);
 $stage='triggers';
 foreach($fixture['triggers'] as $trigger)$db->query('CREATE TRIGGER '.nb_ident($trigger['TRIGGER_NAME']).' '.$trigger['ACTION_TIMING'].' '.$trigger['EVENT_MANIPULATION'].' ON '.nb_ident($trigger['EVENT_OBJECT_TABLE']).' FOR EACH ROW '.$trigger['ACTION_STATEMENT']);
 }else{
  $foreignKeys=nb_rows($db,"SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='flowdb'");
  nb_assert(count($foreignKeys)===529,'FKs da fixture incompletas.');
  nb_assert((int)nb_rows($db,'SELECT COUNT(*) n FROM imagens_cliente_obra WHERE obra_id=119')[0]['n']===51,'Reensaio exige o estado original da obra.');
  $inserted=array_sum(array_map('count',$fixture['tables']));
 }
 $db->query("SET SESSION sql_mode='STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'");
 $stage='migration';$map=$read('mapping.json');$manifest=$read('file-manifest.json');
 $result=nb_apply_database($db,$baseline,$map,$manifest,[
  'phase_b_user_confirmed'=>true,'exclusive_obra_119_window'=>true,'all_15_destinations_sha256_verified'=>true,'decisions_7_9_paused'=>true,
  'reference'=>$bundle.'/reference.txt','tax_percent'=>'0.00','persist_before_commit'=>function($s)use($bundle){nb_write($bundle.'/isolated-precommit.json',$s);}
 ]);
 $checks=[];
 $checks['images']=(int)nb_rows($db,'SELECT COUNT(*) n FROM imagens_cliente_obra WHERE obra_id=119')[0]['n'];
 $checks['functions']=(int)nb_rows($db,'SELECT COUNT(*) n FROM funcao_imagem WHERE imagem_id IN (SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE obra_id=119)')[0]['n'];
 $checks['planned']=(int)nb_rows($db,'SELECT COUNT(*) n FROM imagem_funcao_planejada WHERE imagem_id IN (SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE obra_id=119)')[0]['n'];
 $checks['photo']=(int)nb_rows($db,'SELECT COUNT(*) n FROM fotografico_plano_imagem WHERE versao_id=21')[0]['n'];
 nb_assert($checks===['images'=>43,'functions'=>15,'planned'=>205,'photo'=>36],'Contagens inesperadas no ensaio.');
 $checks['hold_preserved']=nb_rows($db,'SELECT status FROM funcao_imagem WHERE idfuncao_imagem=121077')[0]['status']==='HOLD';nb_assert($checks['hold_preserved'],'HOLD recente perdido.');
 $stage='repeat_guard';$refused=false;try{nb_apply_database($db,$baseline,$map,$manifest,['phase_b_user_confirmed'=>true,'exclusive_obra_119_window'=>true,'all_15_destinations_sha256_verified'=>true,'decisions_7_9_paused'=>true,'reference'=>$bundle.'/reference.txt','tax_percent'=>'0.00']);}catch(RuntimeException $e){$refused=str_contains($e->getMessage(),'Conjunto atual de IDs');}nb_assert($refused,'Segunda aplicação não foi recusada pelo mapa de IDs.');
 $stage='rollback_snapshot';$after=[];
 foreach(['imagens_cliente_obra','obra_item_financeiro','imagem_comercial','arquivos','fotografico_plano_imagem','fotografico_evento'] as $table){$where=in_array($table,['fotografico_plano_imagem','fotografico_evento'],true)?($table==='fotografico_evento'?'plano_id=20':'versao_id=21'):'obra_id=119';$after[$table]=nb_rows($db,'SELECT * FROM '.nb_ident($table).' WHERE '.$where);}
 foreach(['arquivo_log','historico_aprovacoes_imagens'] as $table)$after[$table]=nb_rows($db,'SELECT * FROM '.nb_ident($table).' WHERE funcao_imagem_id IN (SELECT idfuncao_imagem FROM funcao_imagem WHERE imagem_id IN (SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE obra_id=119))');
 $stage='rollback';nb_rollback_database($db,$baseline,$after,$result['new_ids'],['rollback_user_confirmed'=>true,'exclusive_obra_119_window'=>true,'old_physical_paths_verified'=>true]);
 $checks['rollback_images']=(int)nb_rows($db,'SELECT COUNT(*) n FROM imagens_cliente_obra WHERE obra_id=119')[0]['n'];nb_assert($checks['rollback_images']===51,'Rollback não restaurou contagem.');
 $canonical=static function($rs){$v=array_map('serialize',$rs);sort($v);return $v;};
 foreach(['imagem_funcao_planejada','historico_imagens','funcao_imagem'] as $table){$live=nb_rows($db,'SELECT * FROM '.nb_ident($table).' WHERE imagem_id IN (SELECT idimagens_cliente_obra FROM imagens_cliente_obra WHERE obra_id=119)');nb_assert($canonical($live)===$canonical($baseline[$table]),'Rollback divergiu: '.$table);}
 $stage='injected_failure';$injected=false;
 try{nb_apply_database($db,$baseline,$map,$manifest,[
  'phase_b_user_confirmed'=>true,'exclusive_obra_119_window'=>true,'all_15_destinations_sha256_verified'=>true,'decisions_7_9_paused'=>true,
  'reference'=>$bundle.'/reference.txt','tax_percent'=>'0.00','persist_before_commit'=>function(){throw new RuntimeException('NB_ISOLATED_INJECTED_FAILURE');}
 ]);}catch(RuntimeException $e){$injected=$e->getMessage()==='NB_ISOLATED_INJECTED_FAILURE';}
 nb_assert($injected,'Falha de teste não foi atingida.');
 $restored=nb_rows($db,'SELECT * FROM imagens_cliente_obra WHERE obra_id=119 ORDER BY idimagens_cliente_obra');
 $original=$baseline['imagens_cliente_obra'];usort($original,fn($a,$b)=>(int)$a['idimagens_cliente_obra']<=>(int)$b['idimagens_cliente_obra']);
 nb_assert($restored===$original,'Falha antes do commit deixou alterações persistidas.');$checks['injected_failure_rolled_back']=true;
 nb_write($bundle.'/isolated-test.json',['result'=>'PASS','identity'=>$identity,'tables'=>count($fixture['ddl']),'restored_rows'=>$inserted,'foreign_keys'=>count($foreignKeys),'triggers'=>count($fixture['triggers']),'checks'=>$checks,'repeat_refused'=>$refused,'source_writes'=>false]);
 echo json_encode(['result'=>'PASS','checks'=>$checks,'repeat_refused'=>$refused],JSON_UNESCAPED_UNICODE)."\n";
}catch(Throwable $e){nb_write($bundle.'/isolated-test.json',['result'=>'FAIL','stage'=>$stage,'class'=>get_class($e),'message'=>$e->getMessage(),'code'=>$e->getCode(),'source_writes'=>false]);fwrite(STDERR,$stage.': '.$e->getMessage()."\n");exit(1);}
