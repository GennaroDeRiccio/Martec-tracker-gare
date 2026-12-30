import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { collectPortal, inspectPortal, PortalError } from './monitor/adapters.mjs';
import { archiveDocuments, storageUsage } from './monitor/storage.mjs';
import { encryptDiagnostics } from './monitor/diagnostic-envelope.mjs';
const require = createRequire(import.meta.url);
const M = require('../monitor-core.js');

export async function retryPortal(task, {attempts = 3, sleep = ms => new Promise(resolve => setTimeout(resolve,ms))} = {}) {
  for(let attempt=1; attempt<=attempts; attempt++) {
    try { return {...await task(), attempts:attempt}; }
    catch(error) {
      if(['interactive','credentials','configuration','budget','layout'].includes(error.code) || attempt === attempts) { error.attempts=attempt; throw error; }
      await sleep(attempt*5000);
    }
  }
}
export function portalPageStructure() {
  const visible=el=>!!el.getClientRects().length;
  const body=document.body?.innerText || '';
  return {credentialRejected:/credenziali[^\n]{0,40}(?:errat|non valid)|password[^\n]{0,40}(?:errat|non corrett)|login[^\n]{0,20}(?:errat|fallit)|utente[^\n]{0,30}non (?:abilitato|valido|trovato)|accesso negato|account bloccato/i.test(body),
    passwordChangeRequired:/nuova password|cambia password|modifica password|conferma password|password scadut/i.test(body),
    authenticationChoices:/Servizio di autenticazione/.test(body) ? Array.from(document.querySelectorAll('body *')).filter(el=>(el.textContent || '').length<130 && /Nome\s+utente[\s\S]*password|Oppure utilizza altri metodi/i.test(el.textContent || '')).slice(-12).map(el=>({tag:el.tagName,role:el.getAttribute('role'),visible:visible(el),label:(el.textContent || '').replace(/\s+/g,' ').trim(),parents:[el.parentElement,el.parentElement?.parentElement].filter(Boolean).map(p=>({tag:p.tagName,id:p.id,className:p.className}))})) : [],
    gridHeaders:Array.from(document.querySelectorAll('th,.x-grid3-hd-inner')).map(el=>(el.textContent || '').replace(/\s+/g,' ').trim()).slice(0,40),
    inputNames:Array.from(document.querySelectorAll('input')).filter(visible).map(el=>({type:el.type,name:el.name || '',id:el.id || '',placeholder:el.placeholder || ''})).slice(0,12),
    navigationLabels:[...new Set(Array.from(document.querySelectorAll('body *')).filter(el=>!el.children.length && /^(?:gare|bandi di gara|bandi e avvisi|comunicazioni|inviti|logout|esci|rdo|richieste di offerta)$/i.test((el.textContent || '').trim())).map(el=>(el.textContent || '').trim()))].slice(0,20),
    formCount:document.querySelectorAll('form').length,tableCount:document.querySelectorAll('table').length,
    screenText:body.slice(0,2200),
    hasLoginButton:Array.from(document.querySelectorAll('button,input[type="submit"]')).some(el=>visible(el) && /login|accedi|entra|accesso/i.test(el.textContent || el.getAttribute('value') || ''))};
}
export function redactPortalScreen(value,credentials={}) {
  let result=String(value || '');
  for(const secret of Object.values(credentials).filter(v=>typeof v==='string' && v.length>=2).sort((a,b)=>b.length-a.length)) {
    result=result.replace(new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),'[riservato]');
  }
  return result.replace(/https?:\/\/\S+/gi,'[collegamento]').replace(/Bearer\s+\S+/gi,'[riservato]').slice(0,1800);
}
export async function portalDiagnostics(context,credentials={}) {
  let timer;
  try {
    const inspect=async()=>{
      const pages=context?.pages?.() || [];
      const page=pages.filter(candidate=>!candidate.isClosed()).at(-1);if(!page)return {available:false};
      const frames=[];
      for(const frame of page.frames().slice(0,3)) {
        try{const structure=await frame.evaluate(portalPageStructure);
          if(process.env.MONITOR_DEBUG==='1')structure.screenText=redactPortalScreen(structure.screenText,credentials);else delete structure.screenText;
          frames.push(structure);
        }catch{frames.push({available:false});}
      }
      return {pageCount:pages.length,frames,...(process.env.MONITOR_DEBUG==='1' ? {transport:context.monitorTransport || []} : {})};
    };
    return await Promise.race([inspect(),new Promise(resolve=>{timer=setTimeout(()=>resolve({available:false}),2000);})]);
  }catch{return {available:false};}finally{clearTimeout(timer);}
}
export function isScheduledHour(now, config) {
  const hour = Number(new Intl.DateTimeFormat('it-IT',{timeZone:config.timezone || 'Europe/Rome',hour:'2-digit',hourCycle:'h23'}).format(now));
  return (config.allowedHours || [9,13,17]).includes(hour);
}
export function portalCompanyCode(record) {
  const explicit=record.companyCode || record.codiceDitta || record.codiceAccesso || record.idazienda || '';
  if(explicit)return String(explicit).trim();
  const found=String(record.note || '').match(/(?:codice\s*(?:di\s*)?(?:accesso|ditta|azienda)?|id[\s_.-]*azienda)[\s:=.-]+([A-Z0-9][A-Z0-9_.-]*)/i)?.[1] || '';
  return /^(?:accesso|ditta|azienda|di|utente|password|id)$/i.test(found) ? '' : found;
}
export function followedTenderIds(tenders,preferences) {
  return new Set(M.overlay(tenders,preferences).filter(t=>M.following(t)).map(t=>t.id));
}
export function portalPlans(saved, config, runs = []) {
  return M.registry(saved,config.portals || [],runs).map(summary => {
    const options = (config.portals || []).find(p => M.portalKey(p) === summary.key) || {};
    const record = saved.find(p => M.portalKey(p) === summary.key) || {};
    return {...options,...summary,enabled:options.enabled !== false && !summary.excluded,
      credentials:{companyCode:portalCompanyCode(record),username:record.username || process.env[options.usernameSecret || ''] || '',
        password:record.password || process.env[options.passwordSecret || ''] || ''}};
  });
}
export function supabaseApi(config, fetchImpl = fetch) {
  const base = (process.env.SUPABASE_URL || '').replace(/\/$/,'');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!M.safeUrl(base) || !key) throw new Error('Configurare i secret del workflow.');
  if(config.projectRef && new URL(base).hostname !== config.projectRef+'.supabase.co') throw new Error('Il workflow punta a un progetto diverso da quello del gestionale.');
  const headers = {apikey:key, authorization:`Bearer ${key}`};
  async function request(route, options = {}) {
    const response = await fetchImpl(base+route,{...options,headers:{...headers,...options.headers},signal:AbortSignal.timeout(60000)});
    if(!response.ok) throw new Error(`Richiesta archivio non riuscita (${response.status}); verificare configurazione e schema monitor.`);
    if(response.status === 204) return null;
    const body = await response.text();
    return body ? JSON.parse(body) : null;
  }
  const workspace = encodeURIComponent(config.workspaceId || 'shared');
  return {request,base,headers,
    readApp:async() => {
      const rows = await request(`/rest/v1/app_state?workspace_id=eq.${workspace}&select=payload`);
      if(!rows?.length) throw new Error('Workspace non trovato.');
      return rows[0].payload;
    },
    readMonitor:async() => {
      const rows = await request(`/rest/v1/monitor_data?workspace_id=eq.${workspace}&select=payload,updated_at`);
      return rows?.[0] || {payload:{tenders:[],runs:[]},updated_at:null};
    },
    saveMonitor:async(payload,version) => {
      if(!version) return request('/rest/v1/monitor_data?select=updated_at',{method:'POST',headers:{'content-type':'application/json',prefer:'return=representation'},
        body:JSON.stringify({workspace_id:config.workspaceId || 'shared',payload})});
      const rows = await request(`/rest/v1/monitor_data?workspace_id=eq.${workspace}&updated_at=eq.${encodeURIComponent(version)}&select=updated_at`,{
        method:'PATCH',headers:{'content-type':'application/json',prefer:'return=representation'},body:JSON.stringify({payload,updated_at:new Date().toISOString()})});
      if(!rows?.length) throw new Error('Aggiornamento concorrente: nessun dato sovrascritto.');
      return rows;
    }
  };
}
export async function main() {
  const config = JSON.parse(await fs.readFile(new URL('../monitor-gare.config.json',import.meta.url),'utf8'));
  if(process.env.SCANNER_FORCE !== '1' && !process.argv.includes('--force') && !isScheduledHour(new Date(),config)) {
    console.log('Fuori dagli orari 09:00, 13:00, 17:00 Europe/Rome.'); return;
  }
  const api = supabaseApi(config);
  const app = await api.readApp();
  const snapshot = await api.readMonitor();
  const payload = structuredClone(snapshot.payload);
  payload.tenders ||= []; payload.runs ||= [];
  const plans = portalPlans(app.portali || [],config,payload.runs);
  const requested=(process.env.MONITOR_PORTALS || '').split(',').map(s=>M.slug(s)).filter(Boolean);
  const activePlans=requested.length ? plans.filter(p=>requested.includes(p.key)) : plans;
  if(requested.length && !activePlans.length) throw new Error('Nessun portale richiesto configurato.');
  const pageLimit=Number(process.env.MONITOR_MAX_PAGES || 0);
  if(Number.isInteger(pageLimit) && pageLimit > 0) for(const p of activePlans) p.maxPages=Math.min(p.maxPages || 25,pageLimit);
  const preferences = app.monitorGare || [];
  const following = followedTenderIds(payload.tenders,preferences);
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({headless:true});
  let bytes = 0, storageReady = true, failures = 0;
  const debugScreenshots={};
  try { bytes = await storageUsage(api,config); } catch { storageReady=false; }
  let version=snapshot.updated_at;
  const checkpoint=async()=>{
    payload.portals=plans.map(p=>({key:p.key,name:p.name,url:p.url,adapter:p.adapter,accessMode:p.accessMode,monitorMode:p.monitorMode}));
    payload.updatedAt=new Date().toISOString();
    payload.storage={usedBytes:bytes,limitBytes:config.archive.maxBytes,available:storageReady};
    payload.schedule={timezone:config.timezone,hours:config.allowedHours};
    const saved=await api.saveMonitor(payload,version);
    if(!saved?.[0]?.updated_at) throw new Error('Salvataggio del monitor non confermato.');
    version=saved[0].updated_at;
  };
  try {
    for(const portal of activePlans) {
      const oldRun = payload.runs.find(r => r.portalKey === portal.key);
      const run = {portalKey:portal.key,name:portal.name,startedAt:new Date().toISOString(),attempts:0,
        lastSuccessAt:oldRun?.lastSuccessAt || '',nextPage:oldRun?.nextPage || '',coverageComplete:oldRun?.coverageComplete || false,
        excludedAt:oldRun?.excludedAt || '',status:'pending',count:0};
      if(!portal.enabled || portal.excluded) {
        Object.assign(run,{status:'excluded',message:portal.manualReason || 'Gestione manuale: accesso interattivo o automazione disabilitata.'});
      } else if(!portal.adapter) {
        Object.assign(run,{status:'pending',message:'Collegamento automatico da configurare e verificare.'});
        const probeUrl=portal.discoveryUrl || portal.url;
        if(oldRun?.discovery?.probeTarget===probeUrl && M.day(oldRun.discovery.checkedAt)===M.day(new Date())) run.discovery=oldRun.discovery;
        else if(probeUrl) {
          let probeContext;
          try {
            probeContext=await browser.newContext({locale:'it-IT',timezoneId:'Europe/Rome'});
            const host=new URL(probeUrl).hostname;
            if(/localhost|^127\.|^10\.|^192\.168\.|^169\.254\.|^\[/.test(host)) throw new PortalError('configuration','Host non supportato');
            const probePage=await probeContext.newPage();
            await probeContext.route('**/*',route=>route.request().isNavigationRequest() && new URL(route.request().url()).hostname !== host ? route.abort() : route.continue());
            run.discovery=await inspectPortal(probePage,{...portal,url:probeUrl,allowedHosts:[host]});
            run.discovery.probeTarget=probeUrl;
            if(run.discovery.hasCaptcha) Object.assign(run,{status:'excluded',excludedAt:new Date().toISOString(),message:'Conferma interattiva richiesta: gestione manuale.'});
          } catch(error) {
            if(error.code === 'interactive') Object.assign(run,{status:'excluded',excludedAt:new Date().toISOString(),message:'Identità digitale richiesta: gestione manuale.'});
            else run.discovery={checkedAt:new Date().toISOString(),unavailable:true,probeTarget:probeUrl};
          } finally {if(probeContext)await probeContext.close();}
        }
      } else {
        let context;
        const deadline=Date.now()+120000;
        try {
          const result = await retryPortal(async() => {
            if(context) await context.close();
            if(Date.now() >= deadline) throw new PortalError('budget','Tempo del controllo esaurito');
            context = await browser.newContext({locale:'it-IT',timezoneId:'Europe/Rome',acceptDownloads:false});
            context.setDefaultTimeout(12000);
            if(process.env.MONITOR_DEBUG==='1') {
              context.monitorTransport=[];
              const record=(url,data)=>{
                try {const parsed=new URL(url);
                  if(!portal.allowedHosts.includes(parsed.hostname))return;
                  context.monitorTransport.push({host:parsed.hostname,path:parsed.pathname,...data});
                  context.monitorTransport=context.monitorTransport.slice(-35);
                }catch{}
              };
              context.on('response',response=>{
                if(['document','xhr','fetch'].includes(response.request().resourceType()))record(response.url(),{status:response.status(),method:response.request().method()});
              });
              context.on('requestfailed',request=>record(request.url(),{failure:request.failure()?.errorText?.match(/ERR_[A-Z_]+/)?.[0] || 'request_failed'}));
            }
            let interactiveNavigation=false;
            await context.route('**/*',async route => {
              if(route.request().isNavigationRequest()) {
                const url = M.safeUrl(route.request().url());
                if(!url || !(portal.allowedHosts || []).includes(new URL(url).hostname)) { interactiveNavigation=true; return route.abort(); }
              }
              return route.continue();
            });
            let timer;
            try {
              const collect=collectPortal({page:await context.newPage(),context,portal:{...portal,deadline},credentials:portal.credentials,
                previous:payload.tenders.filter(t => M.sources(t).some(s => s.portalKey === portal.key)),following,previousRun:oldRun});
              const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{void context.close().catch(()=>{});reject(new PortalError('budget','Tempo del controllo esaurito'));},Math.max(1,deadline-Date.now()));});
              const result=await Promise.race([collect,timeout]);
              if(interactiveNavigation) throw new PortalError('interactive','Accesso esterno da verificare manualmente');
              return result;
            } catch(error) { if(interactiveNavigation) throw new PortalError('interactive','Accesso esterno da verificare manualmente'); throw error; }
            finally {clearTimeout(timer);}
          },{attempts:Math.min(3,Math.max(1,config.maxAttempts || 3))});
          if(process.env.MONITOR_DEBUG==='1' && result.partial)result.discovery={...result.discovery,diagnostics:await portalDiagnostics(context,portal.credentials)};
          payload.tenders = M.mergeTenders(payload.tenders,result.tenders);
          for(const id of followedTenderIds(payload.tenders,preferences))following.add(id);
          const selected = payload.tenders.filter(t => following.has(t.id) && M.sources(t).some(s => s.portalKey === portal.key));
          const archive = storageReady ? await archiveDocuments({api,config,portal,context,tenders:selected,usedBytes:bytes,deadline}) :
            {usedBytes:bytes,warnings:selected.some(t => t.documents?.length) ? ['Archivio documenti non disponibile: verificare configurazione.'] : []};
          bytes = archive.usedBytes;
          const partial = result.partial || archive.warnings.length > 0;
          Object.assign(run,{status:partial ? 'partial' : 'success',attempts:result.attempts,count:result.tenders.length,pages:result.pages,
            nextPage:result.nextPage || '',coverageComplete:result.coverageComplete || false,
            ...(result.discovery ? {discovery:result.discovery} : {}),
            message:[result.message,...archive.warnings].filter(Boolean).join(' '),lastSuccessAt:partial ? oldRun?.lastSuccessAt || '' : new Date().toISOString()});
          if(partial) failures++;
        } catch(error) {
          run.diagnostics=await portalDiagnostics(context,portal.credentials);
          const messages = {interactive:'Richiesta conferma interattiva: portale escluso dal monitor automatico.',
            credentials:'Credenziali mancanti o non valide: aggiornare la sezione Portali.',
            budget:'Il portale non ha completato il controllo nel tempo disponibile. Nuovo tentativo al prossimo orario.',
            configuration:'Collegamento automatico da configurare e verificare.',
            layout:'La pagina del portale è cambiata o la lettura è incompleta: collegamento da verificare.'};
          Object.assign(run,{status:error.code === 'interactive' ? 'excluded' : 'error',attempts:error.attempts || 1,
            errorCode:messages[error.code] ? error.code : error.name === 'TimeoutError' ? 'timeout' : 'network',
            ...(Number.isInteger(error.httpStatus) && error.httpStatus>=100 && error.httpStatus<=599 ? {httpStatus:error.httpStatus} : {}),
            failureLocation:String(error.stack || '').match(/(?:adapters|start-http|net4market|empulia|supplier-readonly|sintel)\.mjs:(\d+):\d+/)?.[1] || '',
            excludedAt:error.code === 'interactive' ? oldRun?.excludedAt || new Date().toISOString() : '',
            message:messages[error.code] || 'Controllo non riuscito dopo i tentativi automatici. Nuovo controllo al prossimo orario.'});
          failures++;
        } finally {
          if(context && process.env.MONITOR_DEBUG==='1' && process.env.MONITOR_DIAGNOSTICS_PUBLIC_KEY && ['acquedottopugliese','agenziaspazialeitaliana','sintel'].includes(portal.key)) {
            try {
              const target=context.pages().filter(p=>!p.isClosed()).at(-1);
              if(target)debugScreenshots[portal.key]=(await target.screenshot({fullPage:false,mask:[target.locator('input,textarea')],maskColor:'#000000',timeout:3000})).toString('base64');
            }catch{}
          }
          if(context) await context.close();
        }
      }
      run.finishedAt = new Date().toISOString();
      payload.runs = [run,...payload.runs.filter(r => r.portalKey !== portal.key)];
      payload.history = [run,...(payload.history || [])].slice(0,200);
      await checkpoint();
      console.log(`Controllo portale: ${portal.key}; ${run.status}; tentativi ${run.attempts}; risultati ${run.count}; codice ${run.errorCode || 'none'}; punto ${run.failureLocation || 'none'}`);
    }
  } finally {
    if(process.env.MONITOR_DEBUG==='1' && process.env.MONITOR_DIAGNOSTICS_PUBLIC_KEY) {
      try {const {captureMonitorPreview}=await import('./monitor/preview-check.mjs');Object.assign(debugScreenshots,await captureMonitorPreview(browser));}catch{}
    }
    await browser.close();
  }
  if(process.env.MONITOR_DEBUG==='1' && process.env.MONITOR_DIAGNOSTICS_PUBLIC_KEY) {
    const keys=new Set(activePlans.map(p=>p.key));
    const report=payload.runs.filter(r=>keys.has(r.portalKey)).map(r=>({portalKey:r.portalKey,status:r.status,
      count:r.count,errorCode:r.errorCode,httpStatus:r.httpStatus,failureLocation:r.failureLocation,diagnostics:r.diagnostics,discovery:r.discovery,
      screenshot:debugScreenshots[r.portalKey],
      sample:payload.tenders.filter(t=>M.sources(t).some(s=>s.portalKey===r.portalKey)).slice(0,8).map(t=>({reference:t.num_rdo,sourceUrl:t.sourceUrl,cig:t.cig,amount:t.base_asta,publishedAt:t.publishedAt,messageDeadline:t.messageDeadline,
        interestDeadline:t.interestDeadline,deadline:t.scadenza,documents:(t.documents || []).map(d=>({name:d.name,available:!!d.url,archived:!!d.storagePath}))}))}));
    for(const key of ['previewdesktop','previewmobile'])if(debugScreenshots[key])report.push({portalKey:key,status:'preview',screenshot:debugScreenshots[key]});
    await fs.writeFile('.monitor-diagnostics.enc.json',JSON.stringify(encryptDiagnostics(report,process.env.MONITOR_DIAGNOSTICS_PUBLIC_KEY)),{mode:0o600});
  }
  console.log(`Monitor salvato. Portali con errori o copertura parziale: ${failures}.`);
  if(failures) process.exitCode = 1;
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => {
  console.error('Scanner fermato: verificare accesso al workspace, schema monitor e secret. Nessun dato del gestionale è stato sovrascritto.');
  process.exitCode=1;
});
