(function(root, factory) {
  if(typeof module === 'object' && module.exports) module.exports = factory();
  else root.MartecMonitor = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  const keywords = ['laboratorio','strumentazione','elettronic','informatic','sensor','laser','ottic','robot','scheda','computer','software','hardware'];
  const text = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const slug = value => text(value).replace(/[^a-z0-9]+/g, '');
  function portalKey(item) {
    const key = slug(item.portalKey || item.key || item.nome || item.portale || item.name);
    if(['fareappalti','fareappalto'].includes(key)) return 'fareappalti';
    if(['mepa','acquistinretepa'].includes(key)) return 'mepa';
    return key;
  }
  function safeUrl(value) {
    try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; }
    catch { return ''; }
  }
  function portalUrl(value) {
    const safe=safeUrl(value);
    if(!safe) return '';
    const url=new URL(safe);
    url.search=''; url.hash='';
    if(/\/PortaleAppalti\/[^/]+\/recover\.wp$/i.test(url.pathname)) url.pathname=url.pathname.replace(/recover\.wp$/,'ppgare_auth.wp');
    return url.href;
  }
  function day(value) {
    if(arguments.length && !value) return '';
    const date = arguments.length ? new Date(value) : new Date();
    if(!Number.isFinite(date.getTime())) return '';
    return new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Rome', year:'numeric', month:'2-digit', day:'2-digit'}).format(date);
  }
  function publicationDay(value) { return /^\d{4}-\d{2}-\d{2}/.test(value || '') ? value.slice(0,10) : ''; }
  function daysLeft(value, now = new Date()) {
    const due = publicationDay(value);
    return due ? Math.round((Date.parse(due+'T12:00:00Z') - Date.parse(day(now)+'T12:00:00Z')) / 86400000) : null;
  }
  function localMinute(value) {
    const date=new Date(value);
    if(!Number.isFinite(date.getTime())) return '';
    const parts=Object.fromEntries(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  }
  function overdue(lastCompleted, now=new Date(), hours=[9,13,17], graceMinutes=90) {
    const cutoff=localMinute(new Date(new Date(now).getTime()-graceMinutes*60000));
    const completed=localMinute(lastCompleted);
    if(!cutoff || !hours.length) return false;
    const sorted=[...hours].sort((a,b)=>a-b);
    const hour=sorted.filter(h=>h <= Number(cutoff.slice(11,13))).pop();
    const expectedDay=hour === undefined ? new Date(Date.parse(cutoff.slice(0,10)+'T12:00:00Z')-86400000).toISOString().slice(0,10) : cutoff.slice(0,10);
    const expected=expectedDay+'T'+String(hour ?? sorted.at(-1)).padStart(2,'0')+':00';
    return !completed || completed < expected;
  }
  function identity(item) {
    const cig = String(item.cig || '').replace(/\s/g,'').toUpperCase();
    if(/^[A-Z0-9]{10}$/.test(cig) && !/^0+$/.test(cig)) return 'cig:'+cig;
    const url = safeUrl(item.sourceUrl || item.url);
    // A portal procedure identifier remains stable across title and deadline corrections.
    if(item.num_rdo) return portalKey(item)+':rdo:'+text(item.num_rdo);
    return url || portalKey(item)+':'+text(item.titolo || item.descrizione)+':'+text(item.ente);
  }
  function relevant(item) {
    const hay = text([item.titolo, item.descrizione, item.categorie?.join(' ')].join(' '));
    return keywords.some(k => hay.includes(k));
  }
  function manual(portal) {
    return portalKey(portal) === 'mepa' || portal.monitorMode === 'manual' || portal.accessMode === 'interactive' || portal.status === 'excluded';
  }
  function following(item) { return typeof item.following === 'boolean' ? item.following : item.status === 'IMPORTATA'; }
  function sources(item) {
    return item.sources?.length ? item.sources : [{portalKey:portalKey(item), name:item.portale || item.portalName || '', url:safeUrl(item.sourceUrl || item.url)}];
  }
  function unique(rows, key) { return [...new Map(rows.map(row => [key(row), row])).values()]; }
  function signature(item) {
    return JSON.stringify([item.titolo, item.descrizione, item.scadenza, item.interestDeadline, item.messageDeadline, item.base_asta, item.ente, item.cig,
      (item.documents || []).map(d => [d.url, d.name]).sort()]);
  }
  function sameProcedureSource(previous,item) {
    const before=identity(previous),after=identity(item);
    if(before.startsWith('cig:') && after.startsWith('cig:') && before!==after)return false;
    if(portalKey(previous)===portalKey(item) && previous.num_rdo && item.num_rdo && text(previous.num_rdo)!==text(item.num_rdo))return false;
    const url=safeUrl(item.sourceUrl || item.url);
    return !!url && sources(previous).some(source=>source.portalKey===portalKey(item) && source.url===url);
  }
  function mergeTenders(existing, incoming, at = new Date().toISOString()) {
    const result = existing.map(row => ({...row}));
    for(const raw of incoming) {
      const item = {...raw, portalKey:portalKey(raw), sourceUrl:safeUrl(raw.sourceUrl || raw.url)};
      if(!item.sourceUrl || !item.titolo) continue;
      const index = result.findIndex(previous => identity(previous) === identity(item) ||
        sameProcedureSource(previous,item));
      if(index < 0) {
        result.push({...item, id:item.id || 'mon-'+slug(identity(item)), sources:sources(item),
          firstFoundAt:item.firstFoundAt || item.foundAt || at, foundAt:item.firstFoundAt || item.foundAt || at,
          lastSeenAt:item.lastSeenAt || at, updatedAt:item.updatedAt || at, relevant:relevant(item), revisions:item.revisions || []});
        continue;
      }
      const previous = result[index];
      const sameSource = portalKey(previous) === portalKey(item);
      // Other portals add provenance, not competing descriptions of the same procedure.
      const next = sameSource ? {...previous, ...item} : {...previous};
      next.documents = unique([...(previous.documents || []), ...(item.documents || [])], d => d.url);
      // Retain archived copies and errors when rediscovering original document links.
      next.documents = next.documents.map(d => ({...(previous.documents || []).find(old => old.url === d.url), ...d}));
      const changed = signature(previous) !== signature(next);
      result[index] = {...next, id:previous.id,
        firstFoundAt:previous.firstFoundAt || previous.foundAt || at, foundAt:previous.firstFoundAt || previous.foundAt || at,
        lastSeenAt:at, updatedAt:changed ? at : previous.updatedAt,
        revisions:changed ? [...(previous.revisions || []), {at, deadline:previous.scadenza || '', message:'Informazioni o documenti aggiornati'}].slice(-10) : previous.revisions || [],
        sources:unique([...sources(previous), ...sources(item)], s => s.portalKey+'|'+s.url), relevant:relevant(next)};
    }
    return result.sort((a,b) => String(b.firstFoundAt || b.foundAt || '').localeCompare(String(a.firstFoundAt || a.foundAt || '')));
  }
  function overlay(tenders, preferences) {
    const result = mergeTenders([], tenders);
    for(const saved of preferences || []) {
      const item = result.find(row => row.id === saved.id || identity(row) === identity(saved) || sameProcedureSource(row,saved));
      if(item) {
        for(const key of ['status','following','importedGaraId','userNote']) if(key in saved) item[key] = saved[key];
      } else result.push({...saved, portalKey:portalKey(saved), relevant:relevant(saved)});
    }
    return result;
  }
  function registry(saved, configured = [], runs = []) {
    const rows = new Map();
    for(const p of [...configured, ...saved]) {
      const key = portalKey(p);
      if(!key) continue;
      const before = rows.get(key) || {};
      rows.set(key, {...before, key, name:p.nome || p.name || before.name || key,
        url:portalUrl(p.url) || before.url || '', accessMode:p.accessMode || before.accessMode,
        monitorMode:p.monitorMode || before.monitorMode,
        adapter:p.adapter || before.adapter});
    }
    return [...rows.values()].map(p => {
      const run = runs.find(r => r.portalKey === p.key);
      return {...p, run, excluded:manual({...p, status:run?.status}), status:manual(p) ? 'excluded' : run?.status || 'pending'};
    }).sort((a,b) => a.name.localeCompare(b.name, 'it'));
  }
  return {text, slug, portalKey, safeUrl, portalUrl, day, publicationDay, daysLeft, overdue, identity, relevant, manual, following, sources, mergeTenders, overlay, registry};
});
