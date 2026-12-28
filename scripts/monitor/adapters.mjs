import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../../monitor-core.js');

export class PortalError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export async function inspectPortal(page,portal) {
  const response=await page.goto(allowed(portal.url,portal),{waitUntil:'domcontentloaded',timeout:20000});
  if(response && !response.ok()) throw new PortalError('network','Portale non disponibile');
  await page.waitForLoadState('networkidle',{timeout:6000}).catch(()=>null);
  await checkInteractive(page);
  return page.evaluate(()=>{
    const visible=el=>!!el.getClientRects().length;
    const inputs=[...document.querySelectorAll('input')].filter(visible).map(el=>({type:el.type,name:el.name || '',id:el.id || '',placeholder:el.placeholder || ''}));
    const text=document.body.innerText || '';
    return {checkedAt:new Date().toISOString(),hasPassword:inputs.some(i=>i.type==='password'),
      hasIdentityLogin:/entra con spid|accedi con spid|accedi con cie/i.test(text),
      hasCaptcha:[...document.querySelectorAll('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], input[name*="captcha" i]')].some(el=>visible(el) && !/size=invisible/.test(el.src || '')),
      platform:document.querySelector('app-root') ? 'angular' : document.querySelector('script[src*="alboeproc.nocache"]') ? 'net4market' : document.querySelector('.list-item, #loginForm') ? 'portale-appalti' : 'unknown',
      inputs:inputs.slice(0,12),tableCount:document.querySelectorAll('table').length};
  });
}
export function italianDate(value) {
  const iso = String(value || '').match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if(iso) return iso[1];
  const date = String(value || '').match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/);
  return date ? `${date[3]}-${date[2].padStart(2,'0')}-${date[1].padStart(2,'0')}` : '';
}
export function amount(value) {
  const number = String(value || '').replace(/[^\d.,-]/g,'').replace(/\.(?=\d{3}(?:\D|$))/g,'').replace(',','.');
  return Number(number) || 0;
}
function allowed(url, portal) {
  const safe = M.safeUrl(url);
  if(!safe || !(portal.allowedHosts || []).includes(new URL(safe).hostname)) throw new PortalError('configuration', 'Indirizzo del portale da verificare');
  return safe;
}
async function goto(page, url, portal) {
  if(portal.deadline && Date.now()+1000 >= portal.deadline) throw new PortalError('budget','Tempo del controllo esaurito');
  const response = await page.goto(allowed(url, portal), {waitUntil:'domcontentloaded', timeout:Math.max(1,Math.min(45000,(portal.deadline || Infinity)-Date.now()-1000))});
  if(response && !response.ok()) throw new PortalError('network', 'Il portale ha risposto con errore '+response.status());
  if(!(portal.allowedHosts || []).includes(new URL(page.url()).hostname)) throw new PortalError('interactive', 'Accesso esterno o identità digitale: gestione manuale');
  await checkInteractive(page);
}
export async function checkInteractive(page) {
  const otp = page.locator('input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="verification" i]');
  for(let i=0; i<await otp.count(); i++) if(await otp.nth(i).isVisible()) throw new PortalError('interactive', 'Il portale richiede un codice o una conferma: gestione manuale');
  const body = await page.locator('body').innerText();
  const password = await page.locator('input[type="password"]').first().isVisible().catch(() => false);
  const loginRoute=/login|auth\.wp|signin|\/sso(?:\/|$)/i.test(page.url());
  if(!password && loginRoute && /entra con spid|accedi con spid|accedi con cie|conferma (?:l.accesso|sull.app)|verifica di essere umano/i.test(body)) {
    throw new PortalError('interactive', 'Il portale richiede identità digitale o conferma interattiva: gestione manuale');
  }
}

