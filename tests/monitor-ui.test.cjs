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
