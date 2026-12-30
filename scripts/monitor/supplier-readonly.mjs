import {PortalError,checkInteractive,italianDate,amount} from './adapters.mjs';
import {extractEmpuliaTables,cleanLink} from './empulia.mjs';
export function hasAuthenticatedMenu() {
  if(Array.from(document.querySelectorAll('input[type="password"]')).some(el=>el.getClientRects().length))return false;
  return Array.from(document.querySelectorAll('a,button,[title],[alt]')).some(el=>
    /\b(?:esci|logout|log out|disconnetti)\b/i.test([el.textContent,el.getAttribute('title'),el.getAttribute('alt')].filter(Boolean).join(' '))
    || /logout|disconnetti/i.test(el.getAttribute('href') || ''));
}
export async function collectSupplierPortal({page,portal,credentials}) {
  if(!credentials.username || !credentials.password)throw new PortalError('credentials','Credenziali del portale mancanti');
  await page.goto(portal.loginUrl,{waitUntil:'domcontentloaded',timeout:25000});await checkInteractive(page);
  const form=page.locator(portal.loginForm.form);
  await form.locator(portal.loginForm.username).first().fill(credentials.username);
  await form.locator(portal.loginForm.password).first().fill(credentials.password);
  await form.locator(portal.loginForm.submit).first().click();
  await page.waitForFunction(hasAuthenticatedMenu,null,{timeout:15000}).catch(()=>null);await checkInteractive(page);
  if(!await page.evaluate(hasAuthenticatedMenu)) {
    const invalid=/credenziali[^\n]{0,40}(?:errat|non valid)|password[^\n]{0,40}(?:errat|non corrett)|accesso negato|dati[^\n]{0,30}non corrett|invalid (?:credentials|password)/i.test(await page.locator('body').innerText());
    throw new PortalError(invalid ? 'credentials' : 'layout','Accesso al portale non confermato');
  }
  return readSupplierArea({page,portal});
}
export async function readSupplierArea({page,portal}) {
  const discovery=await page.evaluate(()=>({headers:Array.from(document.querySelectorAll('th')).map(el=>(el.textContent || '').replace(/\s+/g,' ').trim()).slice(0,40),
    lists:Array.from(document.querySelectorAll('a[href]')).filter(a=>/gare|bandi|inviti|richieste di offerta|comunicazioni|procedure|tenders|rfq|^\s*rd[io]\s*$|avvisi in area pubblica/i.test(a.textContent)
      && !/save|delete|submit|partecipa|presenta|iscrivi|logout|exit|invia|nuovo/i.test(a.href)).map(a=>({label:(a.textContent || '').replace(/\s+/g,' ').trim().slice(0,80),url:a.href})).slice(0,20)}));
  // Keep the portal's normal CSRF-bearing navigation in memory only. Persisted
  // source links are cleaned; using them for this session would discard CSRF.
  const navigationLists=discovery.lists.filter(link=>{
    try {const url=new URL(link.url);return url.protocol==='https:' && portal.allowedHosts.includes(url.hostname) && !url.username && !url.password;}catch{return false;}
  });
  discovery.lists=discovery.lists.map(link=>({...link,url:cleanLink(link.url,portal)})).filter(link=>link.url);
  const parser=portal.key==='acquedottopugliese' ? (await import('./aqp.mjs')).extractAqpListings : portal.key==='sintel' ? (await import('./sintel-tables.mjs')).extractSintelListings : extractEmpuliaTables;
  const rows=[];let pages=0;
  discovery.views=[];
  const recordView=async name=>{
    rows.push(...await page.evaluate(parser));pages++;
    const view={name,headers:await page.locator('th,[role="columnheader"]').allTextContents()};
    if(process.env.MONITOR_DEBUG==='1') {
      const {redactPortalScreen}=await import('../monitor-gare-scanner.mjs');
      const body=await page.locator('body').innerText();
      view.screenText=redactPortalScreen(body,portal.credentials);
      view.screenEnd=redactPortalScreen(body.slice(-1800),portal.credentials);
      view.controls=await page.evaluate(()=>Array.from(document.querySelectorAll('button,a[title],input[type="image"],input[type="submit"]')).slice(0,30).map(el=>({tag:el.tagName,type:el.getAttribute('type'),id:el.id,title:el.getAttribute('title'),alt:el.getAttribute('alt'),label:el.getAttribute('aria-label'),text:(el.textContent || '').replace(/\s+/g,' ').trim().slice(0,80)})));
      view.controls=view.controls.map(c=>Object.fromEntries(Object.entries(c).map(([k,v])=>[k,typeof v==='string' ? redactPortalScreen(v,portal.credentials) : v])));
      view.submitButtons=[];
      for(const button of (await page.locator('input[type="submit"],button').all()).slice(0,10))view.submitButtons.push(redactPortalScreen(await button.ariaSnapshot(),portal.credentials));
    }
    discovery.views.push(view);
  };
  for(const name of portal.readOnlyMenus || []) {
    if(Date.now()>=(portal.deadline || Infinity)-15000)break;
    const link=page.getByText(name,{exact:true}).filter({visible:true}).first();if(!await link.isVisible().catch(()=>false))continue;
    try{await link.click({timeout:5000});await page.waitForLoadState('networkidle',{timeout:3000}).catch(()=>null);await checkInteractive(page);
      await recordView(name);
      if(portal.key==='acquedottopugliese' && name==='RdO') {
        const all=page.getByText('RDO per tutti',{exact:true}).filter({visible:true}).first();
        if(await all.isVisible().catch(()=>false)) {
          await all.click({timeout:5000});await page.waitForLoadState('networkidle',{timeout:3000}).catch(()=>null);await checkInteractive(page);
          await recordView('RDO per tutti');
          discovery.detailsRead=await (await import('./aqp.mjs')).readAqpDetails({page,portal,rows});
        }
      }
    }catch(error){if(error.code==='interactive')throw error;}
  }
  for(const source of navigationLists.slice(0,4)) {
    if(portal.key==='sintel' && /comunicazioni/i.test(source.label))continue;
    if(portal.key==='acquedottopugliese' && source.label==='RdO')continue;
    if(Date.now()>=(portal.deadline || Infinity)-5000)break;
    try{
      if(portal.key==='acquedottopugliese')await page.mouse.move(30,150);
      const name=new RegExp(source.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i');
      const anchor=page.locator('a[href]').filter({hasText:name}).first();
      if(!await anchor.count())await page.goto(source.url,{referer:page.url(),waitUntil:'domcontentloaded',timeout:15000});
      else if(await anchor.isVisible())await anchor.click({timeout:2500}).catch(()=>anchor.evaluate(el=>el.click()));
      else await anchor.evaluate(el=>el.click());
      await page.waitForLoadState('networkidle',{timeout:5000}).catch(()=>null);await checkInteractive(page);await recordView(source.label);
      if(portal.key==='acquedottopugliese' && ['RdI','Avvisi in Area Pubblica'].includes(source.label)) {
        const names=source.label==='RdI' ? ['Elenco RDI','RDI per tutti'] : ['Avvisi in Area Pubblica Correnti','Avvisi in Area Pubblica Passati'];
        for(const label of names) {
          if(Date.now()>=(portal.deadline || Infinity)-10000)break;
          await page.mouse.move(30,150);
          const category=page.getByTitle(source.label,{exact:true}).first();
          const sub=page.getByTitle(label,{exact:true}).first();
          if(!await sub.isVisible().catch(()=>false) && await category.count())await category.click({timeout:2000}).catch(()=>category.evaluate(el=>el.click()));
          if(!await sub.count())continue;
          await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:8000}).catch(()=>null),sub.click({timeout:2000}).catch(()=>sub.evaluate(el=>el.click()))]);
          await page.waitForLoadState('networkidle',{timeout:3000}).catch(()=>null);await checkInteractive(page);await recordView(label);
        }
      }
      if(portal.key==='sintel' && /^procedure$/i.test(source.label)) {
        const search=page.getByRole('button',{name:/^Trova$|^Cerca$|^Ricerca$|^Avvia ricerca$/i}).or(page.getByRole('link',{name:/^Cerca$|^Ricerca$/i})).filter({visible:true}).first();
        if(await search.isVisible().catch(()=>false)) {
          const {sintelDateFields}=await import('./sintel-tables.mjs'),fields=await page.evaluate(sintelDateFields);
          if(!Number.isInteger(fields.from) || !Number.isInteger(fields.to)){discovery.searchWindowUnavailable=true;continue;}
          const today=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date());
          await page.locator('input[type="text"]').nth(fields.from).fill(today+' 00:00:00');
          await page.locator('input[type="text"]').nth(fields.to).fill(today+' 23:59:59');
          discovery.searchWindow={field:'data-inizio',from:today+' 00:00:00',to:today+' 23:59:59'};
          await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:15000}).catch(()=>null),search.click({timeout:5000})]);
          await page.waitForLoadState('networkidle',{timeout:5000}).catch(()=>null);await checkInteractive(page);await recordView('Ricerca procedure');
        }
      }
    }
    catch(error){if(error.code==='interactive')throw error;}
  }
  const uniqueRows=new Map();
  for(const raw of rows) {const key=raw.num_rdo || raw.cig || raw.sourceUrl;const previous=uniqueRows.get(key);if(!previous || raw.detailRead || !previous.detailRead)uniqueRows.set(key,raw);}
  const tenders=[...uniqueRows.values()].map(raw=>({...raw,portalKey:portal.key,portale:portal.name,sourceUrl:cleanLink(raw.sourceUrl,portal) || portal.url,
    publishedAt:italianDate(raw.publishedRaw),scadenza:italianDate(raw.deadlineRaw),interestDeadline:italianDate(raw.interestDeadlineRaw),messageDeadline:italianDate(raw.messageDeadlineRaw),base_asta:amount(raw.importoRaw),detailsPending:true}));
  return {tenders:[...new Map(tenders.map(t=>[t.cig || t.num_rdo || t.titolo,t])).values()],pages,partial:true,discovery:{...discovery,authenticated:true},
    message:discovery.lists.length ? 'Area riservata raggiunta. Elenchi gare, inviti e allegati da verificare completamente.' : 'Area riservata raggiunta; sezione gare non ancora individuata e verificata.'};
}
