import {PortalError,checkInteractive} from './adapters.mjs';
import {hasAuthenticatedMenu,readSupplierArea} from './supplier-readonly.mjs';
export async function collectSintel({page,portal,credentials}) {
  if(!credentials.username || !credentials.password)throw new PortalError('credentials','Credenziali SINTEL mancanti');
  await page.goto(portal.loginUrl,{waitUntil:'domcontentloaded',timeout:30000});
  const cookie=page.getByRole('button',{name:/dismiss cookie message|chiudi.*cookie/i}).first();
  if(await cookie.isVisible().catch(()=>false))await cookie.click({timeout:3000});
  const traditional=page.getByText(/Nome\s+utente\s+e\s+password|User\s*name\s+and\s+password/i).filter({visible:true}).first();
  if(!await traditional.isVisible().catch(()=>false)) {
    const other=page.getByText(/Oppure utilizza altri metodi di accesso/i).filter({visible:true}).first();
    if(await other.isVisible().catch(()=>false))await other.click({timeout:5000});
  }
  await traditional.waitFor({state:'visible',timeout:20000});await traditional.click();
  const user=page.getByPlaceholder('Digita il tuo nome utente');
  await user.waitFor({state:'visible',timeout:15000});
  if(new URL(page.url()).hostname!=='idpcrlmain.crs.lombardia.it')throw new PortalError('configuration','Provider SINTEL da verificare');
  await user.fill(credentials.username);await page.locator('input[type="password"]').first().fill(credentials.password);
  await page.getByRole('button',{name:'Prosegui',exact:true}).click();
  await page.waitForLoadState('networkidle',{timeout:10000}).catch(()=>null);await checkInteractive(page);
  await page.waitForFunction(hasAuthenticatedMenu,null,{timeout:10000}).catch(()=>null);await checkInteractive(page);
  if(!await page.evaluate(hasAuthenticatedMenu)) {
    const invalid=/credenziali[^\n]{0,40}(?:errat|non valid)|password[^\n]{0,40}(?:errat|non corrett)|utente[^\n]{0,40}non (?:valido|trovato)|accesso negato/i.test(await page.locator('body').innerText());
    throw new PortalError(invalid ? 'credentials' : 'layout','Accesso SINTEL non confermato');
  }
  const expired=/modulo di iscrizione è scaduto/i.test(await page.locator('body').innerText());
  const result=await readSupplierArea({page,portal});
  if(result.discovery.searchWindow)result.message='Ricerca limitata alle procedure con data di inizio odierna; pubblicazione e inviti da verificare. '+result.message;
  if(expired) {
    result.discovery.accountNotice='registration_expired';
    result.message='SINTEL segnala il modulo di iscrizione scaduto: aggiornamento manuale richiesto. '+result.message;
  }
  return result;
}
