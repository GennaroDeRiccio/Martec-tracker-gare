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
  const parser=portal.key==='acquedottopugliese' ? (await import('./aqp.mjs')).extractAqpListings : extractEmpuliaTables;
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
          if(process.env.MONITOR_DEBUG==='1' && rows.length && Date.now()<(portal.deadline || Infinity)-25000) {
            const first=rows[0],id=new URL(first.sourceUrl).searchParams.get('rfqId');
            if(id && /^rfq_\d+$/.test(id)) {
              const link=page.locator('a[href*='+JSON.stringify(id)+']').first();
              if(await link.isVisible().catch(()=>false)) {
                const context=page.context(),popup=context.waitForEvent('page',{timeout:1500}).catch(()=>null);
                await link.click({timeout:5000});const detail=await popup || page;
                await detail.waitForLoadState('domcontentloaded',{timeout:10000}).catch(()=>null);await checkInteractive(detail);
                const {redactPortalScreen}=await import('../monitor-gare-scanner.mjs');
                const text=await detail.locator('body').innerText();
                discovery.detailPreview={reference:first.num_rdo,screenText:redactPortalScreen(text,portal.credentials),screenEnd:redactPortalScreen(text.slice(-1800),portal.credentials),
                  headers:await detail.locator('th,[role="columnheader"]').allTextContents()};
                if(detail!==page)await detail.close();else await page.goBack({waitUntil:'domcontentloaded',timeout:12000});
              }
            }
          }
        }
      }
    }catch(error){if(error.code==='interactive')throw error;}
  }
  for(const source of navigationLists.slice(0,4)) {
    if(Date.now()>=(portal.deadline || Infinity)-5000)break;
    try{
      const name=new RegExp(source.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i');
      const anchor=page.locator('a[href]').filter({hasText:name}).first();
      if(!await anchor.count())await page.goto(source.url,{referer:page.url(),waitUntil:'domcontentloaded',timeout:15000});
      else if(await anchor.isVisible())await anchor.click({timeout:2500}).catch(()=>anchor.evaluate(el=>el.click()));
      else await anchor.evaluate(el=>el.click());
      await page.waitForLoadState('networkidle',{timeout:5000}).catch(()=>null);await checkInteractive(page);await recordView(source.label);
      if(portal.key==='sintel' && /^procedure$/i.test(source.label)) {
        const search=page.getByRole('button',{name:/^Cerca$|^Ricerca$|^Avvia ricerca$/i}).or(page.getByRole('link',{name:/^Cerca$|^Ricerca$/i})).filter({visible:true}).first();
        if(await search.isVisible().catch(()=>false)) {
          await search.click({timeout:5000});await page.waitForLoadState('networkidle',{timeout:5000}).catch(()=>null);await checkInteractive(page);await recordView('Ricerca procedure');
        }
      }
    }
    catch(error){if(error.code==='interactive')throw error;}
  }
  const tenders=rows.map(raw=>({...raw,portalKey:portal.key,portale:portal.name,sourceUrl:cleanLink(raw.sourceUrl,portal) || portal.url,
    publishedAt:italianDate(raw.publishedRaw),scadenza:italianDate(raw.deadlineRaw),interestDeadline:italianDate(raw.interestDeadlineRaw),base_asta:amount(raw.importoRaw),detailsPending:true}));
  return {tenders:[...new Map(tenders.map(t=>[t.cig || t.num_rdo || t.titolo,t])).values()],pages,partial:true,discovery:{...discovery,authenticated:true},
    message:discovery.lists.length ? 'Area riservata raggiunta. Elenchi gare, inviti e allegati da verificare completamente.' : 'Area riservata raggiunta; sezione gare non ancora individuata e verificata.'};
}