// Functions passed to Playwright are also used against saved HTML fixtures in tests.
export function extractCnrListing() {
  const compact = value => String(value || '').replace(/\s+/g,' ').trim();
  return [...document.querySelectorAll('table tbody tr')].map(row => {
    const cell = row.querySelector('td:last-child');
    const link = cell?.querySelector('a[href]');
    if(!link) return null;
    const body = compact(cell.textContent).replace(/^Apri il documento\s*/i,'');
    const title = compact([...cell.querySelectorAll('p')].map(p => p.textContent).join(' ')) || body;
    return {titolo:title, descrizione:body, sourceUrl:link.href,
      protocolDateRaw:body.match(/\bdel\s+(\d{1,2}[-/]\d{1,2}[-/]\d{4})/)?.[1] || '',
      num_rdo:'', ente:'CNR', tipologia:/affidamento diretto/i.test(body) ? 'Affidamento diretto' : 'Procedura di gara'};
  }).filter(Boolean);
}
export function extractDetail() {
  const root = document.querySelector('main article') || document.querySelector('main') || document.body;
  const text = root.innerText || '';
  const docs = [...root.querySelectorAll('a[href]')].filter(a => /\.(?:pdf|zip|docx?|xlsx?|p7m)(?:[?#]|$)|\/system\/files|\/sites\/default\/files\/|downloadDocumento|download[^?#]*\.action/i.test(a.href));
  return {cig:text.match(/\bCIG\s*[:\-]?\s*([A-Z0-9]{10})\b/i)?.[1]?.toUpperCase() || '',
    publicationRaw:text.match(/(?:data (?:di )?pubblicazione|pubblicato il)[^\n]{0,60}/i)?.[0] || '',
    deadlineRaw:text.match(/(?:scadenza|termine (?:di presentazione|presentazione offerte))[^\n]{0,80}/i)?.[0] || '',
    documents:[...new Map(docs.map(a => [a.href,{name:(a.innerText || a.title || 'Documento').trim(),url:a.href}])).values()]};
}
export async function collectCnr({page, portal, previous, following, previousRun}) {
  let url = portal.searchUrl;
  let partial = false;
  let pages = 0;
  const rows = [];
  const visited = new Set();
  const known = new Set(previous.map(item => item.sourceUrl));
  let knownPages = 0;
  let resumed = false;
  const resumeUrl=previousRun?.nextPage || '';
  while(url && pages < (portal.maxPages || 25) && Date.now() < (portal.deadline || Infinity)-5000) {
    if(visited.has(url)) throw new PortalError('layout', 'Paginazione ripetuta: controllo incompleto');
    visited.add(url);
    await goto(page,url,portal);
    const items = await page.evaluate(extractCnrListing);
    if(!items.length) throw new PortalError('layout', 'Elenco CNR non riconosciuto: controllo da verificare');
    rows.push(...items.map(item => ({...item, portale:portal.name, portalKey:portal.key,
      protocolDate:italianDate(item.protocolDateRaw),publishedAt:''})));
    pages++;
    knownPages = items.every(item => known.has(item.sourceUrl)) ? knownPages+1 : 0;
    url = await page.locator('a[rel="next"]').first().getAttribute('href').then(href => href ? new URL(href,page.url()).href : '').catch(() => '');
    if(knownPages >= 2 && previous.length && !resumed) {
      if(resumeUrl && !visited.has(resumeUrl)) { url=resumeUrl; resumed=true; knownPages=0; }
      else if(!resumeUrl && previousRun?.coverageComplete) { url=''; break; }
    }
  }
  partial = !!url;
  const unique = [...new Map(rows.map(row => [row.sourceUrl,row])).values()];
  // Followed procedures are always revisited, even when they leave the first pages.
  for(const item of previous.filter(item => following.has(item.id))) if(!unique.some(row => row.sourceUrl === item.sourceUrl)) unique.push({...item});
  let detailErrors = 0;
  for(const item of unique) {
    if(Date.now() >= (portal.deadline || Infinity)-5000) {
      const old=previous.find(row=>row.sourceUrl === item.sourceUrl);
      if(old) Object.assign(item,{documents:old.documents || [],scadenza:old.scadenza,cig:old.cig,publishedAt:old.publishedAt});
      item.detailsPending=true;detailErrors++;continue;
    }
    try {
      await goto(page,item.sourceUrl,portal);
      const detail = await page.evaluate(extractDetail);
      Object.assign(item, detail, {scadenza:italianDate(detail.deadlineRaw),publishedAt:italianDate(detail.publicationRaw)});
      item.documents = item.documents.filter(d => M.safeUrl(d.url));
      item.detailsPending=false;
    } catch(error) {
      if(error.code === 'interactive') throw error;
      detailErrors++;
      // Do not turn a failed detail read into deletion of previously known fields.
      const old = previous.find(row => row.sourceUrl === item.sourceUrl);
      if(old) Object.assign(item,{documents:old.documents || [], scadenza:old.scadenza, cig:old.cig});
    }
  }
  return {tenders:unique, partial:partial || detailErrors > 0, pages,nextPage:url,coverageComplete:!url,
    message:partial ? 'Raggiunto il limite di pagine: copertura parziale, ampliare o verificare la ricerca.' : detailErrors ? `${detailErrors} schede non leggibili: riprovare al prossimo controllo.` : ''};
}

export function extractFareListing() {
  const compact = value => String(value || '').replace(/\s+/g,' ').trim();
  const linesOf = value => String(value || '').split('\n').map(compact).filter(Boolean);
  const after = (lines,label) => {
    const index = lines.findIndex(line => line.toLowerCase().startsWith(label.toLowerCase()));
    if(index < 0) return '';
    return lines[index].slice(label.length).replace(/^\s*:\s*/,'').trim() || lines[index+1] || '';
  };
  const cards = new Map();
  for(const node of document.querySelectorAll('body *')) {
    if(node.children.length || !/^COD\.\s*[A-Z0-9-]+/i.test(compact(node.textContent))) continue;
    let card = node;
    for(let depth=0; depth<10 && card.parentElement; depth++) {
      card = card.parentElement;
      if(/Stazione appaltante/i.test(card.innerText) && /Termine/i.test(card.innerText)) break;
    }
    const lines = linesOf(card.innerText);
    const code = card.innerText.match(/COD\.\s*([A-Z0-9-]+)/i)?.[1];
    if(!code || cards.has(code)) continue;
    const title = lines.find(line => /^PROCEDURA|^AVVISO|^BANDO|^AFFIDAMENTO|^GARA/i.test(line)) || lines.find(line => line.length > 30) || code;
    const link = [...card.querySelectorAll('a[href]')].find(a => /dettagli|bando/i.test(a.href));
    cards.set(code,{num_rdo:code, titolo:title, descrizione:title, ente:after(lines,'Stazione appaltante'),
      sourceUrl:link?.href || `https://app.fareappalti.it/Bando/Dettagli/${code}`,
      cig:after(lines,'CIG').match(/\b[A-Z0-9]{10}\b/i)?.[0] || '',
      pubblicazioneRaw:after(lines,'Pubblicazione'), scadenzaRaw:after(lines,'Termine'),
      importoRaw:after(lines,'Importo') || after(lines,"Base d'asta"), tipologia:after(lines,'Procedura di gara')});
  }
  return [...cards.values()];
}
export async function collectFare({page, context, portal, credentials,previous=[]}) {
  if(!credentials.username || !credentials.password) throw new PortalError('credentials','Credenziali FareAppalti mancanti nella sezione Portali');
  await goto(page,portal.loginUrl,portal);
  await page.locator('input[type="password"]').first().waitFor({state:'visible',timeout:15000}).catch(() => null);
  let submitted = false;
  for(const surface of [page,...page.frames().filter(frame => frame !== page.mainFrame())]) {
    const password = surface.locator('input[type="password"]').first();
    if(!await password.isVisible().catch(() => false)) continue;
    const email = surface.locator('input[type="email"]:visible, input[autocomplete="username"]:visible, input[name*="email" i]:visible, input[name*="username" i]:visible');
    const user = await email.count() ? email.first() : surface.locator('input[type="text"]:visible').first();
    await user.fill(credentials.username);
    await password.fill(credentials.password);
    const submit=surface.getByRole('button',{name:/accedi|login|sign in/i}).first();
    if(await submit.isVisible().catch(() => false)) await submit.click(); else await password.press('Enter');
    submitted = true;
    break;
  }
  if(!submitted) { await checkInteractive(page); throw new PortalError('layout','Modulo di accesso non riconosciuto'); }
  await page.waitForFunction(()=>{
    const invalid=/credenziali[^\n]{0,40}(?:errat|non valid)|password[^\n]{0,30}(?:errat|non corrett|non valid)|invalid credentials|utente[^\n]{0,30}(?:inesistente|non trovato)/i.test(document.body.innerText);
    return invalid || [...document.querySelectorAll('input[type="password"]')].every(el=>!el.getClientRects().length);
  },null,{timeout:20000}).catch(()=>null);
  await checkInteractive(page);
  if(await page.locator('input[type="password"]').first().isVisible().catch(() => false)) {
    const invalid=/credenziali[^\n]{0,40}(?:errat|non valid)|password[^\n]{0,30}(?:errat|non corrett|non valid)|invalid credentials|utente[^\n]{0,30}(?:inesistente|non trovato)/i.test(await page.locator('body').innerText());
    throw new PortalError(invalid ? 'credentials' : 'layout',invalid ? 'Credenziali rifiutate dal portale' : 'Accesso non confermato: modulo da verificare');
  }
  await goto(page,portal.searchUrl,portal);
  const items = [];
  const visited = new Set();
  let more = false;
  let pages = 0;
  for(; pages < (portal.maxPages || 20); pages++) {
    if(Date.now() >= (portal.deadline || Infinity)-5000) {more=true;break;}
    await checkInteractive(page);
    await page.waitForFunction(() => /COD\.\s*[A-Z0-9-]+|nessun (?:bando|risultato)/i.test(document.body.innerText), null, {timeout:20000});
    const batch = await page.evaluate(extractFareListing);
    if(!batch.length && !/nessun (?:bando|risultato)/i.test(await page.locator('body').innerText())) throw new PortalError('layout','Elenco bandi non riconosciuto');
    const stamp = batch.map(item => item.num_rdo).join('|');
    if(visited.has(stamp)) throw new PortalError('layout','Paginazione FareAppalti non avanzata');
    visited.add(stamp); items.push(...batch);
    const next = page.locator('a[rel="next"], button[aria-label="Next page"], button[aria-label="Pagina successiva"], a:has-text("Successiva")').first();
    more = await next.isVisible().catch(() => false) && await next.isEnabled().catch(() => false);
    if(!more) break;
    await next.click();
    await page.waitForFunction(previous => !document.body.innerText.includes(previous), batch[0]?.num_rdo || '', {timeout:15000}).catch(() => null);
  }
  const tenders = [];
  let detailErrors = 0;
  for(const raw of items) {
    const item = {...raw, portalKey:portal.key, portale:portal.name, publishedAt:italianDate(raw.pubblicazioneRaw),
      scadenza:italianDate(raw.scadenzaRaw), base_asta:amount(raw.importoRaw)};
    if(Date.now() >= (portal.deadline || Infinity)-5000) {
      const old=previous.find(row=>row.num_rdo === item.num_rdo);item.documents=old?.documents || [];item.detailsPending=true;
      detailErrors++;tenders.push(item);continue;
    }
    try {
      await goto(page,item.sourceUrl,portal);
      const details = await page.evaluate(extractDetail);
      item.documents = details.documents;
      if(details.cig) item.cig = details.cig;
    } catch(error) { if(error.code === 'interactive') throw error; detailErrors++; }
    tenders.push(item);
  }
  return {tenders, partial:more || detailErrors > 0, pages:pages+1,
    message:more ? 'Limite di pagine raggiunto: copertura parziale.' : detailErrors ? 'Alcuni documenti non sono stati letti.' : ''};
}

export async function collectPortal(options) {
  if(options.portal.adapter === 'cnr-public') return collectCnr(options);
  if(options.portal.adapter === 'fareappalti') return collectFare(options);
  if(options.portal.adapter === 'portale-appalti') return collectPortaleAppalti(options);
  throw new PortalError('configuration','Collegamento automatico da configurare e verificare');
}

export function extractPortaleAppaltiListing() {
  const compact=value=>String(value || '').replace(/\s+/g,' ').trim();
  return [...document.querySelectorAll('.list-item')].map(card=>{
    const fields={};
    for(const row of card.querySelectorAll('.list-item-row')) {
      const label=row.querySelector('label');if(!label) continue;
      fields[compact(label.textContent).replace(/\s*:\s*$/,'').toLowerCase()]=compact(row.textContent.replace(label.textContent,''));
    }
    const link=[...card.querySelectorAll('a[href]')].find(a=>/visualizza scheda/i.test(a.textContent+' '+a.title) || /\/view\.action/i.test(a.href));
    const titolo=fields.titolo || fields.oggetto;
    if(!link || !titolo) return null;
    const url=new URL(link.href);url.searchParams.delete('_csrf');url.searchParams.delete('JSESSIONID');
    return {titolo,descrizione:titolo,sourceUrl:url.href,ente:fields['stazione appaltante'] || '',
      num_rdo:fields['riferimento procedura'] || fields['codice gara'] || url.searchParams.get('codice') || '',
      cig:fields.cig || '',tipologia:fields['tipologia appalto'] || '',publishedRaw:fields['data pubblicazione'] || '',
      deadlineRaw:fields['data scadenza'] || '',importoRaw:fields.importo || '',sourceStatus:fields.stato || ''};
  }).filter(Boolean);
}
export async function collectPortaleAppalti({page,portal,credentials,previous,following}) {
  if(!credentials.username || !credentials.password) throw new PortalError('credentials','Credenziali del portale mancanti');
  await goto(page,portal.loginUrl,portal);
  const form=page.locator('form#loginForm');
  await form.locator('input[name="username"]').waitFor({state:'visible',timeout:12000}).catch(()=>null);
  if(!await form.locator('input[type="password"]').isVisible().catch(()=>false)) {
    await checkInteractive(page);throw new PortalError('layout','Modulo di autenticazione non riconosciuto');
  }
  await form.locator('input[name="username"]').fill(credentials.username);
  await form.locator('input[type="password"]').fill(credentials.password);
  await form.locator('input[type="submit"]').click();
  await page.waitForLoadState('networkidle',{timeout:15000}).catch(()=>null);
  await checkInteractive(page);
  if(await page.locator('form#loginForm input[type="password"]').isVisible().catch(()=>false)) throw new PortalError('credentials','Accesso al portale non riuscito');
  const privateLists=await page.evaluate(()=>[...document.querySelectorAll('a[href]')]
    .filter(a=>/invitat|mie gare|gare riservat|comunicazioni/i.test(a.textContent) && /\.wp(?:\?|$)/i.test(a.href)
      && !/save|delete|remove|insert|submit|partecip|presenta|iscrivi|registra|logout|exit|invia/i.test(a.href))
    .map(a=>a.href));
  const lists=[...new Set([...(portal.searchUrls || [portal.searchUrl]),...privateLists])]
    .filter(url=>url && (portal.allowedHosts || []).includes(new URL(url).hostname));
  const rows=[],visited=new Set();let partial=false,pages=0;
  for(const first of lists) {
    if(Date.now() >= (portal.deadline || Infinity)-5000) {partial=true;break;}
    try {await goto(page,first,portal);} catch(error) {if(error.code === 'interactive')throw error;partial=true;continue;}
    for(let n=0;n<(portal.maxPages || 10);n++) {
      if(Date.now() >= (portal.deadline || Infinity)-5000) {partial=true;break;}
      await checkInteractive(page);
      const batch=await page.evaluate(extractPortaleAppaltiListing);
      const summary=await page.locator('.list-summary').innerText().catch(()=> '');
      if(!batch.length && !/\b0\s+risultat|nessun/i.test(summary)) {partial=true;break;}
      const stamp=page.url()+'|'+batch.map(t=>t.num_rdo || t.sourceUrl).join('|');
      if(visited.has(stamp)) {partial=true;break;}visited.add(stamp);pages++;
      rows.push(...batch.map(raw=>({...raw,portalKey:portal.key,portale:portal.name,publishedAt:italianDate(raw.publishedRaw),scadenza:italianDate(raw.deadlineRaw),base_asta:amount(raw.importoRaw)})));
      const next=page.locator('a[rel="next"], a[title*="successiva" i], input[type="submit"][title*="successiva" i], button[title*="successiva" i]').first();
      if(!await next.isVisible().catch(()=>false) || !await next.isEnabled().catch(()=>false)) break;
      if(n+1 === (portal.maxPages || 10)) {partial=true;break;}
      await next.click();await page.waitForLoadState('domcontentloaded');
    }
  }
  const tenders=[...new Map(rows.map(row=>[row.sourceUrl,row])).values()];
  for(const old of previous.filter(t=>following.has(t.id))) if(!tenders.some(t=>t.num_rdo && t.num_rdo === old.num_rdo || t.sourceUrl === old.sourceUrl)) tenders.push({...old});
  let detailErrors=0;
  for(const item of tenders) {
    if(Date.now() >= (portal.deadline || Infinity)-5000) {
      const old=previous.find(row=>row.num_rdo === item.num_rdo);item.documents=old?.documents || [];item.detailsPending=true;detailErrors++;continue;
    }
    try {await goto(page,item.sourceUrl,portal);const details=await page.evaluate(extractDetail);
      item.documents=details.documents;if(details.cig)item.cig=details.cig;
      if(!item.scadenza)item.scadenza=italianDate(details.deadlineRaw);
    } catch(error) {if(error.code === 'interactive')throw error;detailErrors++;}
  }
  return {tenders,pages,partial:partial || detailErrors>0 || !privateLists.length,
    message:[partial ? 'Alcuni elenchi non sono stati letti completamente.' : '',detailErrors ? 'Alcune schede o allegati richiedono un nuovo controllo.' : '',
      !privateLists.length ? 'Area riservata raggiunta; gli elenchi di inviti e comunicazioni devono ancora essere verificati.' : ''].filter(Boolean).join(' ')};
}
