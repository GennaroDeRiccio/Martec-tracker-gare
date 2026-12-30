export function extractSintelListings() {
  const compact=value=>String(value || '').replace(/\s+/g,' ').trim(),result=[];
  for(const table of Array.from(document.querySelectorAll('table'))) {
    const rows=Array.from(table.rows || []);if(rows.length<2)continue;
    const header=Array.from(rows[0].cells || []).map(cell=>compact(cell.textContent).toLowerCase());
    const index=pattern=>header.findIndex(name=>pattern.test(name));
    const titleIndex=index(/^nome(?: della)?(?: procedura)?$|^oggetto(?: della)? procedura$/),refIndex=index(/^id(?: della)?(?: procedura)?$|^identificativo procedura$/);
    if(titleIndex<0 || refIndex<0 || index(/^stato(?: della procedura)?$/)<0)continue;
    for(const row of rows.slice(1)) {
      const cells=Array.from(row.cells || []),read=pattern=>{const i=index(pattern);return i<0 ? '' : compact(cells[i]?.textContent);};
      const titolo=compact(cells[titleIndex]?.textContent),num_rdo=compact(cells[refIndex]?.textContent);if(!titolo || !num_rdo)continue;
      const link=cells[titleIndex]?.querySelector('a[href]') || cells[refIndex]?.querySelector('a[href]');
      result.push({titolo,descrizione:titolo,num_rdo,cig:read(/^(?:codice )?cig$/).match(/\b[A-Z0-9]{10}\b/i)?.[0] || '',sourceUrl:link?.href || '',
        ente:read(/^ente$|stazione appaltante/),publishedRaw:read(/pubblicazione/),openingRaw:read(/data inizio/),
        deadlineRaw:read(/data fine|scadenza|termine.*offert/),importoRaw:read(/importo|valore/),sourceStatus:read(/^stato/)});
    }
  }
  return result;
}

export function sintelDateFields() {
  const fields={};
  Array.from(document.querySelectorAll('input[type="text"]')).forEach((el,index)=>{
    if(el.name==='startDateFrom'){fields.from=index;return;}
    if(el.name==='startDateTo'){fields.to=index;return;}
    const label=(el.closest('tr')?.textContent || '').replace(/\s+/g,' ').trim();
    if(/^Data Inizio\s*-\s*Dal giorno\/ora/i.test(label))fields.from=index;
    if(/^Data Inizio\s*-\s*Al giorno\/ora/i.test(label))fields.to=index;
  });
  return fields;
}
