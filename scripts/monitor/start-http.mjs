import {createRequire} from 'node:module';
import {PortalError,extractStartListing,italianDate,amount} from './adapters.mjs';
const require=createRequire(import.meta.url), domino=require('domino'), M=require('../../monitor-core.js');

export function startDocument(html,url) {
  const window=domino.createWindow(html,url);
  return window.document;
}
function visible(node) {
  for(let el=node;el;el=el.parentElement) if(el.hidden || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(el.getAttribute?.('style') || ''))return false;
  return true;
}
export function checkStartInteractive(doc,url) {
  for(const node of Array.from(doc.querySelectorAll('.frc-captcha,.g-recaptcha:not([data-size="invisible"]),.h-captcha:not([data-size="invisible"]),input[autocomplete="one-time-code"],input[name*="otp"],iframe[src*="recaptcha"]'))) {
    if(visible(node))throw new PortalError('interactive','Verifica interattiva richiesta: gestione manuale');
  }
  if(/\/oauth|\/sso/i.test(new URL(url).pathname) || (!doc.querySelector('input[type="password"]') && /\/identity\/auth/i.test(new URL(url).pathname)
    && /accedi con spid|accedi con cie|conferma l.accesso/i.test(doc.body?.textContent || '')))throw new PortalError('interactive','Identità digitale richiesta: gestione manuale');
}
export async function collectStartHttp({context,portal,credentials,previous=[],following=new Set()}) {
  const allowed=url=>{const safe=M.safeUrl(url);if(!safe || !portal.allowedHosts.includes(new URL(safe).hostname))throw new PortalError('interactive','Accesso esterno: gestione manuale');return safe;};
  async function load(url,form) {
    url=allowed(url);
    for(let hops=0;hops<6;hops++) {
      if(Date.now()>=(portal.deadline || Infinity)-3000)throw new PortalError('budget','Tempo del controllo esaurito');
      const response=await context.request.fetch(url,{method:form ? 'POST' : 'GET',...(form ? {form} : {}),maxRedirects:0,
        timeout:Math.max(1,Math.min(20000,(portal.deadline || Infinity)-Date.now()-2000))});
      const status=response.status();
      if([301,302,303,307,308].includes(status)) {
        const location=response.headers().location;
        if(!location)throw new PortalError('network','Reindirizzamento non valido');
        url=allowed(new URL(location,url).href);
        if(/\/oauth|\/sso/i.test(new URL(url).pathname))throw new PortalError('interactive','Identità digitale richiesta: gestione manuale');
        // Never repeat a credential-bearing POST at a redirect destination.
        form=undefined;continue;
      }
      if(status>=400)throw new PortalError('network','Portale non disponibile');
      const html=await response.text();
      if(html.length>4*1024*1024)throw new PortalError('layout','Pagina troppo grande');
      const doc=startDocument(html,url);checkStartInteractive(doc,url);return {doc,url};
    }
    throw new PortalError('layout','Troppi reindirizzamenti');
  }
  let current=await load(portal.loginUrl);
  const form=current.doc.querySelector('form.loginForm');
  if(!form?.querySelector('input[type="password"]'))throw new PortalError('layout','Modulo START non riconosciuto');
  if(!credentials.username || !credentials.password)throw new PortalError('credentials','Credenziali START mancanti');
  const fields={};
  for(const input of Array.from(form.querySelectorAll('input[type="hidden"][name]')))fields[input.name]=input.value;
  Object.assign(fields,{username:credentials.username,password:credentials.password,submitButton:'Accedi'});
  current=await load(new URL(form.getAttribute('action'),current.url).href,fields);
  if(current.doc.querySelector('form.loginForm input[type="password"]')) {
    const invalid=/credenziali[^\n]{0,60}(?:errat|non valid)|password[^\n]{0,60}(?:errat|non corrett)|autenticazione fallita|accesso negato/i.test(current.doc.body.textContent);
    throw new PortalError(invalid ? 'credentials' : 'layout','Accesso START non confermato');
  }
  const privateLists=Array.from(current.doc.querySelectorAll('a[href]')).filter(a=>/invitat|mie gare|gare riservat|comunicazioni/i.test(a.textContent)
    && /\/sourcing\/|\/initiatives\//.test(a.href) && !/save|delete|submit|partecip|presenta|iscrivi|logout|exit|invia/i.test(a.href)).map(a=>a.href);
  const rows=[],seen=new Set();let partial=false,pages=0;
  for(const first of new Set([portal.searchUrl,...privateLists])) {
    let next=first;
    for(let n=0;next && n<(portal.maxPages || 20);n++) {
      if(Date.now()>=(portal.deadline || Infinity)-5000){partial=true;break;}
      try{current=await load(next);}catch(error){if(error.code==='interactive')throw error;partial=true;break;}
      const batch=extractStartListing(current.doc);
      if(!batch.length){partial=true;break;}
      const stamp=batch.map(t=>t.sourceUrl).join('|');if(seen.has(stamp)){partial=true;break;}seen.add(stamp);pages++;
      rows.push(...batch.map(raw=>({...raw,portalKey:portal.key,portale:portal.name,publishedAt:italianDate(raw.publishedRaw),base_asta:amount(raw.importoRaw)})));
      next=Array.from(current.doc.querySelectorAll('a[href]')).find(a=>/Successivo/.test(a.textContent))?.href || '';
      if(next && n+1===(portal.maxPages || 20))partial=true;
    }
  }
  const tenders=[...new Map(rows.map(t=>[t.sourceUrl,t])).values()];
  for(const old of previous.filter(t=>following.has(t.id)))if(!tenders.some(t=>t.num_rdo===old.num_rdo))tenders.push({...old});
  for(const item of tenders) {
    const old=previous.find(t=>t.num_rdo===item.num_rdo);item.documents=old?.documents || [];
    if(Date.now()>=(portal.deadline || Infinity)-5000){item.detailsPending=true;partial=true;continue;}
    try {
      const {doc}=await load(item.sourceUrl),root=doc.querySelector('main') || doc.querySelector('#content') || doc.body;
      // JavaScript-only detail pages require a separate verified integration.
      if(doc.querySelector('tendering-app')){item.detailsPending=true;partial=true;continue;}
      const text=root.textContent || '';
      const deadline=text.match(/(?:scadenza|data chiusura)[^0-9]{0,40}(\d{1,2}[/-]\d{1,2}[/-]\d{4}(?:\s*\d{1,2}:\d{2})?)/i)?.[1];
      if(deadline)item.scadenza=italianDate(deadline);
      const documents=Array.from(root.querySelectorAll('a[href]')).filter(a=>/\.(?:pdf|zip|docx?|xlsx?|p7m)(?:[?#]|$)/i.test(a.href))
        .map(a=>({url:a.href,name:(a.textContent || 'Documento').replace(/\s+/g,' ').trim()}));
      if(documents.length)item.documents=documents;
      else{item.detailsPending=true;partial=true;}
    }catch(error){if(error.code==='interactive')throw error;item.detailsPending=true;partial=true;}
  }
  return {tenders,pages,partial:partial || !privateLists.length,message:partial ? 'Raccolta START parziale: alcune schede o allegati richiedono un collegamento aggiuntivo.' : !privateLists.length ? 'Inviti e comunicazioni riservate da verificare.' : ''};
}
