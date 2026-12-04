<?php
declare(strict_types=1);
require_once __DIR__.'/../scripts/now_bio_119/plan.php';
require_once __DIR__.'/../helpers/imagem_scope_order.php';
$out=$argv[1]??(__DIR__.'/../output/now_bio_119_phase_a_v3');
$read=fn($name)=>json_decode(file_get_contents($out.'/'.$name),true,512,JSON_THROW_ON_ERROR);
$tables=$read('database-backup.json')['tables'];$map=$read('mapping.json');$files=$read('file-manifest.json');
$r=nb_rehearse($tables,$map,$files);
nb_assert($r['final_images']===43 && count($map)===43,'Contagem inválida.');
nb_assert($r['operations']['update:imagens_cliente_obra']===37,'Esperadas 37 renomeações.');
nb_assert($r['operations']['delete:imagens_cliente_obra']===13,'Esperadas 13 exclusões.');
nb_assert($r['operations']['create_image:imagens_cliente_obra']===5,'Esperados cinco cadastros.');
nb_assert(count($tables['funcao_imagem'])===15,'Snapshot de funções inesperado.');
nb_assert(array_values(array_filter(array_column($map,'id')))===array_values(array_filter(NB_IDS)),'IDs preservados incorretos.');
foreach($files as $f){
    if($f['table']==='arquivo_log')nb_assert(str_ends_with($f['destination'],'-P00.max'),'Revisão histórica alterada.');
    if($f['table']==='arquivos')nb_assert(basename($f['source'])===basename($f['destination']),'Nome interno do SKP alterado.');
}
$rejected=0;
try{$bad=$tables;$bad['funcao_imagem'][]=['imagem_id'=>3200];nb_operations($bad,$map,$files);}catch(RuntimeException){$rejected++;}
try{$bad=$tables;$bad['obra_item_financeiro'][6]['receita']='10.00';nb_operations($bad,$map,$files);}catch(RuntimeException){$rejected++;}
try{$bad=$tables;$bad['fotografico_plano_versao'][0]['status']='PUBLICADO';nb_operations($bad,$map,$files);}catch(RuntimeException){$rejected++;}
try{nb_plan($out.'/reference.txt',[]);}catch(Throwable){$rejected++;}
try{flow_imagem_scope_order_sql('ico; DELETE');}catch(InvalidArgumentException){$rejected++;}
nb_assert($rejected===5,'Uma pré-condição insegura não foi recusada.');
echo "OK: mapa 43, preservação 38/15, exclusão 13, criação 5, nomes, arquivos e cinco recusas de segurança.\n";
