// Generate a local, self-contained functional preview. No backend, credentials, or persistent storage.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let html=await fs.readFile(path.join(root,'index.html'),'utf8');
const start=html.indexOf('const SEED = '), end=html.indexOf('\n',start);
html=html.slice(0,start)+'const SEED = {gare:[],aggiudicate:[],offerte:[],portali:[]};'+html.slice(end);
html=html.replace('<script src="./config.js"></script>','').replace("window.addEventListener('load', init);",'');
for(const name of ['monitor-core.js','dati-seed.js','quote-template.js','monitor-ui.js']) {
  const contents=name === 'dati-seed.js' ? 'window.MARTEC_DATI_SEED=[];' : await fs.readFile(path.join(root,name),'utf8');
  html=html.replace(`<script src="./${name}"></script>`, () => '<script>'+contents.replace(/<\/script/gi,'<\\/script')+'</script>');
}
const monitorCss=await fs.readFile(path.join(root,'monitor.css'),'utf8');
html=html.replace('<link rel="stylesheet" href="./monitor.css">',() => '<style>'+monitorCss+'</style>');
html=html.replace('</head>',`<script>
const previewStorage=new Map();
Object.defineProperty(window,'localStorage',{value:{getItem:key=>previewStorage.get(key) || null,setItem:(key,value)=>previewStorage.set(key,value),removeItem:key=>previewStorage.delete(key)}});
</script></head>`);
const logo='data:image/png;base64,'+(await fs.readFile(path.join(root,'logo.png'))).toString('base64');
html=html.replace(/\.\/logo\.png/g,logo);
html=html.replace('</body>',`<script>
window.addEventListener('load',()=>{
 const at=new Date().toISOString(),today=MartecMonitor.day();
 authState.session={user:{id:'preview-user',email:'anteprima@example.invalid'}};
 authState.profile={user_id:'preview-user',role:'editor',workspace_id:'shared',full_name:'Anteprima'};
 authState.ready=true;authState.bootstrapped=true;
 save=()=>{};
 state={gare:[],aggiudicate:[],offerte:[],portali:[{id:'p1',nome:'CNR',url:'https://www.urp.cnr.it/gare'},{id:'p2',nome:'FARE APPALTI',url:'https://app.fareappalti.it'},{id:'p3',nome:'START',url:'https://start.toscana.it'},{id:'p4',nome:'MEPA',url:'https://www.acquistinretepa.it'}],quotazioni:[],attivitaGare:[],calendarEvents:[],dati:[],notificationReads:{},monitorGare:[]};
 monitorCloud.status='ready';monitorCloud.error='';monitorCloud.payload={
 tenders:MartecMonitor.mergeTenders([], [{id:'preview-1',portalKey:'cnr',portale:'CNR',titolo:'Fornitura di strumentazione ottica e sensori per il laboratorio',descrizione:'Esempio per verificare la scheda gara, i documenti e le scadenze. Dati di prova.',ente:'Ente dimostrativo',cig:'B123456789',sourceUrl:'https://www.urp.cnr.it/node/1',publishedAt:today,scadenza:today,base_asta:24000,tipologia:'Procedura aperta',documents:[{name:'Capitolato tecnico — esempio',url:'https://www.urp.cnr.it/esempio.pdf'}]}, {id:'preview-2',portalKey:'cnr',portale:'CNR',titolo:'Servizio di manutenzione del verde',ente:'Ente dimostrativo',sourceUrl:'https://www.urp.cnr.it/node/2',publishedAt:today,documents:[]}],at),
 runs:[{portalKey:'cnr',name:'CNR',status:'success',lastSuccessAt:at,finishedAt:at,attempts:1,count:2},{portalKey:'fareappalti',name:'FARE APPALTI',status:'error',attempts:3,finishedAt:at,message:'Controllo non riuscito dopo i tentativi automatici.'}],
 storage:{usedBytes:4194304,limitBytes:524288000,available:true}};
 unlockAppAfterAuth();document.getElementById('loading').style.display='none';
 goToView('monitor');updateBadges();
 const banner=document.createElement('div');banner.textContent='ANTEPRIMA FUNZIONALE · DATI DI PROVA · NESSUN COLLEGAMENTO AI PORTALI';
 banner.style.cssText='position:fixed;bottom:0;left:0;right:0;z-index:9999;background:#fff2c4;color:#563900;font:12px sans-serif;text-align:center;padding:6px;';document.body.appendChild(banner);
});
</script></body>`);
const output=path.resolve(process.argv[2] || '/tmp/martec-monitor-preview.html');
await fs.writeFile(output,html);
console.log(output);
