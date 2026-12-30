'use strict';
const monitorCloud = {payload:{tenders:[],runs:[],portals:[]},status:'idle',error:'',workspace:'',user:'',generation:0,timer:null,pending:false,version:''};
const monitorNav = {portal:'',item:'',filter:'new',date:MartecMonitor.day(),query:''};
const monStatusLabels = {success:'Aggiornato',partial:'Copertura parziale',error:'Controllo fallito',pending:'Da configurare',excluded:'Gestione manuale',stale:'Da aggiornare'};
function monButton(action,label,id='',style='btn btn-o btn-sm') {
  return '<button type="button" class="'+style+'" data-mon-action="'+action+'" data-mon-id="'+escHtml(id)+'">'+label+'</button>';
}
function monLink(url,label) {
  const safe = MartecMonitor.safeUrl(url);
  return safe ? '<a href="'+escHtml(safe)+'" target="_blank" rel="noopener noreferrer">'+escHtml(label)+'</a>' : '';
}
function monTime(value) {
  if(!value) return 'Mai verificato';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short'}).format(date) : 'Data non disponibile';
}
function monitorEuro(value) { return new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(Number(value) || 0); }
function monitorPortals() {
  return MartecMonitor.registry(state.portali || [],monitorCloud.payload.portals || [],monitorCloud.payload.runs || []);
}
function getMonitorRows() {
  const excluded = new Set(monitorPortals().filter(p => p.excluded).map(p => p.key));
  return MartecMonitor.overlay(monitorCloud.payload.tenders || [],state.monitorGare || []).filter(item =>
    !MartecMonitor.manual(item) && MartecMonitor.sources(item).some(s => !excluded.has(s.portalKey) && s.portalKey !== 'mepa'));
}
function findMonitorItem(id) { return getMonitorRows().find(item => String(item.id) === String(id)); }
function monitorPreference(item) {
  let saved = (state.monitorGare || []).find(row => row.id === item.id || MartecMonitor.identity(row) === MartecMonitor.identity(item));
  if(!saved) { saved={...item}; state.monitorGare.push(saved); }
  return saved;
}
function normalizeMonitorStatus(item) { return String(item?.status || 'NUOVA').toUpperCase(); }
function monitorScore(item) { return MartecMonitor.relevant(item) ? 80 : 40; }
function setMonitorFilter(filter) { monitorNav.filter=filter; drawMonitor(); }
function resetMonitorCloud() {
  if(monitorCloud.timer) clearInterval(monitorCloud.timer);
  Object.assign(monitorCloud,{payload:{tenders:[],runs:[],portals:[]},status:'idle',workspace:'',user:'',pending:false,timer:null,version:'',generation:monitorCloud.generation+1});
  Object.assign(monitorNav,{portal:'',item:'',query:''});
}
async function loadMonitorCloud(force=false) {
  if(!authState.session || !remoteSync.client) return;
  const workspace = getCurrentWorkspaceId(), user = authState.session.user.id;
  if(monitorCloud.workspace && (monitorCloud.workspace !== workspace || monitorCloud.user !== user)) resetMonitorCloud();
  if(monitorCloud.pending) return;
  const generation = monitorCloud.generation;
  monitorCloud.workspace=workspace; monitorCloud.user=user; monitorCloud.pending=true;
  if(monitorCloud.status === 'idle') monitorCloud.status='loading';
  if(force) drawMonitor();
  try {
    if(!force && monitorCloud.status === 'ready' && monitorCloud.version) {
      const metadata=await remoteSync.client.from('monitor_data').select('updated_at').eq('workspace_id',workspace).abortSignal(AbortSignal.timeout(20000)).maybeSingle();
      if(generation !== monitorCloud.generation || authState.session?.user.id !== user || getCurrentWorkspaceId() !== workspace) return;
      if(metadata.error) throw new Error('monitor metadata unavailable');
      if(metadata.data?.updated_at === monitorCloud.version) return;
    }
    const result = await remoteSync.client.from('monitor_data').select('payload,updated_at').eq('workspace_id',workspace).abortSignal(AbortSignal.timeout(20000)).maybeSingle();
    if(generation !== monitorCloud.generation || authState.session?.user.id !== user || getCurrentWorkspaceId() !== workspace) return;
    if(result.error) {
      monitorCloud.status=['PGRST205','42P01'].includes(result.error.code) ? 'unconfigured' : 'error';
      monitorCloud.error=monitorCloud.status === 'unconfigured' ? 'Il nuovo monitor deve ancora essere attivato sul workspace.' : 'Impossibile aggiornare i risultati. I dati già caricati restano consultabili.';
    } else {
      monitorCloud.payload=result.data?.payload || {tenders:[],runs:[],portals:[]};
      monitorCloud.version=result.data?.updated_at || '';
      monitorCloud.status=result.data ? 'ready' : 'unconfigured';
      monitorCloud.error=result.data ? '' : 'Nessun controllo automatico ancora registrato. Il monitor deve essere attivato.';
    }
  } catch {
    if(generation !== monitorCloud.generation) return;
    monitorCloud.status='error'; monitorCloud.error='Connessione al monitor non disponibile. Riprova ad aggiornare i risultati.';
  } finally {
    if(generation === monitorCloud.generation) {
      monitorCloud.pending=false;
      if(curView === 'monitor') drawMonitor();
      updateBadges();
      if(!monitorCloud.timer) monitorCloud.timer=setInterval(() => { if(!document.hidden) void loadMonitorCloud(); },60000);
    }
  }
}
function monRunStatus(portal) {
  if(portal.status === 'success' && MartecMonitor.overdue(portal.run?.finishedAt || portal.run?.lastSuccessAt)) return 'stale';
  return portal.status;
}
function monBadge(status,label) { return '<span class="mon-badge '+status+'">'+escHtml(label || monStatusLabels[status] || status)+'</span>'; }
function monEmpty(title,description) { return '<div class="mon-empty"><h3>'+escHtml(title)+'</h3><p>'+escHtml(description)+'</p></div>'; }
function monRefresh() { return monButton('refresh',icon('refresh')+' '+(monitorCloud.pending ? 'Aggiornamento…' : 'Aggiorna risultati')); }
function monCloudAlert() {
  if(monitorCloud.status === 'loading') return '<div class="mon-alert" role="status">Caricamento dei risultati dei portali…</div>';
  if(monitorCloud.error) return '<div class="mon-alert '+(monitorCloud.status === 'error' ? 'error' : '')+'" role="status">'+escHtml(monitorCloud.error)+'</div>';
  return '';
}
function collectMonitorNotifications() {
  const today = MartecMonitor.day(), list=[];
  for(const p of monitorPortals()) {
    const status = monRunStatus(p);
    if(status === 'excluded' && p.run?.excludedAt) list.push({id:'monitor-excluded:'+p.key+':'+p.run.excludedAt,source:'monitor-run',manual:true,portal_key:p.key,
      kind:'Portale da seguire manualmente',icon:'person',title:p.name,text:'Richiesta conferma interattiva: escluso dal monitor automatico.',
      date:MartecMonitor.day(p.run.excludedAt),sortKey:'0:'+p.name,group:'Monitor Gare'});
    if(['error','partial','stale'].includes(status)) list.push({id:'monitor-run:'+p.key+':'+(p.run?.finishedAt || status),source:'monitor-run',portal_key:p.key,
      kind:monStatusLabels[status],icon:'warning',title:p.name,text:p.run?.message || 'Un controllo programmato non risulta completato: verificare il collegamento.',
      date:MartecMonitor.day(p.run?.finishedAt || new Date()),sortKey:'0:'+p.name,group:'Monitor Gare'});
  }
  for(const item of getMonitorRows()) {
    const add=(type,kind,detail,date) => list.push({id:'monitor:'+item.id+':'+type+':'+date,source:'monitor',monitor_id:item.id,
      kind,icon:type.includes('deadline') ? 'schedule' : 'radar',title:item.titolo || item.descrizione,text:detail,date:date.slice(0,10),sortKey:'1:'+date,group:'Monitor Gare'});
    const first = MartecMonitor.day(item.firstFoundAt || item.foundAt);
    if(first === today && MartecMonitor.relevant(item)) add('new','Nuova opportunità',item.portale || 'Portale',first);
    if(item.revisions?.length && MartecMonitor.day(item.updatedAt) === today) add('update','Gara aggiornata','Nuove informazioni o documenti disponibili.',item.updatedAt);
    const left = MartecMonitor.daysLeft(item.scadenza);
    if((MartecMonitor.following(item)) && left !== null && left >= 0 && left <= 3) add('deadline',left === 0 ? 'Scadenza oggi' : 'Scadenza imminente',
      (item.ente || item.portale || '')+' · '+fmtD(item.scadenza),item.scadenza);
    const interestLeft=MartecMonitor.daysLeft(item.interestDeadline);
    if(MartecMonitor.following(item) && interestLeft!==null && interestLeft>=0 && interestLeft<=3)
      add('interest-deadline','Termine per esprimere interesse',(item.ente || item.portale || '')+' · '+fmtD(item.interestDeadline),item.interestDeadline);
    if((MartecMonitor.following(item)) && /invito|comunicazione/i.test(item.tipologia || '') && first === today) add('invite','Invito o comunicazione',item.portale || '',first);
  }
  return list;
}
function openMonitorNotification(item) {
  if(item.manual) { goToView('portali'); return; }
  goToView('monitor');
  if(item.monitor_id) { const row=findMonitorItem(item.monitor_id); monitorNav.item=item.monitor_id; monitorNav.portal=MartecMonitor.portalKey(row || {}); }
  else { monitorNav.portal=item.portal_key || ''; monitorNav.item=''; }
  drawMonitor();
}
function renderMonitorOverview() {
  const portals=monitorPortals(), automated=portals.filter(p => !p.excluded), rows=getMonitorRows(), today=MartecMonitor.day();
  const discovered=rows.filter(t => MartecMonitor.day(t.firstFoundAt || t.foundAt) === today).length;
  const published=rows.filter(t => MartecMonitor.publicationDay(t.publishedAt) === today).length;
  const updates=rows.filter(t => t.revisions?.length && MartecMonitor.day(t.updatedAt) === today).length;
  const notifications=collectNotifications().slice(0,8);
  return '<div class="mon-head"><div><h2>Monitor Gare</h2><p class="mon-sub">Controlli previsti alle 09:00, 13:00 e 17:00 · Tutti i giorni · Ora italiana</p></div>'+monRefresh()+'</div>'
    +monCloudAlert()+'<div class="mon-summary"><span><strong>'+discovered+'</strong> rilevate oggi</span><span><strong>'+published+'</strong> pubblicate oggi</span><span><strong>'+updates+'</strong> aggiornate oggi</span><span><strong>'+rows.filter(t => MartecMonitor.following(t)).length+'</strong> da seguire</span></div>'
    +'<div class="mon-overview"><section class="mon-section"><h3>I tuoi portali</h3>'
    +(automated.length ? '<div class="mon-table-wrap"><table class="mon-table"><thead><tr><th scope="col">Portale</th><th scope="col">Stato</th><th scope="col" class="mon-date-col">Ultimo controllo riuscito</th><th scope="col">Gare</th></tr></thead><tbody>'+automated.map(p => {
      const count=rows.filter(t => MartecMonitor.sources(t).some(s => s.portalKey === p.key)).length;
      return '<tr><td>'+monButton('portal',escHtml(p.name),p.key,'mon-portal-link')+'</td><td>'+monBadge(monRunStatus(p))+'</td><td class="mon-date-col">'+escHtml(monTime(p.run?.lastSuccessAt))+'</td><td>'+count+'</td></tr>';
    }).join('')+'</tbody></table></div>' : monEmpty('Nessun portale automatico','Aggiungi i portali nella sezione Portali per verificarne il collegamento.'))
    +'<p class="mon-small" style="margin-top:12px">Le gare pubblicate dopo le 17:00 vengono recuperate dal controllo successivo. Gli orari di esecuzione possono subire ritardi.</p>'
    +(portals.some(p => p.excluded) ? '<p class="mon-small" style="margin-top:10px">'+portals.filter(p => p.excluded).length+' portali con gestione manuale. '+monButton('portals','Apri Portali')+'</p>' : '')
    +'</section><aside class="mon-section"><h3>Notifiche e promemoria</h3>'
    +(notifications.length ? '<ul class="mon-notifications">'+notifications.map(n => '<li>'+monButton('notification','<strong>'+escHtml(n.kind)+'</strong>'+escHtml(n.title)+'<span class="mon-small" style="display:block">'+escHtml(n.text)+'</span>',n.id,'')+'</li>').join('')+'</ul>' : monEmpty('Nessun avviso da leggere','Novità, aggiornamenti, scadenze, attività assegnate ed errori dei portali compariranno qui.'))
    +renderMonitorStorage()+'</aside></div>';
}
function renderMonitorStorage() {
  const storage=monitorCloud.payload.storage;
  if(!storage) return '<p class="mon-small" style="margin-top:20px">Documenti: archiviazione prevista per le gare da seguire, dopo l’attivazione del monitor.</p>';
  return '<div class="mon-small" style="margin-top:22px"><strong>Archivio documenti</strong><br>'+(storage.available ? Math.ceil(storage.usedBytes/1048576)+' MB utilizzati su '+Math.floor(storage.limitBytes/1048576)+' MB riservati al monitor.' : 'Archivio non disponibile: verificare l’attivazione.')+'<br>Le copie sono riservate agli utenti del gestionale.</div>';
}
function monBreadcrumbs(detail=false) {
  const p=monitorPortals().find(p => p.key === monitorNav.portal);
  return '<nav class="mon-breadcrumbs" aria-label="Percorso monitor">'+monButton('overview','Panoramica','','')+'<span aria-hidden="true">/</span>'
    +(detail ? monButton('portal',escHtml(p?.name || 'Portale'),monitorNav.portal,'')+'<span aria-hidden="true">/</span><span>Scheda gara</span>' : '<span>'+escHtml(p?.name || 'Portale')+'</span>')+'</nav>';
}
function renderMonitorPortal() {
  const portal=monitorPortals().find(p => p.key === monitorNav.portal);
  if(!portal || portal.excluded) { monitorNav.portal=''; return renderMonitorOverview(); }
  const all=getMonitorRows().filter(t => MartecMonitor.sources(t).some(s => s.portalKey === portal.key));
  const rows=all.filter(t => {
    if(monitorNav.query && !MartecMonitor.text([t.titolo,t.descrizione,t.ente,t.cig,t.num_rdo].join(' ')).includes(MartecMonitor.text(monitorNav.query))) return false;
    if(monitorNav.filter === 'new') return MartecMonitor.day(t.firstFoundAt || t.foundAt) === monitorNav.date;
    if(monitorNav.filter === 'published') return MartecMonitor.publicationDay(t.publishedAt) === monitorNav.date;
    if(monitorNav.filter === 'updated') return t.revisions?.length && MartecMonitor.day(t.updatedAt) === monitorNav.date;
    if(monitorNav.filter === 'following') return MartecMonitor.following(t);
    if(monitorNav.filter === 'relevant') return MartecMonitor.relevant(t);
    return true;
  });
  const status=monRunStatus(portal), run=portal.run;
  const filters=[['new','Rilevate'],['published','Pubblicate'],['updated','Aggiornate'],['following','Da seguire'],['relevant','Pertinenti'],['all','Tutte']];
  return monBreadcrumbs()+'<div class="mon-head"><div><h2>'+escHtml(portal.name)+'</h2><p class="mon-sub">Ultimo controllo riuscito: '+escHtml(monTime(run?.lastSuccessAt))+'</p></div><div class="mon-actions">'+monBadge(status)+monRefresh()+'</div></div>'
    +monCloudAlert()+(['success'].includes(status) ? '' : '<div class="mon-alert '+(status === 'error' ? 'error' : '')+'"><strong>'+escHtml(monStatusLabels[status])+'</strong>'+escHtml(run?.message || 'Il collegamento a questo portale deve essere configurato e verificato.')+(run?.attempts ? '<br>Tentativi effettuati: '+run.attempts : '')+'</div>')
    +'<div class="mon-filters"><div class="srch">'+icon('search')+'<input id="mon-search" aria-label="Cerca gare in questo portale" placeholder="Cerca titolo, ente, CIG o RdO…" value="'+escHtml(monitorNav.query)+'"></div><label class="mon-small" for="mon-date">Giorno</label><input id="mon-date" type="date" value="'+monitorNav.date+'" aria-label="Giorno da consultare"></div>'
    +'<div class="mon-filters" aria-label="Filtra gare">'+filters.map(([key,label]) => '<button type="button" class="mon-chip '+(monitorNav.filter === key ? 'on' : '')+'" aria-pressed="'+(monitorNav.filter === key)+'" data-mon-action="filter" data-mon-id="'+key+'">'+label+'</button>').join('')+'</div>'
    +'<p class="mon-small" style="margin-bottom:14px">'+rows.length+' gare visualizzate su '+all.length+' raccolte · '+monLink(portal.url,'Apri il portale')+'</p>'
    +(rows.length ? '<div class="mon-list">'+rows.map(renderMonitorCard).join('')+'</div>' : monEmpty(all.length ? 'Nessuna gara per questi filtri' : 'Nessun risultato raccolto',
      all.length ? 'Cambia giorno o seleziona Tutte per consultare lo storico.' : status === 'success' ? 'Il controllo è riuscito e non ha restituito gare.' : 'Non è ancora disponibile un controllo completo. Lo stato del collegamento è riportato sopra.'));
}
function renderMonitorCard(item) {
  return '<article class="mon-tender"><div class="mon-tender-top"><span class="mon-small">'+escHtml(item.ente || 'Ente non indicato')+'</span><div class="mon-actions">'
    +(MartecMonitor.relevant(item) ? monBadge('relevant','Pertinente a Martec') : '')+((MartecMonitor.following(item)) ? monBadge('success','Da seguire') : '')+'</div></div>'
    +'<h3>'+monButton('detail',escHtml(item.titolo || item.descrizione),item.id,'mon-tender-title')+'</h3><div class="mon-meta"><span>Scadenza: <strong>'+escHtml(fmtD(item.scadenza) || 'Non indicata')+'</strong></span><span>Importo: <strong>'+(item.base_asta ? monitorEuro(item.base_asta) : 'Non indicato')+'</strong></span><span>CIG / RdO: '+escHtml(item.cig || item.num_rdo || 'Non indicato')+'</span></div>'
    +(item.interestDeadline ? '<p class="mon-small">Interesse da esprimere entro: <strong>'+escHtml(fmtD(item.interestDeadline))+'</strong></p>' : '')
    +'<div class="mon-actions">'+monButton('detail',icon('description')+' Scheda e documenti',item.id)+monButton('follow',icon(MartecMonitor.following(item) ? 'bookmark_added' : 'bookmark_add')+' '+(MartecMonitor.following(item) ? 'Non seguire più' : 'Da seguire'),item.id)+'</div></article>';
}
function renderMonitorDetail() {
  const item=findMonitorItem(monitorNav.item);
  if(!item) { monitorNav.item=''; return renderMonitorPortal(); }
  const fact=(label,value) => '<div><dt>'+label+'</dt><dd>'+escHtml(value || 'Non indicato')+'</dd></div>';
  return monBreadcrumbs(true)+monCloudAlert()+'<article class="mon-detail"><div class="mon-actions">'+(MartecMonitor.relevant(item) ? monBadge('relevant','Pertinente a Martec') : '')+monBadge('pending',normalizeMonitorStatus(item) === 'IMPORTATA' ? 'Importata nella Lista Gare' : 'Opportunità')+'</div><h2 style="margin-top:14px">'+escHtml(item.titolo || item.descrizione)+'</h2>'
    +'<dl class="mon-facts">'+fact('Ente',item.ente)+fact('CIG',item.cig)+fact('Numero procedura / RdO',item.num_rdo)+fact('Tipologia',item.tipologia)
    +fact('Importo',item.base_asta ? monitorEuro(item.base_asta) : '')+fact('Scadenza',fmtD(item.scadenza))+(item.interestDeadline ? fact('Interesse da esprimere entro',fmtD(item.interestDeadline)) : '')+(item.messageDeadline ? fact('Invio/risposta messaggi entro',fmtD(item.messageDeadline)) : '')+fact('Pubblicazione',fmtD(item.publishedAt))
    +fact('Prima rilevazione',monTime(item.firstFoundAt || item.foundAt))+fact('Ultima verifica della scheda',monTime(item.lastSeenAt))+'</dl>'
    +'<div class="mon-actions">'+monButton('follow',icon(MartecMonitor.following(item) ? 'bookmark_added' : 'bookmark_add')+' '+(MartecMonitor.following(item) ? 'Non seguire più' : 'Da seguire'),item.id)
    +(item.status === 'IMPORTATA' ? monButton('imported','Apri in Lista Gare',item.id,'btn btn-p btn-sm') : monButton('import','Importa in Lista Gare',item.id,'btn btn-p btn-sm'))+'</div>'
    +'<h3>Informazioni</h3><p class="mon-description">'+escHtml(item.descrizione || item.titolo)+(item.note ? '\n\n'+escHtml(item.note) : '')+'</p>'
    +'<h3>Portali e procedura originale</h3>'+MartecMonitor.sources(item).map(s => '<p class="mon-small" style="margin-bottom:8px">'+monLink(s.url,s.name || 'Apri procedura')+'</p>').join('')
    +'<h3>Documenti</h3><p class="mon-small">Segna la gara “Da seguire” per archiviare le copie disponibili al prossimo controllo automatico.</p>'
    +((item.documents || []).length ? item.documents.map((d,index) => '<div class="mon-doc"><div><strong>'+escHtml(d.name || 'Documento')+'</strong><div class="mon-small">'+escHtml(d.storagePath ? 'Copia archiviata · '+monTime(d.archivedAt) : d.archiveStatus === 'quota' ? 'Spazio o dimensione oltre il limite: usa il link originale.' : d.archiveStatus === 'error' ? 'Copia non disponibile: nuovo tentativo al prossimo controllo.' : 'Disponibile sul portale originale')+'</div></div><div class="mon-actions">'
      +(d.storagePath ? monButton('document',icon('download')+' Apri copia',item.id+'|'+index) : '')+monLink(d.url,'Originale')+'</div></div>').join('') : '<p class="mon-small" style="margin-top:12px">Nessun documento ancora rilevato. Consulta la procedura originale; questo non indica necessariamente assenza di allegati.</p>')
    +'<h3>Aggiornamenti</h3>'+((item.revisions || []).length ? item.revisions.slice().reverse().map(r => '<p class="mon-log">'+escHtml(monTime(r.at)+' · '+r.message)+(r.deadline ? ' · Scadenza precedente: '+escHtml(fmtD(r.deadline)) : '')+'</p>').join('') : '<p class="mon-small">Nessuna variazione rilevata dopo la prima acquisizione.</p>')+'</article>';
}
function drawMonitor() {
  const root=document.getElementById('monitor-app'); if(!root) return;
  const focused=document.activeElement?.id, cursor=document.activeElement?.selectionStart;
  root.innerHTML=monitorNav.item ? renderMonitorDetail() : monitorNav.portal ? renderMonitorPortal() : renderMonitorOverview();
  if(focused === 'mon-search') { const input=document.getElementById(focused); if(input) { input.focus(); input.setSelectionRange(cursor,cursor); } }
}
function toggleMonitorFollow(id) {
  if(!requireRole('editor')) return;
  const item=findMonitorItem(id); if(!item) return;
  const saved=monitorPreference(item); saved.following=!MartecMonitor.following(item);
  save('monitor'); updateBadges(); drawMonitor();
  toast(saved.following ? 'Gara da seguire: documenti al prossimo controllo' : 'Gara rimossa dalle seguite','ok');
}
function openMonitorSource(id) {
  const item=findMonitorItem(id), url=MartecMonitor.safeUrl(item?.sourceUrl || item?.url);
  if(url) window.open(url,'_blank','noopener,noreferrer');
}
function monitorAlreadyInGare(item) {
  const validCig=value=>{const code=String(value || '').replace(/\s/g,'').toUpperCase();return /^[A-Z0-9]{10}$/.test(code) && !/^0+$/.test(code) ? code : '';};
  return (state.gare || []).find(g => {
    const itemCig=validCig(item.cig),savedCig=validCig(g.cig);
    if(itemCig && itemCig===savedCig)return true;
    if(itemCig && savedCig && itemCig!==savedCig)return false;
    if(MartecMonitor.portalKey(g)===MartecMonitor.portalKey(item) && g.num_rdo && item.num_rdo && MartecMonitor.text(g.num_rdo)!==MartecMonitor.text(item.num_rdo))return false;
    return (
    ((item.num_rdo || item.cig) && (g.num_rdo === item.num_rdo || g.num_rdo === item.cig) && MartecMonitor.portalKey(g) === MartecMonitor.portalKey(item)) ||
    (item.sourceUrl && String(g.note || '').toLowerCase().includes(item.sourceUrl.toLowerCase())) ||
    (item.titolo && item.ente && MartecMonitor.text(g.descrizione) === MartecMonitor.text(item.titolo) && MartecMonitor.text(g.ente) === MartecMonitor.text(item.ente)));
  });
}
function importMonitorGara(id) {
  if(!requireRole('editor')) return;
  const item=findMonitorItem(id); if(!item) return;
  let gara=monitorAlreadyInGare(item);
  if(!gara) {
    gara={id:uid('g'),stato:'DA LAVORARE',portale:up(item.portale || ''),num_rdo:up(item.num_rdo || item.cig || ''),cig:item.cig || '',tipologia:item.tipologia || '',
      descrizione:up(item.titolo || item.descrizione || ''),ente:up(item.ente || ''),base_asta:Number(item.base_asta) || 0,operatore:'',
      data_creazione:MartecMonitor.day(),scadenza:item.scadenza || '',note:['IMPORTATA DA MONITOR GARE','LINK PROCEDURA: '+(item.sourceUrl || ''),item.interestDeadline ? 'INTERESSE DA ESPRIMERE ENTRO: '+fmtD(item.interestDeadline) : '',item.note || ''].filter(Boolean).join('\n')};
    state.gare.unshift(gara); save('gare');
  }
  Object.assign(monitorPreference(item),{status:'IMPORTATA',following:true,importedGaraId:gara.id});
  save('monitor'); updateBadges(); drawMonitor(); toast('Gara presente nella Lista Gare','ok');
}
function goToImportedGara(id) {
  const item=findMonitorItem(id); goToView('gare');
  if(item?.importedGaraId && state.gare.some(g => g.id === item.importedGaraId)) showDetail('gara',item.importedGaraId);
}
async function openMonitorDocument(value) {
  const index=value.lastIndexOf('|'), item=findMonitorItem(value.slice(0,index)), doc=item?.documents?.[Number(value.slice(index+1))];
  if(!doc?.storagePath || !remoteSync.client || !authState.session) return;
  const user=authState.session.user.id;
  // Open immediately on the click to preserve popup permission while the signed URL is requested.
  const tab=window.open('about:blank','_blank'); if(tab) tab.opener=null;
  try {
    const {data,error}=await remoteSync.client.storage.from(doc.bucket || 'monitor-documents').createSignedUrl(doc.storagePath,60);
    if(error || !data?.signedUrl || authState.session?.user.id !== user) throw new Error('document');
    if(tab) tab.location.href=data.signedUrl; else toast('Consenti l’apertura di nuove schede per consultare il documento','err');
  } catch { if(tab) tab.close(); toast('Copia non disponibile: usa il collegamento originale','err'); }
}
document.addEventListener('click',event => {
  const target=event.target.closest('[data-mon-action]'); if(!target) return;
  const id=target.dataset.monId, action=target.dataset.monAction;
  if(action === 'refresh') { void loadMonitorCloud(true); return; }
  if(action === 'overview') Object.assign(monitorNav,{portal:'',item:'',query:''});
  if(action === 'portal') Object.assign(monitorNav,{portal:id,item:'',query:''});
  if(action === 'detail') monitorNav.item=id;
  if(action === 'filter') monitorNav.filter=id;
  if(action === 'portals') { goToView('portali'); return; }
  if(action === 'follow') { toggleMonitorFollow(id); return; }
  if(action === 'import') { importMonitorGara(id); return; }
  if(action === 'imported') { goToImportedGara(id); return; }
  if(action === 'document') { void openMonitorDocument(id); return; }
  if(action === 'notification') { openNotificationTarget(id); return; }
  drawMonitor();
});
document.addEventListener('input',event => {
  if(event.target.id === 'mon-search') { monitorNav.query=event.target.value; drawMonitor(); }
});
document.addEventListener('change',event => {
  if(event.target.id === 'mon-date') { monitorNav.date=event.target.value || MartecMonitor.day(); drawMonitor(); }
});
