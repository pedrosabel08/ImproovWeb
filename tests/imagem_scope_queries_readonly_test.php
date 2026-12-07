<?php
declare(strict_types=1);
require_once __DIR__.'/../scripts/now_bio_119/common.php';
require_once __DIR__.'/../helpers/imagem_scope_order.php';
$db=nb_db(nb_env());$db->query('START TRANSACTION READ ONLY');$cases=[];
$text=file_get_contents(__DIR__.'/../Dashboard/infosObra.php');preg_match('/\$sqlImagens\s*=\s*"(.*?)";/s',$text,$m);nb_assert(isset($m[1]),'SQL Dashboard ausente.');$cases[]=['Dashboard/infosObra.php',$m[1],[119],'ico'];
$text=file_get_contents(__DIR__.'/../Dashboard/planned_function_helpers.php');preg_match_all('/\$sql(?:Images|Planned)\s*=\s*"(.*?)";/s',$text,$matches);
foreach($matches[1] as $sql)if(str_contains($sql,'$scopeOrder'))$cases[]=['Dashboard/planned_function_helpers.php',$sql,[119],'ico'];
$text=file_get_contents(__DIR__.'/../Entregas/get_imagens.php');preg_match('/\$stmt\s*=\s*\$conn->prepare\("(SELECT.*?)"\);/s',$text,$m);nb_assert(isset($m[1]),'SQL Entregas ausente.');$cases[]=['Entregas/get_imagens.php',$m[1],[2,119,2,2,2],'ico'];
$text=file_get_contents(__DIR__.'/../FlowDrive/getImagensObra.php');preg_match('/\$sql\s*=\s*"(SELECT.*?)";/s',$text,$m);nb_assert(isset($m[1]),'SQL FlowDrive ausente.');$cases[]=['FlowDrive/getImagensObra.php',$m[1],[],'imagens_cliente_obra'];
nb_assert(count($cases)===6,'Esperadas seis consultas reais.');$results=[];
try{foreach($cases as [$file,$sql,$params,$alias]){
    $sql=strtr($sql,['$scopeOrder'=>flow_imagem_scope_order_sql($alias),'$obra_id'=>'119','$tiposStr'=>"'Fachada','Imagem Interna','Unidade','Imagem Externa','Planta Humanizada'"]);
    nb_assert(!str_contains($sql,'$'),'Variável SQL não resolvida.');$rows=nb_rows($db,$sql,$params);$results[]=['file'=>$file,'rows'=>count($rows),'status'=>'PASS'];
}}finally{$db->rollback();}
if(isset($argv[1]))nb_write($argv[1].'/queries-readonly-test.json',$results);
echo 'OK: seis consultas reais das interfaces executadas em READ ONLY.'."\n";
