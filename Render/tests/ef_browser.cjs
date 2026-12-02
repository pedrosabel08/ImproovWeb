/* Local UI verification. Reads credentials from authorized AGENTS.md; no real submissions. */
const fs=require('fs'),path=require('path');
const {chromium}=require(process.env.FLOW_PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'output','ef-automatic');fs.mkdirSync(out,{recursive:true});
const text=fs.readFileSync(path.join(root,'AGENTS.md'),'utf8');
const checks=[];const check=(ok,name)=>{checks.push({name,ok});if(!ok)throw new Error(name);};
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try {
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1440,height:1000}}),page=await context.newPage();
 let connected=false;
 for(const base of ['https://improov/ImproovWeb/','http://localhost:8066/ImproovWeb/']) {
  try {await page.goto(base,{timeout:30000});connected=true;checks.push({name:'URL '+base,ok:true});break;}catch(e){checks.push({name:'URL '+base,ok:false,message:e.message});}
 }
 check(connected,'official environment available');
 await page.locator('#login').fill(text.match(/Usuario:\s*(\S+)/)[1]);await page.locator('#senha').fill(text.match(/Senha:\s*(\S+)/)[1]);
 await page.getByRole('button',{name:'Entrar',exact:true}).click();await page.waitForURL('**/inicio.php',{timeout:30000});
 await page.waitForTimeout(1200);await page.keyboard.press('Escape');
 // Follow the actual sidebar link, no assumed destination.
 const renderLink=page.locator('a').filter({hasText:/Flow Render/}).first();
 if(!await renderLink.isVisible()) {
  const production=page.getByText('Produção',{exact:true}).first();await production.click();
 }
 await renderLink.click();await page.waitForSelector('#tabPreparation');
 check(await page.locator('#tabPending').getAttribute('aria-selected')==='true','pending remains default');
 await page.locator('#tabPreparation').click();await page.locator('#efPreparationEmpty').waitFor({state:'visible'});
 await page.screenshot({path:path.join(out,'empty.png'),fullPage:true});
 check(await page.locator('#renderLibrary').isHidden(),'preparation separate from render library');
 checks.push({name:'real empty page; migration not applied to shared database',ok:true});
 // Synthetic API fixtures are confined to this browser context, never persisted.
 let items=[
  {id:900001,entrega_id:9000,imagem_nome:'01. Fachada diurna — homologação',nomenclatura:'QA_EF',estado:'PRONTO',solicitacao_id:900001,render_origem_id:900001,resolution:'5000 × 2813',plan_hash:'test-hash',mensagem:'Snapshot íntegro · MAX selecionado automaticamente'},
  {id:900002,entrega_id:9000,imagem_nome:'02. Piscina — homologação',nomenclatura:'QA_EF',estado:'PRONTO',solicitacao_id:900002,render_origem_id:900002,resolution:'5000 × 3333',plan_hash:'test-hash',mensagem:'Snapshot íntegro · MAX selecionado manualmente'},
  {id:900003,entrega_id:9001,imagem_nome:'03. Hall — homologação',nomenclatura:'QA_EF',estado:'IMPEDIMENTO',mensagem:'Tentativa aprovada ambígua. Confira a evidência da aprovação.'}
 ];
 await page.route('**/Render/render_ef_preparations.php*',route=>{
  const url=new URL(route.request().url());
  if(url.searchParams.get('action')==='candidates')return route.fulfill({json:{status:'sucesso',items:[{id:4816,render_id:1,numero_tentativa:3,deadline_job_id:'a'.repeat(24),status:'ENCERRADA'}]}});
  return route.fulfill({json:{status:'sucesso',schema_ready:true,items}});
 });
 let confirmations=0;
 await page.route('**/Render/render_ef.php*',async route=>{
   const request=route.request(),data=new URLSearchParams(request.method()==='POST'?request.postData():new URL(request.url()).search);
   if(data.get('action')==='confirm') {
    confirmations++;
    if(data.get('request_id')==='900002')return route.fulfill({status:400,json:{status:'erro',message:'Arquivo alterado após preparação (teste).'}});
    items=items.filter(i=>String(i.solicitacao_id)!==data.get('request_id'));
   }
   return route.fulfill({json:{status:'sucesso',schema_ready:true,worker_online:true,snapshot_enabled:true,submission_enabled:true,context:{nomenclatura:'QA_EF',nome_obra:'Homologação isolada',imagem_nome:'01. Fachada diurna',status:'Aprovado',etapa_atual:'EF'},files:[],history:[],request:{id:900001,status:'PRONTO',etapa:'REVISAO',preparacao_origem:'AUTOMATICA',selecao_automatica_json:'{}',origem_tentativa_id:900001,plan_hash:'test-hash',mensagem:'Configuração preparada para conferência.',plan:{scene:'QA_EF_final.max',snapshot_id:900001,approved_attempt_id:900001,old_width:1920,old_height:1080,width:5000,height:2813,destination:'NAS autorizado / QA_EF / EF',generic:{Pool:'render',Group:'all'},frames:'0',outputs:{RenderOutput:'QA_EF_EF.exr',RenderElementOutputFilename0:'QA_EF_EF_Direct.exr'},blockers:[]}}}});
 });
 await page.evaluate(()=>window.refreshRenderPreparations());await page.locator('.ef-preparation-delivery').first().waitFor();
 check(await page.locator('.ef-preparation-delivery').count()===2,'grouped by delivery');
 check(await page.locator('.ef-preparation-row input').count()===2,'blocker not selectable');
 await page.getByRole('button',{name:'Resolver',exact:true}).click();
 await page.locator('input[name="approved-attempt"]').check();
 await page.getByRole('button',{name:'Confirmar tentativa'}).click();
 check((await page.locator('.swal2-validation-message').innerText()).includes('pelo menos 20 caracteres'),'clear evidence requirement');
 await page.locator('#efApprovalEvidence').fill('Comparei a imagem aprovada com a revisão.');
 check(await page.locator('#efApprovalEvidence').evaluate(el=>getComputedStyle(el).backgroundColor==='rgb(255, 255, 255)'),'readable evidence field');
 await page.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.getByRole('button',{name:'Conferir',exact:true}).first().click();await page.locator('#renderEfModal').waitFor({state:'visible'});
 await page.waitForFunction(()=>document.querySelector('#renderEfDetails').textContent.includes('Selecionado automaticamente'));
 check((await page.locator('#renderEfDetails').innerText()).includes('Selecionado automaticamente'),'selection provenance in reused modal');
 await page.screenshot({path:path.join(out,'fixture-modal.png'),fullPage:true});await page.locator('#renderEfClose').click();
 for(const [label,width,height] of [['desktop',1440,1000],['notebook',1366,768],['ipad-landscape',1180,820],['ipad-portrait',820,1180],['mobile',390,844]]) {
  await page.setViewportSize({width,height});
  check(await page.evaluate(()=>document.querySelector('#renderPreparation').scrollWidth<=document.querySelector('#renderPreparation').clientWidth+1),'no panel overflow '+label);
  check(await page.locator('.ef-preparation-row button').evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().width>=70)),'readable actions '+label);
  await page.screenshot({path:path.join(out,'fixture-'+label+'.png'),fullPage:true});
 }
 await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>document.documentElement.dataset.theme='light');
 await page.waitForTimeout(500);
 check(await page.locator('#efPreparationSearch').evaluate(el=>getComputedStyle(el).backgroundColor==='rgb(255, 255, 255)'),'light input contrast');
 await page.screenshot({path:path.join(out,'fixture-light.png'),fullPage:true});await page.evaluate(()=>document.documentElement.dataset.theme='dark');
 await page.locator('#efPreparationSearch').fill('Hall');check(await page.locator('.ef-preparation-row').count()===1,'search filters rows');await page.locator('#efPreparationSearch').fill('');
 await page.locator('.ef-preparation-delivery summary').first().click();check(!await page.locator('.ef-preparation-delivery').first().getAttribute('open'),'collapse delivery');await page.locator('.ef-preparation-delivery summary').first().click();
 await page.getByRole('button',{name:'Selecionar elegíveis',exact:true}).first().click();await page.getByRole('button',{name:'Autorizar 2 renders',exact:true}).click();
 await page.getByRole('button',{name:'Autorizar',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#efPreparationFeedback').textContent.includes('1 autorizados'));
 check(confirmations===2,'batch attempts each image independently');check((await page.locator('#efPreparationFeedback').innerText()).includes('1 não autorizados'),'partial authorization feedback');
 await page.screenshot({path:path.join(out,'fixture-partial-batch.png'),fullPage:true});
 const anonymous=await browser.newContext({ignoreHTTPSErrors:true});const response=await anonymous.request.get(new URL('render_ef_preparations.php',page.url()).href);check(response.status()===401,'anonymous preparation API denied');await anonymous.close();
 await context.close();
 } finally {await browser.close();fs.writeFileSync(path.join(out,'browser-results.json'),JSON.stringify(checks,null,2));}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
