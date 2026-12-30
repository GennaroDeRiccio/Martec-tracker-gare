const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const domino=require('domino');

// A DOM emulator verifies content and interactions. It does not replace visual browser QA.
test('monitor dashboard, navigation, filters, documents, follow, import and error states',() => {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'martec-monitor-test-'));
  try {
    const output=path.join(tmp,'preview.html');
    execFileSync(process.execPath,[path.join(__dirname,'../scripts/monitor-preview.mjs'),output]);
    const html=fs.readFileSync(output,'utf8');
    assert.equal(html.includes('const SEED = {gare:[],aggiudicate:[],offerte:[],portali:[]}'),true);
    assert.equal(html.includes('<script src="./config.js">'),false);
    const window=domino.createWindow(html,'https://preview.example.invalid/');
    const globals=Object.create(window);
    const values={console,Intl,URL,TextEncoder,TextDecoder,AbortSignal,setTimeout:()=>0,clearTimeout:()=>{},setInterval:()=>0,clearInterval:()=>{},
      matchMedia:()=>({matches:false}),scrollTo:()=>{},atob:s=>Buffer.from(s,'base64').toString('binary'),btoa:s=>Buffer.from(s,'binary').toString('base64')};
    for(const [key,value] of Object.entries(values)) Object.defineProperty(globals,key,{value,writable:true,configurable:true});
    const list=Object.getPrototypeOf(window.document.querySelectorAll('script'));
    list[Symbol.iterator]=Array.prototype[Symbol.iterator];list.forEach=Array.prototype.forEach;
    Object.getPrototypeOf(window.document.body.children)[Symbol.iterator]=Array.prototype[Symbol.iterator];
    if(!('dataset' in window.Element.prototype)) Object.defineProperty(window.Element.prototype,'dataset',{get(){
      return Object.fromEntries(Array.from(this.attributes).filter(a=>a.name.startsWith('data-')).map(a=>[a.name.slice(5).replace(/-([a-z])/g,(_,s)=>s.toUpperCase()),a.value]));
    }});
    const context=vm.createContext(globals), scripts=Array.from(window.document.querySelectorAll('script'));
    for(const script of scripts) if(!script.src && script.textContent) vm.runInContext(script.textContent,context);
    // Domino has no browser load lifecycle; invoke only the preview's local fixture bootstrap.
    vm.runInContext(scripts.at(-1).textContent.replace("window.addEventListener('load',()=>{",'(()=>{').replace(/\}\);\s*$/,'})();'),context);
    const run=source=>vm.runInContext(source,context), root=window.document.getElementById('monitor-app');
    assert.match(root.textContent,/I tuoi portali/);assert.match(root.textContent,/CNR/);
    assert.doesNotMatch(root.textContent,/MEPA/);assert.match(root.textContent,/Controllo fallito/);
    run("monitorNav.portal='cnr';drawMonitor()");
    assert.match(root.textContent,/Fornitura di strumentazione/);assert.match(root.textContent,/manutenzione del verde/);
    run("monitorNav.filter='relevant';drawMonitor()");
    assert.match(root.textContent,/Fornitura di strumentazione/);assert.doesNotMatch(root.textContent,/manutenzione del verde/);
    run("monitorNav.item='preview-1';drawMonitor()");
    assert.match(root.textContent,/Capitolato tecnico/);assert.match(root.textContent,/B123456789/);
    run("toggleMonitorFollow('preview-1')");assert.equal(run("findMonitorItem('preview-1').following"),true);
    run("importMonitorGara('preview-1');importMonitorGara('preview-1')");
    assert.equal(run('state.gare.length'),1);assert.equal(run("findMonitorItem('preview-1').status"),'IMPORTATA');
    run("toggleMonitorFollow('preview-1')");assert.equal(run("MartecMonitor.following(findMonitorItem('preview-1'))"),false);
    run("monitorCloud.payload.tenders.push(...['rfq_1','rfq_2'].map((ref,i)=>({id:'aqp-'+i,portalKey:'acquedottopugliese',portale:'ACQUEDOTTO PUGLIESE',num_rdo:ref,titolo:'Fornitura test',ente:'AQP',sourceUrl:'https://appalti.aqp.it/web/login.html',interestDeadline:MartecMonitor.day()})));importMonitorGara('aqp-0');importMonitorGara('aqp-1');importMonitorGara('aqp-0')");
    assert.equal(run('state.gare.length'),3);
    assert.match(run("state.gare.find(g=>g.num_rdo==='RFQ_1').note"),/INTERESSE DA ESPRIMERE ENTRO/);
    assert.equal(run("state.gare.find(g=>g.num_rdo==='RFQ_1').scadenza"),'');
    assert.equal(run("collectMonitorNotifications().some(n=>n.monitor_id==='aqp-0' && n.kind==='Termine per esprimere interesse')"),true);
    run("authState.profile.role='unauthorized';toggleMonitorFollow('preview-1')");
    assert.equal(run("findMonitorItem('preview-1').following"),false);
    run("monitorNav.item='';monitorNav.portal='fareappalti';drawMonitor()");assert.match(root.textContent,/Tentativi effettuati: 3/);
    run("monitorNav.portal='';monitorCloud.status='unconfigured';monitorCloud.error='Monitor da attivare';drawMonitor()");assert.match(root.textContent,/Monitor da attivare/);
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
});
test('CNR parser keeps protocol date distinct from publication and finds original document links',async() => {
  const {extractCnrListing,extractDetail}=await import('../scripts/monitor/adapters.mjs');
  const window=domino.createWindow('<main><table><tbody><tr><td>Gare</td><td><a href="/node/42">Apri il documento</a><span>Protocollo 42 del 25-12-2026</span><p>Fornitura di sensori</p></td></tr></tbody></table><article><p>CIG: B123456789</p>\n<p>Scadenza 15/01/2027</p>\n<a href="/system/files/bando.pdf">Bando</a></article></main>','https://www.urp.cnr.it/gare');
  Object.getPrototypeOf(window.document.querySelectorAll('tr'))[Symbol.iterator]=Array.prototype[Symbol.iterator];
  if(!('innerText' in window.Element.prototype)) Object.defineProperty(window.Element.prototype,'innerText',{get(){return this.textContent;}});
  const context=vm.createContext(window);
  const rows=vm.runInContext('('+extractCnrListing.toString()+')()',context);
  assert.equal(rows.length,1);assert.equal(rows[0].protocolDateRaw,'25-12-2026');assert.equal(rows[0].publishedAt,undefined);
  assert.equal(rows[0].sourceUrl,'https://www.urp.cnr.it/node/42');
  const detail=vm.runInContext('('+extractDetail.toString()+')()',context);
  assert.equal(detail.cig,'B123456789');assert.equal(detail.publicationRaw,'');assert.equal(detail.documents[0].url,'https://www.urp.cnr.it/system/files/bando.pdf');
});
test('Portale Appalti parser extracts procedure fields and removes temporary session parameters',async()=>{
  const {extractPortaleAppaltiListing}=await import('../scripts/monitor/adapters.mjs');
  const window=domino.createWindow('<div class="list-item"><div class="list-item-row"><label>Stazione appaltante :</label> Ente di prova</div><div class="list-item-row"><label>Titolo :</label> Fornitura di sensori</div><div class="list-item-row"><label>Data pubblicazione :</label> 28/12/2026</div><div class="list-item-row"><label>Data scadenza :</label> 15/01/2027 entro le 12:00</div><div class="list-item-row"><label>Riferimento procedura :</label> G123</div><a href="/PortaleAppalti/it/ppgare_bandi_lista.wp?actionPath=/ExtStr2/do/FrontEnd/Bandi/view.action&amp;codice=G123&amp;_csrf=temporary" title="Visualizza scheda">Visualizza scheda</a></div>','https://example.com/');
  Object.getPrototypeOf(window.document.querySelectorAll('.list-item'))[Symbol.iterator]=Array.prototype[Symbol.iterator];
  const context=vm.createContext(Object.assign(Object.create(window),{URL}));
  const rows=vm.runInContext('('+extractPortaleAppaltiListing.toString()+')()',context);
  assert.equal(rows.length,1);assert.equal(rows[0].titolo,'Fornitura di sensori');assert.equal(rows[0].num_rdo,'G123');
  assert.equal(rows[0].publishedRaw,'28/12/2026');assert.equal(rows[0].sourceUrl.includes('_csrf'),false);
});
test('anonymous portal inspection records form structure without credential values or hidden challenges',async()=>{
  const {inspectPortal}=await import('../scripts/monitor/adapters.mjs');
  const window=domino.createWindow('<input name="username" type="text" value="private-user"><input name="password" type="password" value="private-password"><iframe hidden src="https://example.com/recaptcha"></iframe><app-root></app-root>','https://example.com/');
  Object.getPrototypeOf(window.document.querySelectorAll('input'))[Symbol.iterator]=Array.prototype[Symbol.iterator];
  Object.defineProperty(window.Element.prototype,'getClientRects',{value(){return this.hasAttribute('hidden') ? [] : [{}];},configurable:true});
  const context=vm.createContext(window);
  const loc={count:async()=>0,first(){return this;},isVisible:async()=>false,innerText:async()=> 'Accesso'};
  const page={goto:async()=>({ok:()=>true}),url:()=> 'https://example.com/',waitForLoadState:async()=>{},locator:()=>loc,
    evaluate:async fn=>vm.runInContext('('+fn.toString()+')()',context)};
  const result=await inspectPortal(page,{url:'https://example.com/',allowedHosts:['example.com']});
  assert.equal(result.hasPassword,true);assert.equal(result.hasCaptcha,false);assert.equal(result.platform,'angular');
  assert.equal(JSON.stringify(result).includes('private-user'),false);assert.equal(JSON.stringify(result).includes('private-password'),false);
});
test('periodic refresh does not download the full monitor when its version is unchanged',async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../monitor-ui.js'),'utf8');
  const fn=source.slice(source.indexOf('async function loadMonitorCloud('),source.indexOf('function monRunStatus('));
  const calls=[];
  const c={monitorCloud:{payload:{tenders:[]},status:'ready',workspace:'shared',user:'one',generation:0,timer:1,pending:false,version:'v1'},
    authState:{session:{user:{id:'one'}}},getCurrentWorkspaceId:()=> 'shared',resetMonitorCloud:()=>{throw new Error('unexpected session reset');},
    curView:'monitor',drawMonitor:()=>{},updateBadges:()=>{},document:{hidden:false},AbortSignal,setInterval:()=>1,
    remoteSync:{client:{from:()=>({select(fields){this.fields=fields;calls.push(fields);return this;},eq(){return this;},abortSignal(){return this;},
      async maybeSingle(){return {data:{updated_at:'v1',payload:{tenders:[]}},error:null};}})}}};
  vm.createContext(c);vm.runInContext(fn,c);await c.loadMonitorCloud();
  assert.deepEqual(calls,['updated_at']);
});
test('START parser reads the real table structure and retains the deadline time',async()=>{
  const {extractStartListing,italianDate}=await import('../scripts/monitor/adapters.mjs');
  const window=domino.createWindow('<table class="table table-hover"><tr><td class="subject"><span class="organizationUnit">Ente di prova</span><span class="protocolId">001/2026</span><a href="/sourcing/tenders/resume/id/42">Fornitura di sensori</a><span class="process-type">Aperta</span></td><td class="cig">B123456789</td><td class="amount">€ 1.500,00</td><td class="status">In corso</td><td class="publishedAt">28/12/2026</td></tr></table>','https://start.toscana.it/index/index');
  Object.getPrototypeOf(window.document.querySelectorAll('tr'))[Symbol.iterator]=Array.prototype[Symbol.iterator];
  const rows=vm.runInContext('('+extractStartListing.toString()+')()',vm.createContext(window));
  assert.equal(rows.length,1);assert.equal(rows[0].num_rdo,'001/2026');assert.equal(rows[0].cig,'B123456789');
  assert.equal(rows[0].sourceUrl,'https://start.toscana.it/sourcing/tenders/resume/id/42');
  assert.equal(italianDate('15/01/2027 entro le 12:00'),'2027-01-15T12:00:00');
});
test('visible anti-bot challenges stop a portal before credential entry',async()=>{
  const {checkInteractive}=await import('../scripts/monitor/adapters.mjs');
  const challenge={count:async()=>1,nth(){return this;},isVisible:async()=>true};
  const page={locator(selector){assert.match(selector,/frc-captcha/);return challenge;}};
  await assert.rejects(checkInteractive(page),error=>error.code==='interactive');
});
test('current FareAppalti cards retain real detail links and labelled fields',async()=>{
  const {extractFareListing}=await import('../scripts/monitor/adapters.mjs');
  const window=domino.createWindow('<div data-slot="tender"><span data-slot="tender-procedure-name">Fornitura di sensori</span><div data-slot="tender-organization">CNR</div><div data-slot="tender-cig">CIG B123456789</div><div data-slot="tender-publication">Pubblicazione 28/12/2026</div><div data-slot="tender-expires">Termine 15/01/2027 12:00</div><div data-slot="tender-amount">€ 1.500,00</div><a href="/banca-dati/bando/ABC123?id=42">Vedi dettagli</a></div>','https://app.fareappalti.it/');
  Object.getPrototypeOf(window.document.querySelectorAll('div'))[Symbol.iterator]=Array.prototype[Symbol.iterator];
  const context=vm.createContext(Object.assign(Object.create(window),{URL}));
  const rows=vm.runInContext('('+extractFareListing.toString()+')()',context);
  assert.equal(rows.length,1);assert.equal(rows[0].num_rdo,'ABC123');assert.equal(rows[0].titolo,'Fornitura di sensori');
  assert.equal(rows[0].cig,'B123456789');assert.equal(rows[0].scadenzaRaw,'15/01/2027 12:00');
  assert.equal(rows[0].sourceUrl,'https://app.fareappalti.it/banca-dati/bando/ABC123?id=42');
});
test('START HTTP uses the verified form, keeps real results partial and never forwards credentials on redirects',async()=>{
  const {collectStartHttp}=await import('../scripts/monitor/start-http.mjs');
  const base='https://start.toscana.it',url=base+'/index/index';
  const login='<form class="loginForm" action="/identity/auth/login"><input name="username"><input type="password" name="password"><input type="hidden" name="csrf" value="test-token"></form>';
  const listing='<table class="table"><tr><td class="subject"><span class="organizationUnit">Ente test</span><span class="protocolId">001/2026</span><a href="/sourcing/tenders/resume/id/42">Sensori</a></td><td class="cig">B123456789</td><td class="publishedAt">29/12/2026</td></tr></table>';
  const calls=[];let authenticated=false;
  const response=(html,status=200,headers={})=>({status:()=>status,headers:()=>headers,text:async()=>html});
  const context={request:{fetch:async(target,options)=>{
    calls.push({target,options});
    if(options.method==='POST'){authenticated=true;return response('',302,{location:'/index/index'});}
    if(target.includes('/sourcing/'))return response('<tendering-app></tendering-app>');
    return response(authenticated ? listing : login);
  }}};
  const portal={key:'start',name:'START',loginUrl:url,searchUrl:url,allowedHosts:['start.toscana.it'],maxPages:2};
  const result=await collectStartHttp({context,portal,credentials:{username:'test-user',password:'test-password'}});
  assert.equal(result.tenders.length,1);assert.equal(result.partial,true);assert.equal(result.tenders[0].detailsPending,true);
  assert.equal(result.tenders[0].sourceUrl,base+'/sourcing/tenders/resume/id/42');assert.equal(result.tenders[0].publishedAt,'2026-12-29');
  assert.equal(calls.find(c=>c.options.method==='POST').options.form.csrf,'test-token');
  assert.equal(calls.filter(c=>c.options.form).length,1);assert.equal(JSON.stringify(result).includes('test-password'),false);
  let requests=0;
  const external={request:{fetch:async(target,options)=>{requests++;return options.method==='POST' ? response('',302,{location:'https://external.invalid/sso'}) : response(login);}}};
  await assert.rejects(collectStartHttp({context:external,portal,credentials:{username:'test-user',password:'test-password'}}),e=>e.code==='interactive');
  assert.equal(requests,2);
});
test('START HTTP detects visible challenges but allows hidden widgets',async()=>{
  const {startDocument,checkStartInteractive}=await import('../scripts/monitor/start-http.mjs');
  const url='https://start.toscana.it/index/index';
  assert.throws(()=>checkStartInteractive(startDocument('<div class="frc-captcha"></div>',url),url),e=>e.code==='interactive');
  assert.doesNotThrow(()=>checkStartInteractive(startDocument('<div hidden><div class="frc-captcha"></div></div>',url),url));
});
test('Net4market preserves opening date without inventing a publication date',async()=>{
  const {extractNet4marketListing}=await import('../scripts/monitor/net4market.mjs');
  const window=domino.createWindow('<table><tr><td>Ente</td><td>Protocollo</td><td>Oggetto</td><td>Stato</td><td>Data apertura</td><td>Data chiusura</td><td></td></tr><tr><td>ASI</td><td>SR123</td><td><span title="Fornitura di sensori per il laboratorio">Fornitura di sensori...</span></td><td>Indetta</td><td>22/12/2026</td><td>15/02/2027</td><td></td></tr></table>');
  const rows=vm.runInContext('('+extractNet4marketListing.toString()+')()',vm.createContext(window));
  assert.equal(rows.length,1);assert.equal(rows[0].titolo,'Fornitura di sensori per il laboratorio');
  assert.equal(rows[0].openingRaw,'22/12/2026');assert.equal(rows[0].publishedAt,undefined);
});
test('EmPULIA reads its existing labelled access code without publishing credential fields',async()=>{
  const {portalCompanyCode,portalPlans}=await import('../scripts/monitor-gare-scanner.mjs');
  const record={nome:'EMPULIA',url:'https://eproc.empulia.it/application',username:'test-user',password:'test-password',note:'Codice di accesso: TEST123\nAltro promemoria'};
  assert.equal(portalCompanyCode(record),'TEST123');assert.equal(portalCompanyCode({note:'ID AZIENDA = TEST456'}),'TEST456');
  assert.equal(portalCompanyCode({note:'Promemoria senza credenziali'}),'');
  const plan=portalPlans([record],{portals:[]})[0];assert.equal(plan.credentials.companyCode,'TEST123');
  const registry=require('../monitor-core.js').registry([record],[]);
  assert.equal(JSON.stringify(registry).includes('TEST123'),false);assert.equal(JSON.stringify(registry).includes('test-password'),false);
});
test('failure diagnostics describe input structure without reading typed credentials',async()=>{
  const {portalPageStructure,retryPortal}=await import('../scripts/monitor-gare-scanner.mjs');
  const window=domino.createWindow('<form><input name="username" value="secret-user"><input name="password" type="password" value="secret-password"><button>Accedi</button></form>');
  Object.defineProperty(window.Element.prototype,'getClientRects',{value(){return [{}];},configurable:true});
  const result=vm.runInContext('('+portalPageStructure.toString()+')()',vm.createContext(window));
  assert.equal(result.formCount,1);assert.equal(result.inputNames.length,2);
  assert.equal(JSON.stringify(result).includes('secret-'),false);
  let attempts=0;
  await assert.rejects(retryPortal(async()=>{attempts++;throw Object.assign(new Error('layout changed'),{code:'layout'});},{sleep:async()=>{}}));
  assert.equal(attempts,1);
});
test('reserved portal links retain procedure IDs and remove session or credential parameters',async()=>{
  const {cleanLink}=await import('../scripts/monitor/empulia.mjs');
  const portal={allowedHosts:['portal.example.invalid']};
  assert.equal(cleanLink('https://portal.example.invalid/gara?id=42&token=secret&IDAZIENDA=company&password=secret#session',portal),'https://portal.example.invalid/gara?id=42');
  assert.equal(cleanLink('https://external.invalid/gara?id=42',portal),'');assert.equal(cleanLink('javascript:submit()',portal),'');
});
test('an obsolete HTTP portal URL cannot remove a configured verified HTTPS address',()=>{
  const M=require('../monitor-core.js');
  const rows=M.registry([{nome:'Portale test',url:'http://portal.example.invalid/old'}],[{name:'Portale test',url:'https://portal.example.invalid/new'}]);
  assert.equal(rows[0].url,'https://portal.example.invalid/new');
});
test('six individual confirmation-code boxes stop NTT-style authentication',async()=>{
  const {checkInteractive}=await import('../scripts/monitor/adapters.mjs');
  const window=domino.createWindow('<input id="codeFirst"><input id="codeSecond"><input id="codeThird"><input id="codeForth"><input id="codeFifth"><input id="codeSixth">');
  const page={url:()=> 'https://portal.example.invalid/auth',locator(selector){
    const nodes=Array.from(window.document.querySelectorAll(selector));
    return {count:async()=>nodes.length,nth:i=>({isVisible:async()=>!!nodes[i]}),first:()=>({isVisible:async()=>!!nodes[0]}),innerText:async()=> 'Codice di conferma'};
  }};
  await assert.rejects(checkInteractive(page),e=>e.code==='interactive');
});
test('a hidden logout label cannot validate a page that still shows a login password field',async()=>{
  const {hasAuthenticatedMenu}=await import('../scripts/monitor/supplier-readonly.mjs');
  const window=domino.createWindow('<input type="password"><a hidden href="/logout">Logout</a>');
  Object.defineProperty(window.Element.prototype,'getClientRects',{value(){return this.hidden ? [] : [{}];},configurable:true});
  assert.equal(vm.runInContext('('+hasAuthenticatedMenu.toString()+')()',vm.createContext(window)),false);
});
test('supplier messages without a tender reference are not imported as tenders',async()=>{
  const {extractEmpuliaTables}=await import('../scripts/monitor/empulia.mjs');
  const html='<table><tr><th>Oggetto</th><th>Data</th></tr><tr><td>Promemoria amministrativo</td><td>29/12/2026</td></tr></table><table><tr><th>Oggetto</th><th>Registro di sistema</th><th>Data pubblicazione</th></tr><tr><td>Fornitura di sensori</td><td>TEST001</td><td>29/12/2026</td></tr></table>';
  const window=domino.createWindow(html,'https://portal.example.invalid/');
  const rows=vm.runInContext('('+extractEmpuliaTables.toString()+')()',vm.createContext(window));
  assert.equal(rows.length,1);assert.equal(rows[0].num_rdo,'TEST001');assert.equal(rows[0].titolo,'Fornitura di sensori');
});
test('optional screen diagnostics redact credential literals, URLs and bearer values',async()=>{
  const {redactPortalScreen}=await import('../scripts/monitor-gare-scanner.mjs');
  const password='[]\\(*?+.$^|{}';
  const value=redactPortalScreen('User PRIVATE@example.invalid Password '+password+' Codice TEST123 https://example.invalid/?token=secret Bearer secret',{username:'private@example.invalid',password,companyCode:'TEST123'});
  assert.equal(value.includes(password),false);assert.equal(value.includes('PRIVATE@example.invalid'),false);
  assert.equal(value.includes('TEST123'),false);assert.equal(value.includes('token='),false);assert.equal(value.includes('Bearer secret'),false);
  assert.equal(redactPortalScreen('ordinary text',{password:'a.b'}),'ordinary text');
});
test('Net4market public details retain full subject, CIG and closing time',async()=>{
  const {extractNet4marketDetail}=await import('../scripts/monitor/net4market.mjs');
  const window=domino.createWindow('<div>Ente: ASI</div>\n<div>Oggetto: Fornitura di sensori per il laboratorio</div>\n<div>Data chiusura: 15/02/2027</div>\n<div>Ora chiusura: 12:00</div>\n<table><tr><td></td><td>1</td><td>B123456789</td><td>Strumenti</td><td></td></tr></table>');
  Object.defineProperty(window.document.body,'innerText',{value:'Ente: ASI\nOggetto: Fornitura di sensori per il laboratorio\nData chiusura: 15/02/2027\nOra chiusura: 12:00',configurable:true});
  const result=vm.runInContext('('+extractNet4marketDetail.toString()+')()',vm.createContext(window));
  assert.equal(result.titolo,'Fornitura di sensori per il laboratorio');assert.equal(result.cig,'B123456789');assert.equal(result.deadlineRaw,'15/02/2027 12:00');
});
test('AQP procedure tables preserve their real reference and link',async()=>{
  const {extractAqpListings}=await import('../scripts/monitor/aqp.mjs');
  const window=domino.createWindow('<table><tr><th>Codice</th><th>Titolo</th><th>Data chiusura</th><th>Tempo limite per esprimere interesse</th><th>Stato</th></tr><tr><td>rdo_42</td><td><a href="/esop/gara/42">Fornitura di sensori</a></td><td>15/02/2027 12:00</td><td>20/01/2027 12:00</td><td>Pubblicata</td></tr></table>','https://appalti.aqp.it/');
  const rows=vm.runInContext('('+extractAqpListings.toString()+')()',vm.createContext(window));
  assert.equal(rows.length,1);assert.equal(rows[0].num_rdo,'rdo_42');assert.equal(rows[0].sourceUrl,'https://appalti.aqp.it/esop/gara/42');assert.equal(rows[0].publishedRaw,'');
  assert.equal(rows[0].deadlineRaw,'15/02/2027 12:00');assert.equal(rows[0].interestDeadlineRaw,'20/01/2027 12:00');
});
test('AQP detail reads CIG, value and distinct closing/message deadlines without following interest actions',async()=>{
  const {extractAqpDetail}=await import('../scripts/monitor/aqp.mjs');
  const window=domino.createWindow('<table><tr><th>Codice CIG</th><td>Codice CIG</td><td>B123456789</td></tr></table><button>Esprimi Interesse</button>');
  Object.defineProperty(window.document.body,'innerText',{value:'Oggetto\nServizio di laboratorio\nDescrizione\nDescrizione integrale del servizio\nValore\n1.234.567\nInformazioni Temporali\nInvio/Risposta messaggi entro - Data\n10/01/2027 23:59\nChiusura - Data\n20/01/2027 12:00\nEsprimi Interesse'});
  const row=vm.runInContext('('+extractAqpDetail.toString()+')()',vm.createContext(window));
  assert.equal(row.cig,'B123456789');assert.equal(row.importoRaw,'1.234.567');assert.equal(row.deadlineRaw,'20/01/2027 12:00');
  assert.equal(row.messageDeadlineRaw,'10/01/2027 23:59');assert.equal(row.descrizione,'Descrizione integrale del servizio');
  assert.equal(row.documents.length,0);
});
test('SINTEL procedure tables require procedure columns and do not import general communications',async()=>{
  const {extractSintelListings}=await import('../scripts/monitor/sintel-tables.mjs');
  const window=domino.createWindow('<table><tr><th>Id</th><th>Nome</th><th>CIG</th><th>Stato</th><th>Data inizio</th><th>Data fine</th></tr><tr><td>42</td><td><a href="/fwep/procedure?id=42">Fornitura test</a></td><td>B123456789</td><td>Pubblicata</td><td>30/12/2026</td><td>20/01/2027 12:00</td></tr></table><table><tr><th>Id</th><th>Oggetto</th><th>Azioni</th></tr><tr><td>1</td><td>Comunicazione generale</td><td>Rispondi</td></tr></table>','https://www.sintel.regione.lombardia.it/');
  const rows=vm.runInContext('('+extractSintelListings.toString()+')()',vm.createContext(window));
  assert.equal(rows.length,1);assert.equal(rows[0].num_rdo,'42');assert.equal(rows[0].deadlineRaw,'20/01/2027 12:00');
  assert.equal(rows[0].publishedRaw,'');assert.equal(rows[0].openingRaw,'30/12/2026');
});
test('SINTEL bounded search identifies date fields from their real row labels without reading input values',async()=>{
  const {sintelDateFields}=await import('../scripts/monitor/sintel-tables.mjs');
  const window=domino.createWindow('<table><tr><td>Nome</td><td><input type="text" value="private"></td></tr><tr><td>Data Inizio - Dal giorno/ora<br>(Formato: dd/MM/yyyy HH:mm:ss)</td><td><input type="text"></td></tr><tr><td>Data Inizio - Al giorno/ora</td><td><input type="text"></td></tr><tr><td>Data Fine - Dal giorno/ora</td><td><input type="text"></td></tr></table>');
  const fields=vm.runInContext('('+sintelDateFields.toString()+')()',vm.createContext(window));
  assert.equal(fields.from,1);assert.equal(fields.to,2);assert.equal(JSON.stringify(fields).includes('private'),false);
  const current=domino.createWindow('<div><label>Data Inizio</label><input type="text" name="startDateFrom" id="startDateFromId"><input type="text" name="startDateTo" id="startDateToId"></div>');
  const direct=vm.runInContext('('+sintelDateFields.toString()+')()',vm.createContext(current));
  assert.equal(direct.from,0);assert.equal(direct.to,1);
});
test('procedures sharing a portal landing page remain distinct by reference or CIG',()=>{
  const M=require('../monitor-core.js');
  const common={portalKey:'aqp',sourceUrl:'https://portal.example.invalid/',titolo:'Fornitura di sensori'};
  assert.equal(M.mergeTenders([],[{...common,num_rdo:'rdo_1'},{...common,num_rdo:'rdo_2'}]).length,2);
  assert.equal(M.mergeTenders([],[{...common,num_rdo:'rdo_1',cig:'B123456789'},{...common,num_rdo:'rdo_1',cig:'B987654321'}]).length,2);
});
test('a follow preference survives a new CIG and a merged portal provenance',()=>{
  const M=require('../monitor-core.js'),url='https://asi.example.invalid/gara/42';
  const old={id:'old-asi',portalKey:'asi',sourceUrl:url,num_rdo:'SR42',titolo:'Sensori',following:true};
  const merged={id:'canonical',portalKey:'fareappalti',num_rdo:'FA42',cig:'B123456789',sourceUrl:'https://fare.example.invalid/42',titolo:'Sensori',
    sources:[{portalKey:'fareappalti',url:'https://fare.example.invalid/42'},{portalKey:'asi',url}]};
  const rows=M.overlay([merged],[old]);assert.equal(rows.length,1);assert.equal(rows[0].following,true);
});
