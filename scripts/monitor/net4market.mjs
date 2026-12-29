import {PortalError,italianDate} from './adapters.mjs';

export function extractNet4marketListing() {
  const compact=value=>String(value || '').replace(/\s+/g,' ').trim();
  return Array.from(document.querySelectorAll('tr')).map(row=>{
    const cells=Array.from(row.children).filter(el=>el.tagName==='TD');
    if(cells.length!==7)return null;
    const values=cells.map(cell=>compact(cell.textContent));
    if(!/^\d{2}\/\d{2}\/\d{4}$/.test(values[4]) || !values[1] || !values[2])return null;
    const title=Array.from(cells[2].querySelectorAll('[title]')).map(el=>el.title).find(Boolean) || values[2];
    return {ente:values[0],protocolReference:values[1],num_rdo:values[1],titolo:title,descrizione:title,sourceStatus:values[3],openingRaw:values[4],deadlineRaw:values[5]};
  }).filter(Boolean);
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
  const bandi=page.getByText(/^BANDI DI GARA$/i).first();
  if(await bandi.isVisible().catch(()=>false))await bandi.click();
  await page.waitForFunction(()=>/Elenco bandi e avvisi/.test(document.body.innerText),null,{timeout:15000});
  const rows=await page.evaluate(extractNet4marketListing);
  if(!rows.length)throw new PortalError('layout','Elenco Net4market non riconosciuto');
  const tenders=rows.map(raw=>({...raw,portalKey:portal.key,portale:portal.name,openingAt:italianDate(raw.openingRaw),
    scadenza:italianDate(raw.deadlineRaw),sourceUrl:portal.searchUrl,detailsPending:true,
    documents:previous.find(t=>t.num_rdo===raw.num_rdo)?.documents || []}));
  // Opening dates are not publication dates. Keep the source link and flag the
  // first-page/private-area coverage until detail navigation is verified.
  return {tenders,pages:1,partial:true,message:'Prima pagina Net4market raccolta. Paginazione, schede, allegati e inviti riservati da completare e verificare.'};
}
