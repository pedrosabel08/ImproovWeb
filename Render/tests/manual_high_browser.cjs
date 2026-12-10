/* Actual UI scripts, synthetic API data confined to this context. No business writes. */
const fs = require('fs'), path = require('path');
const {chromium} = require(process.env.FLOW_PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '../..'), out = path.join(root, 'output/test-manual-alta/browser');
fs.mkdirSync(out, {recursive:true});
const credentials = fs.readFileSync(path.join(root,'AGENTS.md'),'utf8');
const checks = [], check = (value,name) => {checks.push({name,ok:!!value});if (!value) throw new Error(name);};
(async () => {
 const browser = await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try {
  const context = await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1440,height:1000}});
  const page = await context.newPage(); let available = false;
  for (const base of ['https://improov/ImproovWeb/','http://localhost:8066/ImproovWeb/']) {
   try {await page.goto(base,{timeout:25000});available=true;break;} catch (error) {checks.push({name:base,ok:false,message:error.message});}
  }
  check(available,'official environment');
  await page.locator('#login').fill(credentials.match(/Usuario:\s*(\S+)/)[1]);
  await page.locator('#senha').fill(credentials.match(/Senha:\s*(\S+)/)[1]);
  await page.getByRole('button',{name:'Entrar',exact:true}).click(); await page.waitForURL('**/inicio.php*');
  await page.waitForTimeout(1200); await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Produção',exact:true}).click();
  await page.locator('#sidebar-panel-producao a[href*="/Render"]').filter({hasText:'Flow Render'}).click(); await page.locator('#tabPreparation').waitFor();
  check(await page.locator('#tabPending').getAttribute('aria-selected')==='true','pending default preserved');
  let submitted = [], approvals = 0;
  const images = [
   {imagem_id:9001,imagem_nome:'01. Fachada de homologação',nomenclatura:'QA_TEST',nome_obra:'Obra de teste',etapa_atual:'R02',revision:'R02',render_origem_id:7001,tentativa_id:8001,numero_tentativa:2,original_resolution:[1920,1080],target_description:'Maior dimensão de pelo menos 5000 px',validation:'Snapshot registrado; integridade e MAX pendentes de validação no worker.'},
   {imagem_id:9002,imagem_nome:'02. Hall de homologação',nomenclatura:'QA_TEST',nome_obra:'Obra de teste',etapa_atual:'R03',revision:'R02',render_origem_id:7002,tentativa_id:8002,numero_tentativa:1,original_resolution:[1080,1920],target_description:'Maior dimensão de pelo menos 5000 px',validation:'Origem aprovada registrada. Verificações técnicas pendentes.'},
   {imagem_id:9003,imagem_nome:'03. Fotomontagem',nomenclatura:'QA_TEST',nome_obra:'Obra de teste',etapa_atual:'R01',target_description:'Preservar dimensões originais',validation:'Snapshot não localizado; preparação sujeita a impedimento.'}
  ];
  // Block every Render POST except the two explicitly simulated endpoints.
  await page.route('**/Render/**',async route => {
   const request=route.request(),url=new URL(request.url());
   if (url.pathname.endsWith('/render_manual_high.php')) {
    if(request.method()==='POST') {submitted.push(JSON.parse(new URLSearchParams(request.postData()).get('image_ids')));return route.fulfill({json:{status:'sucesso',results:submitted.at(-1).map((id,index)=>({imagem_id:id,ok:true,existing:index===1,message:index===1?'Já existe uma preparação para esta imagem.':'Solicitação manual incluída na fila.'}))}});}
    const q=(url.searchParams.get('search')||'').toLowerCase();
    return route.fulfill({json:{status:'sucesso',schema_ready:true,items:images.filter(i=>!q||i.imagem_nome.toLowerCase().includes(q))}});
   }
   if (url.pathname.endsWith('/render_ef_preparations.php')) return route.fulfill({json:{status:'sucesso',schema_ready:true,lifecycle_ready:true,items:[
    {id:10,obra_id:1,imagem_nome:'Manual R02',nomenclatura:'QA_TEST',preparacao_origem:'MANUAL_ALTA',etapa_atual:'R02',etapa_solicitada_nome:'R02',criado_por:7,estado:'IMPEDIMENTO',mensagem:'Snapshot indisponível',evidence:{revision:'R02',tentativa_id:8},can_discard:true,can_reprocess:true},
    {id:11,obra_id:1,entrega_id:395,imagem_nome:'Automática EF',nomenclatura:'QA_TEST',preparacao_origem:'AUTOMATICA',etapa_atual:'EF',estado:'EM_PREPARACAO',evidence:{revision:'R02',tentativa_id:9}}
   ]}});
   if (url.pathname.endsWith('/ajax.php')&&request.method()==='POST') {
    const raw=request.postData() || '', data=request.headers()['content-type']?.includes('multipart/form-data')
      ? new Map([...raw.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)/g)].map(m=>[m[1],m[2]])) : new URLSearchParams(raw);
    if(data.get('action')==='getReferenceReview')return route.fulfill({json:{status:'sucesso',technical_manual_high:true,skip_pos_producao:true,technical_note:'Aprovação técnica. Etapa e funções preservadas.'}});
    if(data.get('action')==='approveManualHigh') {approvals++;check(!!data.get('csrf'),'technical approval carries CSRF');return route.fulfill({json:{status:'sucesso',technical_manual_high:true,message:'Render em alta aprovado tecnicamente.'}});}
   }
   if(request.method()==='POST')return route.fulfill({status:409,json:{status:'erro',message:'Business writes blocked by test harness'}});
   return route.continue();
  });
  await page.locator('#tabPreparation').click(); await page.locator('#efPreparationRefresh').click();
  await page.getByText('Manual — Render em alta',{exact:false}).first().waitFor();
  check(await page.locator('.ef-preparation-delivery').count()===2,'manual and automatic groups coexist');
  await page.locator('#manualHighOpen').click(); await page.locator('.manual-high-image').first().waitFor();
  for (const [label,width,height] of [['desktop',1440,1000],['notebook',1366,768],['ipad-landscape',1180,820],['ipad-portrait',820,1180],['mobile',390,844]]) {
   await page.setViewportSize({width,height});
   check(await page.locator('#manualHighModal section').evaluate(d=>{const r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth+1;}),'populated manual modal fits '+label);
   await page.screenshot({path:path.join(out,label+'.png')});
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('checkbox',{name:'Selecionar 01. Fachada de homologação',exact:true}).check();
  await page.locator('#manualHighSearch').fill('hall'); await page.getByRole('button',{name:'Buscar imagens',exact:true}).click();
  await page.getByRole('checkbox',{name:'Selecionar 02. Hall de homologação',exact:true}).check();
  check((await page.locator('#manualHighSelected').innerText()).includes('2 selecionadas'),'selection persists across search');
  await page.locator('#manualHighReview').click();
  check(await page.locator('.manual-high-image').count()===2,'review lists all selected stages');
  check((await page.locator('#manualHighImages').innerText()).includes('R02')&&(await page.locator('#manualHighImages').innerText()).includes('R03'),'review shows mixed stages');
  await page.locator('#manualHighSubmit').click(); await page.waitForFunction(()=>document.querySelector('#manualHighFeedback').textContent.includes('Já existe'));
  check(submitted.length===1&&submitted[0].join(',')==='9001,9002','one batch explicit image IDs');
  check((await page.locator('#manualHighSelected').innerText()).includes('0 selecionadas'),'successful and duplicate selections cleared');
  await page.locator('#manualHighClose').click();
  await page.evaluate(()=>{window.RenderReferenceReview.open(7001);});
  await page.getByRole('button',{name:'Aprovar render em alta',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('.swal2-container'));
  check(approvals===1,'technical approval without productive or POS submission');
  const anonymous=await browser.newContext({ignoreHTTPSErrors:true});
  check((await anonymous.request.get(new URL('render_manual_high.php',page.url()).href)).status()===401,'anonymous manual API denied');await anonymous.close();
 } finally {await browser.close();fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(checks,null,2));}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
