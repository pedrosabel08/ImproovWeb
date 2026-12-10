<?php
// Pure fixtures only: no connection, filesystem mutation or Deadline command.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../render_ef_approval.php';
require_once __DIR__ . '/../../helpers/render_ef_complementos_helper.php';

$checks = 0;
function high_verify(bool $value, string $message): void
{
    global $checks;
    if (!$value) { throw new RuntimeException($message); }
    $checks++;
}
function high_blocked(callable $call, string $message): void
{
    try { $call(); } catch (RuntimeException $e) { high_verify(true, $message); return; }
    throw new RuntimeException('Expected rejection: ' . $message);
}
$render = ['idrender_alta'=>20, 'imagem_id'=>10, 'status'=>'Em aprovação', 'deadline_job_id'=>str_repeat('b',24), 'finalidade'=>'ALTA_MANUAL', 'excluido_em'=>null];
$request = ['id'=>1, 'imagem_id'=>10, 'render_ef_id'=>20, 'render_origem_id'=>10, 'origem_tentativa_id'=>100, 'origem_job_id'=>str_repeat('a',24), 'novo_job_id'=>str_repeat('b',24), 'preparacao_origem'=>'MANUAL_ALTA'];
$source = ['idrender_alta'=>10, 'imagem_id'=>10, 'status'=>'Aprovado', 'tentativa_aprovada_id'=>100, 'deadline_job_id'=>str_repeat('a',24), 'finalidade'=>'PRODUCAO', 'excluido_em'=>null, 'stage_name'=>'R02'];
$attempt = ['id'=>100, 'render_id'=>10, 'imagem_id'=>10, 'status'=>'APROVADA', 'deadline_job_id'=>str_repeat('a',24)];
$check = static fn($r=null, $q=null, $s=null, $a=null, $v=null) => render_manual_high_approval_evidence($r ?? $render, [$q ?? $request], $s ?? $source, $a ?? [$attempt], $v ?? [$source]);
$before = serialize([$render,$request,$source,$attempt]);
high_verify($check()['id']===1, 'R02 without EF delivery or customer decision permits technical approval');
high_verify($before===serialize([$render,$request,$source,$attempt]), 'policy preserves source data');
$legacy = $request; $legacy['preparacao_origem']='MANUAL';
high_blocked(fn()=>$check($render,$legacy), 'legacy manual is never relabeled as new manual high');
$automatic = $request; $automatic['preparacao_origem']='AUTOMATICA';
high_blocked(fn()=>$check($render,$automatic), 'automatic EF keeps independent policy');
$wrong = $request; $wrong['origem_tentativa_id']=101;
high_blocked(fn()=>$check($render,$wrong), 'different approved attempt blocks approval');
$wrong = $request; $wrong['origem_job_id']=str_repeat('c',24);
high_blocked(fn()=>$check($render,$wrong), 'different source Job blocks approval');
$wrong = $request; $wrong['novo_job_id']=str_repeat('c',24);
high_blocked(fn()=>$check($render,$wrong), 'different technical Job blocks approval');
$wrong = $source; $wrong['status']='Refazendo';
high_blocked(fn()=>$check($render,$request,$wrong), 'reopened source blocks approval');
$wrong = $source; $wrong['excluido_em']='2026-12-10 00:00:00';
high_blocked(fn()=>$check($render,$request,$wrong), 'archived source blocks approval');
$wrong = $source; $wrong['imagem_id']=11;
high_blocked(fn()=>$check($render,$request,$wrong), 'source from another image blocks approval');
$newer = $source; $newer['idrender_alta']=11; $newer['stage_name']='R03';
high_blocked(fn()=>$check($render,$request,$source,[$attempt],[$source,$newer]), 'new approved revision invalidates old high');
$ambiguous = $source; $ambiguous['idrender_alta']=11;
high_blocked(fn()=>$check($render,$request,$source,[$attempt],[$source,$ambiguous]), 'ambiguous approved revision blocks approval');
$technical = $source; $technical['idrender_alta']=20; $technical['finalidade']='ALTA_MANUAL';
high_verify($check($render,$request,$source,[$attempt],[$source,$technical])['id']===1, 'technical high never becomes a second production approval');
high_blocked(fn()=>render_manual_high_approval_evidence($render,[], $source,[$attempt],[$source]), 'missing request blocks approval');
high_blocked(fn()=>render_manual_high_approval_evidence($render,[$request,$request],$source,[$attempt],[$source]), 'ambiguous request blocks approval');
high_verify(!flow_ef_productive_request($request), 'manual high is excluded from productive MAX copy and assignment');
high_verify(flow_ef_productive_request($legacy) && flow_ef_productive_request($automatic) && flow_ef_productive_request([]), 'legacy EF requests remain compatible');
high_verify(strpos(FLOW_MANUAL_HIGH_TECHNICAL_NOTE,'cliente')===false, 'manual audit never asserts customer approval');
echo "$checks checks passed\n";
