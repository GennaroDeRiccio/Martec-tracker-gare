import {PortalError,checkInteractive,italianDate,amount} from './adapters.mjs';

export function extractEmpuliaTables() {
  const compact=value=>String(value || '').replace(/\s+/g,' ').trim(),result=[];
  for(const table of Array.from(document.querySelectorAll('table'))) {
    const rows=Array.from(table.rows || []);if(rows.length<2)continue;
    const header=Array.from(rows[0].cells || []).map(cell=>compact(cell.textContent).toLowerCase());
    const index=pattern=>header.findIndex(name=>pattern.test(name));
    const titleIndex=index(/^oggetto$|^oggetto (?:della gara|gara|procedura)$/);if(titleIndex<0)continue;
    const read=(cells,pattern)=>{const i=index(pattern);return i<0 ? '' : compact(cells[i]?.textContent);};
    for(const row of rows.slice(1)) {
      const cells=Array.from(row.cells || []),title=compact(cells[titleIndex]?.textContent);if(title.length<5)continue;
      const link=Array.from(cells[titleIndex].querySelectorAll('a[href]')).find(a=>/^https:/.test(a.href));
      const num_rdo=read(cells,/^registro di sistema$|^protocollo$|^codice (?:gara|procedura)$/),cig=read(cells,/^cig$/).match(/\b[A-Z0-9]{10}\b/i)?.[0] || '';
      if(!num_rdo && !cig)continue;
      result.push({titolo:title,descrizione:title,sourceUrl:link?.href || '',
        num_rdo,cig,ente:read(cells,/^ente$|stazione appaltante/),
        publishedRaw:read(cells,/pubblicazione/),deadlineRaw:read(cells,/scadenza|termine.*offert/),
        importoRaw:read(cells,/importo|base.*asta/),sourceStatus:read(cells,/^stato$/)});
    }
  }
  return result;
}
export function cleanLink(value,portal) {
  try {
    const url=new URL(value);if(url.protocol!=='https:' || !portal.allowedHosts.includes(url.hostname))return '';
    for(const key of Array.from(url.searchParams.keys()))if(/token|session|csrf|ticket|password|username|idazienda|^sid$|^_ncp$/i.test(key))url.searchParams.delete(key);
    url.hash='';return url.href;
  }catch{return '';}
}
export async function collectEmpulia({page,context,portal,credentials}) {
  if(!credentials.companyCode || !credentials.username || !credentials.password)throw new PortalError('credentials','Servono codice di accesso, nome utente e password EmPULIA');
  await page.goto(portal.loginUrl,{waitUntil:'domcontentloaded',timeout:25000});await checkInteractive(page);
  await page.locator('#login_idazienda').fill(credentials.companyCode);
  await page.locator('#login_username').fill(credentials.username);
  await page.locator('#login_password').fill(credentials.password);
  await page.locator('#submit1').click();
  await page.waitForLoadState('networkidle',{timeout:15000}).catch(()=>null);
  const activePages=(context?.pages?.() || [page]).filter(candidate=>!candidate.isClosed());
  if(activePages.length>1) {page=activePages.at(-1);await page.waitForLoadState('domcontentloaded',{timeout:10000}).catch(()=>null);}
  await checkInteractive(page);
  if(await page.locator('#login_password').isVisible().catch(()=>false)) {
    const invalid=/credenziali[^\n]{0,40}(?:errat|non valid)|password[^\n]{0,40}(?:errat|non corrett)|accesso negato|utente[^\n]{0,30}non (?:abilitato|valido)/i.test(await page.locator('body').innerText());
    throw new PortalError(invalid ? 'credentials' : 'layout','Accesso EmPULIA non confermato');
  }
  let authenticated=false;
  for(const frame of page.frames()) {
    await checkInteractive(frame);
    authenticated ||= await frame.evaluate(()=>Array.from(document.querySelectorAll('a,button,[title],[alt]')).some(el=>
      /\b(?:esci|logout|disconnetti|uscita)\b/i.test([el.textContent,el.getAttribute('title'),el.getAttribute('alt'),el.getAttribute('href')].filter(Boolean).join(' ')))).catch(()=>false);
  }
  if(!authenticated)throw new PortalError('layout','Autenticazione EmPULIA da verificare');
  const structures=await Promise.all(page.frames().map(frame=>frame.evaluate(()=>({headers:Array.from(document.querySelectorAll('th')).map(el=>(el.textContent || '').replace(/\s+/g,' ').trim()).slice(0,40),
    lists:Array.from(document.querySelectorAll('a[href]')).filter(a=>/gare|bandi|inviti|richieste di offerta|comunicazioni/i.test(a.textContent)
      && !/save|delete|submit|partecipa|presenta|iscrivi|logout|exit|invia|nuovo/i.test(a.href)).map(a=>({label:(a.textContent || '').replace(/\s+/g,' ').trim().slice(0,80),url:a.href})).slice(0,20)})).catch(()=>({headers:[],lists:[]}))));
  const discovery={headers:[...new Set(structures.flatMap(s=>s.headers))],lists:structures.flatMap(s=>s.lists)};
  discovery.lists=discovery.lists.map(link=>({...link,url:cleanLink(link.url,portal)})).filter(link=>link.url);
  const rows=(await Promise.all(page.frames().map(frame=>frame.evaluate(extractEmpuliaTables).catch(()=>[])))).flat();let pages=1;
  for(const source of discovery.lists.slice(0,4)) {
    if(Date.now()>=(portal.deadline || Infinity)-5000)break;
    try{await page.goto(source.url,{waitUntil:'domcontentloaded',timeout:15000});await checkInteractive(page);rows.push(...(await Promise.all(page.frames().map(frame=>frame.evaluate(extractEmpuliaTables).catch(()=>[])))).flat());pages++;}
    catch(error){if(error.code==='interactive')throw error;}
  }
  const tenders=rows.map(raw=>({...raw,portalKey:portal.key,portale:portal.name,sourceUrl:cleanLink(raw.sourceUrl,portal) || portal.url,
    publishedAt:italianDate(raw.publishedRaw),scadenza:italianDate(raw.deadlineRaw),base_asta:amount(raw.importoRaw),detailsPending:true}));
  return {tenders:[...new Map(tenders.map(t=>[t.cig || t.num_rdo || t.titolo,t])).values()],pages,partial:true,discovery:{...discovery,authenticated:true},
    message:'Accesso EmPULIA raggiunto. Copertura degli elenchi, paginazione, inviti e allegati da verificare.'};
}
