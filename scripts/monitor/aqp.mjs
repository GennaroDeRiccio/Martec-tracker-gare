import {checkInteractive,PortalError} from './adapters.mjs';
// Read only tables shown inside the verified RdI/RdO/public-notice views.
export function extractAqpListings() {
  const compact=value=>String(value || '').replace(/\s+/g,' ').trim(),result=[];
  for(const table of Array.from(document.querySelectorAll('table,[role="grid"]'))) {
    const rows=Array.from(table.querySelectorAll('tr,[role="row"]'));if(rows.length<2)continue;
    const cellsOf=row=>{const cells=Array.from(row.children).filter(el=>el.tagName==='TH' || el.tagName==='TD');return cells.length ? cells : Array.from(row.querySelectorAll('[role="columnheader"],[role="gridcell"]'));};
    const header=cellsOf(rows[0]).map(cell=>compact(cell.textContent).toLowerCase());
    const index=pattern=>header.findIndex(name=>pattern.test(name));
    const titleIndex=index(/^oggetto|^titolo|^descrizione/),refIndex=index(/^codice$|^codice (?:rdo|rdi|gara|avviso)|^riferimento|^numero$/);
    if(titleIndex<0 || refIndex<0)continue;
    for(const row of rows.slice(1)) {
      const cells=cellsOf(row),titolo=compact(cells[titleIndex]?.textContent),num_rdo=compact(cells[refIndex]?.textContent);if(!titolo || !num_rdo)continue;
      const read=pattern=>{const i=index(pattern);return i<0 ? '' : compact(cells[i]?.textContent);};
      const link=cells[titleIndex]?.querySelector('a[href]') || cells[refIndex]?.querySelector('a[href]');
      result.push({titolo,descrizione:titolo,num_rdo,cig:read(/^cig$/).match(/\b[A-Z0-9]{10}\b/i)?.[0] || '',
        sourceUrl:link?.href || '',ente:'Acquedotto Pugliese',publishedRaw:read(/pubblicazione/),deadlineRaw:read(/scadenza|chiusura|termine/),interestDeadlineRaw:read(/tempo limite per esprimere interesse/),importoRaw:read(/importo|valore|base.*asta/),sourceStatus:read(/^stato$/)});
    }
  }
  return result;
}

export function extractAqpDetail() {
  const text=document.body.innerText || '',lines=text.split('\n').map(s=>s.trim()).filter(Boolean);
  const after=label=>{const i=lines.findIndex(s=>label.test(s));return i<0 ? '' : lines[i+1] || '';};
  let cig='';
  for(const row of Array.from(document.querySelectorAll('tr'))) {
    const cells=Array.from(row.querySelectorAll('th,td'));
    if(cells.length>=2 && /^codice cig$/i.test(cells[0].textContent.trim()))cig=cells.at(-1).textContent.match(/\b[A-Z0-9]{10}\b/i)?.[0] || '';
  }
  const documents=Array.from(document.querySelectorAll('a[href]')).filter(a=>/\.(?:pdf|zip|docx?|xlsx?|p7m)(?:[?#]|$)/i.test(a.href))
    .map(a=>({name:(a.textContent || a.title || 'Documento').trim(),url:a.href}));
  return {cig,titolo:after(/^oggetto$/i),descrizione:after(/^descrizione$/i),importoRaw:after(/^valore$/i),
    deadlineRaw:after(/^chiusura\s*-\s*data$/i),messageDeadlineRaw:after(/^invio\/risposta messaggi entro\s*-\s*data$/i),documents};
}

export async function readAqpDetails({page,portal,rows}) {
  const unique=[...new Map(rows.map(row=>[row.num_rdo,row])).values()];
  let read=0;
  for(const row of unique) {
    if(Date.now()>=(portal.deadline || Infinity)-25000)break;
    let detail,returnToListFailed=false;
    try {
      const id=new URL(row.sourceUrl).searchParams.get('rfqId');if(!/^rfq_\d+$/.test(id || ''))continue;
      const link=page.locator('a[href*='+JSON.stringify(id)+']').first();if(!await link.isVisible().catch(()=>false))continue;
      const context=page.context(),popup=context.waitForEvent('page',{timeout:1500}).catch(()=>null);
      await link.click({timeout:5000});detail=await popup || page;
      await detail.waitForLoadState('domcontentloaded',{timeout:8000}).catch(()=>null);await checkInteractive(detail);
      const fields=await detail.evaluate(extractAqpDetail);
      if(fields.titolo || fields.cig) {
        for(const key of ['cig','titolo','descrizione','importoRaw','deadlineRaw','messageDeadlineRaw'])if(fields[key])row[key]=fields[key];
        row.documents=fields.documents.filter(doc=>{
        try {const url=new URL(doc.url);return url.protocol==='https:' && portal.allowedHosts.includes(url.hostname)
          && ![...url.searchParams.keys()].some(k=>/token|session|csrf|ticket|password|username|^_ncp$/i.test(k));}catch{return false;}
        });
        row.detailRead=true;read++;
      }
    }catch(error){if(error.code==='interactive')throw error;}
    finally {
      if(detail) {
        if(detail!==page)await detail.close().catch(()=>null);
        else {try {await page.goBack({waitUntil:'domcontentloaded',timeout:8000});}catch {returnToListFailed=true;}}
      }
    }
    if(returnToListFailed)break;
  }
  return read;
}

function receivesPointer(el) {
  const r=el.getBoundingClientRect();if(!r.width || !r.height)return false;
  const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  return !!hit && (el===hit || el.contains(hit));
}
async function menuLink(page,title) {
  for(const candidate of await page.getByTitle(title,{exact:true}).all()) {
    await candidate.scrollIntoViewIfNeeded({timeout:1000}).catch(()=>null);
    if(await candidate.evaluate(receivesPointer).catch(()=>false))return candidate;
  }
  return null;
}
export async function navigateAqpMenu({page,category,label}) {
  // The navigation rail is fixed in the scanner's 1280x720 desktop viewport.
  await page.mouse.move(30,150);
  await page.waitForFunction(title=>Array.from(document.querySelectorAll('a[title]')).some(el=>{
    if(el.title!==title)return false;const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return !!hit && (el===hit || el.contains(hit));
  }),category,{timeout:1000}).catch(()=>null);
  let parent=await menuLink(page,category);
  if(!parent){await page.mouse.click(30,150);parent=await menuLink(page,category);}
  if(!parent)throw new PortalError('layout','Menu AQP non raggiunto');
  let target=await menuLink(page,label);
  if(!target){await parent.click({timeout:2500});target=await menuLink(page,label);}
  if(!target)throw new PortalError('layout','Sottomenu AQP non raggiunto');
  await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:8000}).catch(()=>null),target.click({timeout:3000})]);
  await page.waitForLoadState('networkidle',{timeout:3000}).catch(()=>null);await checkInteractive(page);
  return new RegExp(category==='RdI' ? 'rfi' : 'opportunity','i').test(new URL(page.url()).pathname);
}
