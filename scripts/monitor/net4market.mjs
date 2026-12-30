import {PortalError,italianDate,amount} from './adapters.mjs';

export function extractNet4marketListing() {
  const compact=value=>String(value || '').replace(/\s+/g,' ').trim();
  const found=Array.from(document.querySelectorAll('tr')).map(row=>{
    const cells=Array.from(row.children).filter(el=>el.tagName==='TD');
    if(cells.length!==7)return null;
    const values=cells.map(cell=>compact(cell.textContent));
    if(!/^\d{2}\/\d{2}\/\d{4}$/.test(values[4]) || !values[1] || !values[2])return null;
    const title=Array.from(cells[2].querySelectorAll('[title]')).map(el=>el.title).find(Boolean) || values[2];
    return {ente:values[0],protocolReference:values[1],num_rdo:values[1],titolo:title,descrizione:title,sourceStatus:values[3],openingRaw:values[4],deadlineRaw:values[5]};
  }).filter(Boolean);
  for(const grid of Array.from(document.querySelectorAll('.x-grid3'))) {
    const headers=Array.from(grid.querySelectorAll('.x-grid3-header .x-grid3-hd-inner')).map(el=>compact(el.textContent).toLowerCase());
    const index=pattern=>headers.findIndex(label=>pattern.test(label));
    const titleIndex=index(/^oggetto(?: gara| della gara| procedura)?$|descrizione gara|^titolo$/);
    if(titleIndex<0 || !headers.some(label=>/cig|protocollo|codice gara|scadenza|chiusura|apertura/.test(label)))continue;
    for(const row of Array.from(grid.querySelectorAll('.x-grid3-row'))) {
      const cells=Array.from(row.querySelectorAll('.x-grid3-cell-inner'));
      const read=pattern=>{const i=index(pattern);return i<0 ? '' : compact(cells[i]?.textContent);};
      const titolo=compact(cells[titleIndex]?.textContent),cig=read(/^cig$/).match(/\b[A-Z0-9]{10}\b/i)?.[0] || '';
      const num_rdo=read(/protocollo|codice gara|riferimento|^id$|^rdo$/);if(!titolo || !cig && !num_rdo)continue;
      found.push({titolo,descrizione:titolo,cig,num_rdo,ente:read(/^ente$|stazione appaltante/),publishedRaw:read(/pubblicazione/),
        openingRaw:read(/apertura/),deadlineRaw:read(/scadenza|chiusura|termine/),importoRaw:read(/importo|base.*asta/),sourceStatus:read(/^stato$/)});
    }
  }
  return found;
}
export function extractNet4marketDetail() {
  const lines=(document.body.innerText || '').split('\n').map(s=>s.trim()).filter(Boolean);
  const read=label=>{const index=lines.findIndex(line=>line.toLowerCase().startsWith(label.toLowerCase()+':'));if(index<0)return '';return lines[index].slice(label.length+1).trim() || lines[index+1] || '';};
  const cigs=[];
  for(const row of Array.from(document.querySelectorAll('tr'))) {
    const cells=Array.from(row.children).filter(el=>el.tagName==='TD').map(el=>(el.textContent || '').replace(/\s+/g,' ').trim());
    for(let i=1;i<cells.length;i++)if(/^\d+$/.test(cells[i-1]) && /^[A-Z0-9]{10}$/i.test(cells[i]))cigs.push(cells[i]);
  }
  return {titolo:read('Oggetto'),ente:read('Ente'),description:read('Testo'),openingRaw:read('Data apertura'),deadlineRaw:[read('Data chiusura'),read('Ora chiusura')].filter(Boolean).join(' '),cig:cigs[0] || '',
    documents:Array.from(document.querySelectorAll('a[href]')).filter(a=>/\.(?:pdf|zip|docx?|xlsx?|p7m)(?:[?#]|$)/i.test(a.href)).map(a=>({name:(a.textContent || 'Documento').trim(),url:a.href}))};
}
async function readPublicDetails(page,portal,rows) {
  for(const item of rows) {
    if(Date.now()>=(portal.deadline || Infinity)-25000)break;
    try {
      let row=page.getByText(item.protocolReference,{exact:true}).locator('xpath=ancestor::tr[1]');
      if(item.deadlineRaw)row=row.filter({hasText:item.deadlineRaw});row=row.first();
      const cell=row.locator(':scope > td').last(),button=cell.locator('button').first(),image=cell.locator('img').first();
      if(await button.count())await button.click({timeout:4000});else if(await image.count())await image.click({timeout:4000});else await cell.click({timeout:4000});
      await page.getByText('Informazioni Bando',{exact:true}).first().waitFor({state:'visible',timeout:6000});
      await page.waitForFunction(()=>/Oggetto:/.test(document.body.innerText),null,{timeout:5000});
      const detail=await page.evaluate(extractNet4marketDetail);
      if(detail.titolo){item.titolo=detail.titolo;item.descrizione=detail.description || detail.titolo;}
      if(detail.ente)item.ente=detail.ente;if(detail.cig)item.cig=detail.cig;
      if(detail.deadlineRaw)item.deadlineRaw=detail.deadlineRaw;item.documents=detail.documents;
      await page.evaluate(()=>{
        window.__martecCopiedUrl='';
        const remember=value=>{try{const url=new URL(value);if(url.protocol==='https:' && url.hostname===location.hostname && url.searchParams.has('idProcedura'))window.__martecCopiedUrl=url.href;}catch{}};
        try{navigator.clipboard.writeText=async value=>{remember(value);};}catch{}
        const original=document.execCommand?.bind(document);
        document.execCommand=(command,...args)=>{if(command==='copy'){const active=document.activeElement;remember(active?.tagName==='TEXTAREA' ? active.value : window.getSelection()?.toString());return true;}return original?.(command,...args) || false;};
      });
      const copy=page.getByText('Copia link diretto',{exact:true}).first();
      if(await copy.isVisible().catch(()=>false))await copy.click({timeout:4000});
      const copied=await page.evaluate(()=>window.__martecCopiedUrl || '');
      if(copied){const url=new URL(copied);url.searchParams.delete('_csrf');url.searchParams.delete('JSESSIONID');url.searchParams.delete('_ncp');item.sourceUrl=url.href;}
      item.detailsPending=!copied || !detail.documents.length;
    }catch{item.detailsPending=true;}
    try{await page.goto(portal.searchUrl,{waitUntil:'domcontentloaded',timeout:10000});await page.locator('input[type="password"]').first().waitFor({state:'visible',timeout:5000});}catch{break;}
  }
}
export async function collectNet4market({page,portal,credentials,previous=[]}) {
  if(!credentials.username || !credentials.password)throw new PortalError('credentials','Credenziali del portale mancanti');
  await page.goto(portal.loginUrl,{waitUntil:'domcontentloaded',timeout:25000});
  const {checkInteractive}=await import('./adapters.mjs');await checkInteractive(page);
  const password=page.locator('input[type="password"]').first();
  await password.waitFor({state:'visible',timeout:20000});
  await page.waitForFunction(()=>/Visualizzate\s+\d+\s*-\s*\d+\s+di\s+\d+/i.test(document.body.innerText),null,{timeout:8000}).catch(()=>null);
  const publicRows=(await page.evaluate(extractNet4marketListing)).map(row=>({...row,sourceUrl:portal.searchUrl,detailsPending:true}));
  await readPublicDetails(page,portal,publicRows);
  if(Date.now()>=(portal.deadline || Infinity)-40000)return net4Result(publicRows,portal,previous);
  const procurement=page.getByText('E-procurement',{exact:true}).filter({visible:true}).first();
  const email=page.locator('input[placeholder*="mail" i],input[type="email"]').first();
  if(!await email.isVisible().catch(()=>false))throw new PortalError('layout','Campo email del portale non riconosciuto');
  await email.fill(credentials.username);await password.fill(credentials.password);
  await page.getByText('Login',{exact:true}).first().click();
  await page.waitForFunction(()=>![...document.querySelectorAll('input[type="password"]')].some(el=>el.getClientRects().length)
    || /credenziali[^\n]{0,40}(?:errat|non valid)|password[^\n]{0,40}(?:errat|non corrett)|autenticazione fallita|accesso negato|utente[^\n]{0,40}non (?:abilitato|valido|trovato)|email[^\n]{0,40}non valid/i.test(document.body.innerText),null,{timeout:20000}).catch(()=>null);
  await checkInteractive(page);
  if(await password.isVisible().catch(()=>false)) {
    const invalid=/credenziali[^\n]{0,40}(?:errat|non valid)|password[^\n]{0,40}(?:errat|non corrett)|autenticazione fallita|accesso negato|utente[^\n]{0,40}non (?:abilitato|valido|trovato)|email[^\n]{0,40}non valid/i.test(await page.locator('body').innerText());
    throw new PortalError(invalid ? 'credentials' : 'layout','Accesso Net4market non confermato');
  }
  await procurement.waitFor({state:'visible',timeout:12000}).catch(()=>null);
  if(await procurement.isVisible().catch(()=>false)) {await procurement.hover({timeout:3000}).catch(()=>null);await procurement.click({timeout:3000}).catch(()=>procurement.evaluate(el=>el.click()));}
  const bandi=page.getByText(/^(?:Proc\. d.acquisto|BANDI DI GARA|Bandi e avvisi|GARE)$/i).filter({visible:true}).first();
  if(await bandi.isVisible().catch(()=>false))await bandi.click();
  await page.waitForFunction(()=>/Elenco bandi e avvisi/.test(document.body.innerText) || document.querySelector('.x-grid3-row'),null,{timeout:8000}).catch(()=>null);
  const rows=[...publicRows,...await page.evaluate(extractNet4marketListing)];
  if(!rows.length)throw new PortalError('layout','Elenco Net4market non riconosciuto');
  return net4Result(rows,portal,previous);
}
function net4Result(rows,portal,previous) {
  const tenders=rows.map(raw=>({...raw,portalKey:portal.key,portale:portal.name,openingAt:italianDate(raw.openingRaw),publishedAt:italianDate(raw.publishedRaw),base_asta:amount(raw.importoRaw),
    scadenza:italianDate(raw.deadlineRaw),sourceUrl:raw.sourceUrl || portal.searchUrl,detailsPending:raw.detailsPending!==false,
    documents:raw.documents || previous.find(t=>t.num_rdo===raw.num_rdo)?.documents || []}));
  // Opening dates are not publication dates. Keep the source link and flag the
  // first-page/private-area coverage until detail navigation is verified.
  return {tenders:[...new Map(tenders.map(t=>[t.cig || t.num_rdo,t])).values()],pages:1,partial:true,message:'Prima pagina Net4market raccolta. Paginazione, schede, allegati e inviti riservati da completare e verificare.'};
}
