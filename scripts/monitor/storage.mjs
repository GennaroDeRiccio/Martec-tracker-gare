import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../../monitor-core.js');
const segment = value => encodeURIComponent(value);
export async function storageUsage(api,config) {
  let total = 0;
  async function walk(prefix) {
    for(let offset=0;;offset+=100) {
      const rows = await api.request(`/storage/v1/object/list/${segment(config.archive.bucket)}`,{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({prefix,limit:100,offset,sortBy:{column:'name',order:'asc'}})});
      for(const row of rows || []) {
        if(row.id) total += Number(row.metadata?.size || 0);
        else await walk(prefix ? prefix+'/'+row.name : row.name);
      }
      if(!rows || rows.length < 100) break;
    }
  }
  await walk(''); return total;
}
export async function archiveDocuments({api,config,portal,context,tenders,usedBytes,deadline=Infinity}) {
  const warnings = new Set(); let downloads = 0;
  const queue=tenders.flatMap(tender=>(tender.documents || []).map(doc=>({tender,doc})))
    .sort((a,b)=>String(a.doc.lastAttemptedAt || a.doc.lastCheckedAt || '').localeCompare(String(b.doc.lastAttemptedAt || b.doc.lastCheckedAt || '')));
  for(const {tender,doc} of queue) {
    if(Date.now() >= deadline) {warnings.add('Altri documenti saranno controllati al prossimo orario.');break;}
    if(downloads >= config.archive.maxDocumentsPerRun) { warnings.add('Altri documenti saranno archiviati al prossimo controllo.'); continue; }
    const url = M.safeUrl(doc.url);
    if(!url || !(portal.documentHosts || portal.allowedHosts || []).includes(new URL(url).hostname)) {
      if(doc.storagePath) continue;
      doc.archiveStatus='link-only'; warnings.add('Alcuni documenti esterni richiedono verifica: link originale disponibile.'); continue;
    }
    downloads++;
    doc.lastAttemptedAt=new Date().toISOString();
    try {
      const conditional={};
      if(doc.storagePath && doc.etag) conditional['If-None-Match']=doc.etag;
      else if(doc.storagePath && doc.lastModified) conditional['If-Modified-Since']=doc.lastModified;
      const response = await context.request.get(url,{timeout:Math.max(1,Math.min(30000,deadline-Date.now())),maxRedirects:0,headers:conditional});
      try {
        if(response.status() === 304 && doc.storagePath) { doc.lastCheckedAt=new Date().toISOString(); doc.archiveStatus='saved'; continue; }
        if(response.status() !== 200) throw new Error('download');
        const headers = response.headers(), size = Number(headers['content-length'] || 0), type = (headers['content-type'] || '').split(';')[0];
        if(!/^(application\/(pdf|zip|x-zip-compressed|octet-stream|pkcs7-mime|vnd\.|msword)|text\/plain)/.test(type)) throw new Error('type');
        if(!Number.isSafeInteger(size) || size <= 0) { doc.archiveStatus='link-only'; warnings.add('Alcuni file senza dimensione dichiarata restano disponibili tramite link.'); continue; }
        if(size > config.archive.maxFileBytes || usedBytes + size > config.archive.maxBytes) {
          doc.archiveStatus='quota'; warnings.add('Limite gratuito dell’archivio raggiunto o documento troppo grande: link originale disponibile.'); continue;
        }
        const buffer = await response.body();
        if(buffer.length > config.archive.maxFileBytes || usedBytes+buffer.length > config.archive.maxBytes) throw new Error('quota');
        const digest = crypto.createHash('sha256').update(buffer).digest('hex');
        const path = `${config.workspaceId}/${M.slug(tender.id)}/${digest}`;
        const checkedAt=new Date().toISOString(), etag=headers.etag || '', lastModified=headers['last-modified'] || '';
        if(doc.storagePath === path) {
          Object.assign(doc,{lastCheckedAt:checkedAt,archiveStatus:'saved',etag,lastModified});
          continue;
        }
        await api.request(`/storage/v1/object/${segment(config.archive.bucket)}/${path.split('/').map(segment).join('/')}`,{
          method:'POST',headers:{'content-type':type,'x-upsert':'true'},body:buffer});
        if(doc.storagePath) {
          tender.revisions=[...(tender.revisions || []),{at:checkedAt,message:'Documento aggiornato: '+String(doc.name || 'Allegato').slice(0,200)}].slice(-10);
          tender.updatedAt=checkedAt;
          doc.previousCopies=[...(doc.previousCopies || []),{storagePath:doc.storagePath,archivedAt:doc.archivedAt,bytes:doc.bytes}].slice(-5);
        }
        Object.assign(doc,{storagePath:path,bucket:config.archive.bucket,bytes:buffer.length,archivedAt:checkedAt,lastCheckedAt:checkedAt,archiveStatus:'saved',etag,lastModified});
        usedBytes+=buffer.length;
      } finally { await response.dispose(); }
    } catch { doc.archiveStatus='error'; warnings.add('Alcuni documenti non sono stati archiviati: nuovo tentativo al prossimo controllo.'); }
  }
  return {usedBytes,warnings:[...warnings]};
}
