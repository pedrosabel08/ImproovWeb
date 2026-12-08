<?php
/** CLI-only, synthetic UI fixture. No DB, sessions, workers or live requests. */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
ob_start();
?>
<!doctype html><html lang="pt-BR" data-theme="dark"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<?php require __DIR__.'/../../includes/page-head.php'; ?>
<link rel="stylesheet" href="../Render/style.css"><link rel="stylesheet" href="../Render/center.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/sweetalert2@11/dist/sweetalert2.min.css">
<style>body{margin:0}.container.render-center{margin:0;width:100%;height:100dvh;box-sizing:border-box}.qa-controls{display:flex;flex-wrap:wrap;gap:12px;padding:12px 0;font:13px sans-serif}.qa-controls select{color:inherit;background:var(--bg-input)}.qa-controls label{color:var(--text-secondary)}.render-ef-dialog{display:none}</style>
</head><body><main class="container render-center">
<div class="qa-controls"><strong>Homologação sintética · sem acesso ao Deadline</strong>
<label for="qaScenario">Cenário</label><select id="qaScenario"><option value="normal">Fila operacional</option><option value="batch">Autorização em lote</option><option value="partial">Cobertura parcial</option><option value="empty">Fila vazia</option><option value="offline">Worker indisponível</option><option value="communication">Erro de comunicação</option></select>
<label for="qaTheme">Tema</label><select id="qaTheme"><option value="dark">Dark</option><option value="light">Light</option></select>
<label><input id="qaFailure" type="checkbox">Falhar operação da imagem 2</label></div>
<span id="preparationCount" hidden></span><div class="render-ef-dialog" data-csrf="test-only"></div>
<?php require __DIR__.'/../preparation-panel.php'; ?>
</main><script src="https://cdn.jsdelivr.net/npm/sweetalert2@11"></script>
<script>
const seed=[
 {id:1,imagem_nome:'1.QA_TEST Living integrado',estado:'PRONTO',resolution:'5000 × 2813',solicitacao_id:11,render_origem_id:101,request_status:'PRONTO'},
 {id:2,imagem_nome:'2.QA_TEST Espaço de convivência',estado:'IMPEDIMENTO',communication:{title:'Falha ao recuperar as configurações',description:'A última tentativa não conseguiu recuperar as configurações do render aprovado.',guidance:'Tente recuperar novamente ou utilize o envio tradicional.',action:'recover',details:{'Código':'CAPTURA_ERRO','Tentativa':302,'Estado da captura':'ERRO','Motivo técnico original':'Exportação original indisponível.'}}},
 {id:3,imagem_nome:'3.QA_TEST Vista do rooftop',estado:'EM_PREPARACAO',reprocessar:1,processing_message:'Reprocessamento solicitado. Aguardando análise do worker.'},
 {id:4,imagem_nome:'4.QA_TEST Fachada principal',estado:'RECONCILIACAO',solicitacao_id:14,render_origem_id:104,request_status:'ATENCAO',operational_message:'A submissão pode ter sido recebida pelo Deadline. Confira o mesmo Job na Gestão de Renders.'}
];
let records=seed.map(i=>({...i,nomenclatura:'QA_TEST',entrega_id:900,plan_hash:'test-plan',mensagem:'Motivo original preservado',audit:[],evidence:{},can_discard:i.id<3,can_reprocess:i.id<3,can_restore:false}));
window.fetch=async(endpoint,options={})=>{
 const data=options.body ? new URLSearchParams(options.body) : new URLSearchParams(String(endpoint).split('?')[1]||'');
 let result={status:'sucesso'};let status=200;
 if(options.method==='POST'){
  const item=records.find(i=>String(i.id)===data.get('id')||String(i.solicitacao_id)===data.get('request_id'));
  if(!item) return {ok:false,json:async()=>({status:'erro',message:'Registro de teste indisponível.'})};
  const action=data.get('action');
  if(document.getElementById('qaFailure').checked && item.id===2){result={status:'erro',message:'Falha individual simulada; registro preservado.'};status=409;}
  else if(action==='discard'){item.estado='DESCARTADO';item.can_restore=true;item.can_discard=false;item.can_reprocess=false;}
  else if(action==='restore'){item.estado='IMPEDIMENTO';item.reprocessar=1;item.can_restore=false;}
  else if(action==='confirm'){item.estado='AGUARDANDO_SUBMISSAO';item.can_discard=false;item.can_reprocess=false;item.operational_message='Envio autorizado. Aguardando worker.';}
  else {item.reprocessar=1;item.can_reprocess=false;item.processing_message='Nova análise solicitada. O motivo original foi preservado.';}
  item.audit.push({action,actor:7,at:'2026-12-08 12:00:00'});
 } else {
  const scenario=document.getElementById('qaScenario').value;
  if(scenario==='batch' && !records.some(i=>i.id===5))records.push({...records[0],id:5,imagem_nome:'5.QA_TEST Academia',solicitacao_id:15,render_origem_id:105,audit:[]});
  if(scenario==='communication')throw new Error('Falha de comunicação simulada.');
  result={status:'sucesso',schema_ready:true,lifecycle_ready:true,updated_at:'2026-12-08 12:00:00',worker:{online:scenario!=='offline',enabled:true,health:{state:'OPERACIONAL'}},items:scenario==='empty'?[]:records.filter(i=>(i.estado==='DESCARTADO')===(data.get('view')==='discarded'))};
  if(data.get('action')==='coverage'){
   const closed=[['DISPENSADO','6.QA_TEST Fotomontagem aérea'],['NAO_APLICAVEL','7.QA_TEST Planta do térreo'],['NAO_APLICAVEL','8.QA_TEST Planta tipo'],['NAO_APLICAVEL','9.QA_TEST Planta do lazer']].map(([estado,imagem_nome],n)=>({id:6+n,estado,imagem_nome,nomenclatura:'QA_TEST',entrega_id:900,operational_message:estado==='DISPENSADO'?'Saídas aprovadas conferidas em alta resolução.':'Planta Humanizada não utiliza a preparação automática.'}));
   result.items=[...records,...closed].map(i=>({...i,id:'coverage-'+i.id,can_discard:false,can_restore:false,can_reprocess:false,solicitacao_id:null}));
   if(scenario==='partial')result.items[0].estado='NAO_ANALISADA';
   const counts={};result.items.forEach(i=>counts[i.estado]=(counts[i.estado]||0)+1);
   result.coverage={900:{total:result.items.length,analyzed:result.items.length-(scenario==='partial'?1:0),complete:scenario!=='partial',counts}};
   result.next_before=null;
  }
 }
 return {ok:status===200,json:async()=>structuredClone(result)};
};
document.getElementById('renderPreparation').hidden=false;
document.getElementById('qaTheme').addEventListener('change',e=>document.documentElement.dataset.theme=e.target.value);
document.getElementById('qaScenario').addEventListener('change',()=>window.refreshRenderPreparations());
</script><script src="../assets/js/thinking-orbs.js"></script><script src="../Render/render-preparation.js"></script>
</body></html>
<?php
$html=ob_get_clean();
$root=dirname(__DIR__,2).'/.tmp_ef_ui';
if (!is_dir($root)) { mkdir($root,0700,true); }
file_put_contents($root.'/index.html',$html);
echo "Synthetic UI fixture: .tmp_ef_ui/index.html\n";
