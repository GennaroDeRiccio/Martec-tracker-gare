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
