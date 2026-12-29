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
export async function collectNet4market({page,portal,credentials,previous=[]}) {
  if(!credentials.username || !credentials.password)throw new PortalError('credentials','Credenziali del portale mancanti');
  await page.goto(portal.loginUrl,{waitUntil:'domcontentloaded',timeout:25000});
  const {checkInteractive}=await import('./adapters.mjs');await checkInteractive(page);
  const password=page.locator('input[type="password"]').first();
  await password.waitFor({state:'visible',timeout:20000});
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
  const bandi=page.getByText(/^(?:BANDI DI GARA|Bandi e avvisi|GARE)$/i).first();
  if(await bandi.isVisible().catch(()=>false))await bandi.click();
  await page.waitForFunction(()=>/Elenco bandi e avvisi/.test(document.body.innerText) || document.querySelector('.x-grid3-row'),null,{timeout:15000});
  const rows=await page.evaluate(extractNet4marketListing);
  if(!rows.length)throw new PortalError('layout','Elenco Net4market non riconosciuto');
  const tenders=rows.map(raw=>({...raw,portalKey:portal.key,portale:portal.name,openingAt:italianDate(raw.openingRaw),publishedAt:italianDate(raw.publishedRaw),base_asta:amount(raw.importoRaw),
    scadenza:italianDate(raw.deadlineRaw),sourceUrl:portal.searchUrl,detailsPending:true,
    documents:previous.find(t=>t.num_rdo===raw.num_rdo)?.documents || []}));
  // Opening dates are not publication dates. Keep the source link and flag the
  // first-page/private-area coverage until detail navigation is verified.
  return {tenders,pages:1,partial:true,message:'Prima pagina Net4market raccolta. Paginazione, schede, allegati e inviti riservati da completare e verificare.'};
}
