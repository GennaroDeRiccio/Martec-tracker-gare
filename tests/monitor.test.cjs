const {test} = require('node:test');
const assert = require('node:assert/strict');
const M = require('../monitor-core.js');
const tender = (overrides={}) => ({portalKey:'cnr',portale:'CNR',titolo:'Fornitura sensori da laboratorio',ente:'CNR',
  sourceUrl:'https://www.urp.cnr.it/node/1',cig:'B123456789',scadenza:'2027-01-15',documents:[],...overrides});

test('diagnostic artifact requires the recipient private key and never contains readable report data',async()=>{
  const {generateKeyPairSync,privateDecrypt,createDecipheriv,constants}=require('node:crypto');
  const {encryptDiagnostics}=await import('../scripts/monitor/diagnostic-envelope.mjs');
  const pair=generateKeyPairSync('rsa',{modulusLength:3072});
  const report={screenText:'PRIVATE TEST DIAGNOSTIC',count:6};
  const envelope=encryptDiagnostics(report,pair.publicKey.export({format:'der',type:'spki'}).toString('base64'));
  assert.equal(JSON.stringify(envelope).includes(report.screenText),false);
  const key=privateDecrypt({key:pair.privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(envelope.wrappedKey,'base64'));
  const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(envelope.iv,'base64'));
  decipher.setAuthTag(Buffer.from(envelope.tag,'base64'));
  assert.deepEqual(JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64')),decipher.final()]).toString()),report);
  const weak=generateKeyPairSync('rsa',{modulusLength:2048});
  assert.throws(()=>encryptDiagnostics(report,weak.publicKey.export({format:'der',type:'spki'}).toString('base64')));
});
test('FareAppalti session stays on the verified origins and rejected sign-in cannot install a token',async()=>{
  const {authenticateFare}=await import('../scripts/monitor/adapters.mjs');
  const calls=[],installed=[];
  const page={url:()=> 'https://app.fareappalti.it/login',evaluate:async(fn,token)=>installed.push(token),
    locator:()=>({count:async()=>0,first:()=>({isVisible:async()=>false})})};
  const credentials={username:'test@example.invalid',password:'test-password'};
  const context={request:{post:async(url,options)=>{calls.push({url,options});return {status:()=>401};}}};
  const authUrl='https://api2.fareappalti.it/auth/signin';
  await assert.rejects(authenticateFare({page,context,credentials,authUrl:'https://other.invalid/signin'}),e=>e.code==='configuration');
  assert.equal(calls.length,0);
  await assert.rejects(authenticateFare({page,context,credentials,authUrl}),e=>e.code==='credentials');
  assert.equal(installed.length,0);assert.equal(calls[0].options.maxRedirects,0);
  assert.deepEqual(calls[0].options.data,{email:credentials.username,password:credentials.password});
  context.request.post=async()=>({status:()=>201,json:async()=>({accessToken:'test-session-token-long-enough'})});
  await authenticateFare({page,context,credentials,authUrl});
  assert.deepEqual(installed,['test-session-token-long-enough']);
});
test('supplier navigation retains normal CSRF in memory while persisted links remove it',async()=>{
  const {readSupplierArea}=await import('../scripts/monitor/supplier-readonly.mjs');
  let evaluated=0;const visited=[];
  const anchor={count:async()=>1,isVisible:async()=>false,evaluate:async fn=>fn({click:()=>visited.push('https://portal.example.invalid/procedures?csrf=private-session-token&id=42')})};
  const page={url:()=> 'https://portal.example.invalid/home',evaluate:async()=>++evaluated===1 ?
    {headers:[],lists:[{label:'Procedure',url:'https://portal.example.invalid/procedures?csrf=private-session-token&id=42'},
      {label:'Procedure',url:'https://outside.invalid/procedures?csrf=private-session-token'}]} : [],
    goto:async()=>{throw new Error('Navigation must use the original anchor handler');},waitForLoadState:async()=>{},
    locator:selector=>selector==='a[href]' ? {filter:()=>({first:()=>anchor})} : {count:async()=>0,first:()=>({isVisible:async()=>false}),allTextContents:async()=>[]}};
  const previous=process.env.MONITOR_DEBUG;delete process.env.MONITOR_DEBUG;
  try {
    const result=await readSupplierArea({page,portal:{key:'test',name:'Test',url:'https://portal.example.invalid/',allowedHosts:['portal.example.invalid']}});
    assert.deepEqual(visited,['https://portal.example.invalid/procedures?csrf=private-session-token&id=42']);
    assert.equal(result.discovery.lists[0].url,'https://portal.example.invalid/procedures?id=42');
    assert.equal(JSON.stringify(result).includes('private-session-token'),false);
  }finally{if(previous===undefined)delete process.env.MONITOR_DEBUG;else process.env.MONITOR_DEBUG=previous;}
});
test('scanner archive selection follows merged source provenance when a CIG changes the canonical record',async()=>{
  const {followedTenderIds}=await import('../scripts/monitor-gare-scanner.mjs');
  const row={id:'canonical',portalKey:'fareappalti',num_rdo:'FA42',cig:'B123456789',sourceUrl:'https://fare.example.invalid/42',titolo:'Sensori',
    sources:[{portalKey:'fareappalti',url:'https://fare.example.invalid/42'},{portalKey:'asi',url:'https://asi.example.invalid/gara/42'}]};
  const preference={id:'old-asi',portalKey:'asi',num_rdo:'SR42',sourceUrl:'https://asi.example.invalid/gara/42',titolo:'Sensori',following:true};
  assert.equal(followedTenderIds([row],[preference]).has('canonical'),true);
  assert.equal(followedTenderIds([row],[{...preference,following:false}]).has('canonical'),false);
});

test('publication dates and first discovery use Italian civil time, not UTC',() => {
  assert.equal(M.day('2026-12-28T23:30:00Z'),'2026-12-29');
  assert.equal(M.day(undefined),'');
  assert.equal(M.day('invalid'),'');
  assert.equal(M.publicationDay('2026-12-28'),'2026-12-28');
  assert.equal(M.daysLeft('2027-01-01','2026-12-31T12:00:00Z'),1);
});
test('same CIG across portals preserves one tender, first discovery, provenance and archive metadata',() => {
  const first='2026-12-28T08:00:00Z', second='2026-12-28T12:00:00Z';
  const existing=M.mergeTenders([], [tender({documents:[{url:'https://www.urp.cnr.it/a.pdf',name:'Bando',storagePath:'shared/a',bytes:12}]})],first);
  const merged=M.mergeTenders(existing,[tender({portalKey:'fareappalti',portale:'FARE APPALTI',sourceUrl:'https://app.fareappalti.it/Bando/1',titolo:'Titolo alternativo'})],second);
  assert.equal(merged.length,1); assert.equal(merged[0].sources.length,2);
  assert.equal(merged[0].firstFoundAt,first); assert.equal(merged[0].titolo,existing[0].titolo);
  const refreshed=M.mergeTenders(merged,[tender({documents:[{url:'https://www.urp.cnr.it/a.pdf',name:'Bando'}]})],second);
  assert.equal(refreshed[0].documents[0].storagePath,'shared/a');
  assert.equal(refreshed[0].revisions.length,0);
});
test('deadline corrections update the same record; repeat scans do not create repeated notifications',() => {
  const old=M.mergeTenders([], [tender()], '2026-12-28T08:00:00Z');
  const next=M.mergeTenders(old,[tender({scadenza:'2027-01-20'})],'2026-12-28T12:00:00Z');
  assert.equal(next.length,1); assert.equal(next[0].revisions.length,1);
  assert.equal(next[0].id,old[0].id); assert.equal(next[0].revisions[0].deadline,'2027-01-15');
  const again=M.mergeTenders(next,[tender({scadenza:'2027-01-20'})],'2026-12-28T16:00:00Z');
  assert.equal(again[0].revisions.length,1); assert.equal(again[0].updatedAt,next[0].updatedAt);
});
test('user follow/import preferences cannot overwrite refreshed scanner metadata',() => {
  const rows=M.mergeTenders([], [tender()], '2026-12-28T08:00:00Z');
  const displayed=M.overlay(rows,[{...rows[0],scadenza:'2020-01-01',following:true,status:'IMPORTATA',importedGaraId:'g1'}]);
  assert.equal(displayed[0].scadenza,'2027-01-15'); assert.equal(displayed[0].following,true);
  assert.equal(displayed[0].lastSeenAt,rows[0].lastSeenAt); assert.equal(displayed[0].status,'IMPORTATA');
});
test('irrelevant tenders remain available, unsafe links are rejected, interactive portals are excluded',() => {
  assert.equal(M.relevant(tender()),true);
  const rows=M.mergeTenders([], [tender({titolo:'Servizio mensa',descrizione:'Ristorazione'})]);
  assert.equal(rows.length,1); assert.equal(rows[0].relevant,false);
  assert.equal(M.safeUrl('javascript:alert(1)'),''); assert.equal(M.safeUrl('https://user:pass@example.com'),'');
  const registry=M.registry([{nome:'MEPA',username:'private',password:'secret'},{nome:'START'},{nome:'CNR'}],[],[{portalKey:'start',status:'excluded'}]);
  assert.equal(registry.find(p => p.key==='mepa').excluded,true);
  assert.equal(registry.find(p => p.key==='start').excluded,true);
  assert.equal(JSON.stringify(registry).includes('secret'),false);
  assert.equal(M.portalUrl('https://example.com/PortaleAppalti/it/recover.wp?token=private'),'https://example.com/PortaleAppalti/it/ppgare_auth.wp');
  assert.equal(M.portalUrl('https://example.com/login?password=private'),'https://example.com/login');
});
test('retry only transient failures, with at most three attempts',async() => {
  const {retryPortal}=await import('../scripts/monitor-gare-scanner.mjs');
  let count=0;
  const result=await retryPortal(async() => {if(++count<3) throw new Error('temporary');return {tenders:[]};},{sleep:async()=>{}});
  assert.equal(count,3); assert.equal(result.attempts,3);
  for(const code of ['credentials','interactive','configuration','budget']) {
    let attempts=0;
    await assert.rejects(retryPortal(async()=>{attempts++;throw Object.assign(new Error('stop'),{code});},{sleep:async()=>{}}));
    assert.equal(attempts,1);
  }
});
test('schedule honors Italian summer/winter time and weekends',async() => {
  const {isScheduledHour}=await import('../scripts/monitor-gare-scanner.mjs');
  const config={allowedHours:[9,13,17],timezone:'Europe/Rome'};
  assert.equal(isScheduledHour(new Date('2026-12-27T08:00:00Z'),config),true);
  assert.equal(isScheduledHour(new Date('2026-07-26T07:00:00Z'),config),true);
  assert.equal(isScheduledHour(new Date('2026-12-28T10:00:00Z'),config),false);
});
test('a missed scheduled check is detected after its grace period, including overnight and weekends',() => {
  assert.equal(M.overdue('2026-12-27T16:05:00Z','2026-12-28T08:30:00Z'),false);
  assert.equal(M.overdue('2026-12-27T16:05:00Z','2026-12-28T09:31:00Z'),true);
  assert.equal(M.overdue('2026-12-28T08:20:00Z','2026-12-28T12:30:00Z'),false);
  assert.equal(M.overdue('2026-12-28T08:20:00Z','2026-12-28T13:31:00Z'),true);
  assert.equal(M.overdue('2026-07-26T07:10:00Z','2026-07-26T08:31:00Z'),false);
});
test('scanner writes only monitor_data and rejects concurrent replacement',async() => {
  const {supabaseApi}=await import('../scripts/monitor-gare-scanner.mjs');
  const savedUrl=process.env.SUPABASE_URL, savedKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL='https://example.supabase.co';process.env.SUPABASE_SERVICE_ROLE_KEY='test';
  const calls=[];
  const api=supabaseApi({workspaceId:'shared'},async(url,options)=>{calls.push({url,options});return new Response('[]',{status:200});});
  try {
    await assert.rejects(api.saveMonitor({tenders:[]},'2026-12-28T08:00:00Z'),/concorrente/);
    assert.match(calls[0].url,/monitor_data.*updated_at=eq/); assert.equal(calls[0].url.includes('app_state'),false);
  } finally {
    if(savedUrl===undefined) delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=savedUrl;
    if(savedKey===undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=savedKey;
  }
});
test('archive respects budget, uses session cookies, keeps bucket private and never stores signed URLs',async() => {
  const {archiveDocuments}=await import('../scripts/monitor/storage.mjs');
  const doc={url:'https://www.urp.cnr.it/bando.pdf',name:'Bando'};
  let downloaded=0,uploaded=0;
  const context={request:{get:async()=>{downloaded++;return {status:()=>200,headers:()=>({'content-length':'100','content-type':'application/pdf'}),dispose:async()=>{}};}}};
  const result=await archiveDocuments({api:{request:async()=>{uploaded++;}},config:{workspaceId:'shared',archive:{bucket:'monitor-documents',maxBytes:100,maxFileBytes:1000,maxDocumentsPerRun:2}},
    portal:{allowedHosts:['www.urp.cnr.it']},context,tenders:[{id:'one',documents:[doc]}],usedBytes:50});
  assert.equal(downloaded,1);assert.equal(uploaded,0);assert.equal(result.usedBytes,50);assert.equal(doc.archiveStatus,'quota');assert.equal(doc.storagePath,undefined);
});
test('a followed tender can be unfollowed after import',() => {
  assert.equal(M.following({status:'IMPORTATA'}),true);
  assert.equal(M.following({status:'IMPORTATA',following:false}),false);
});
test('CNR resumes an incomplete crawl after checking new front pages',async() => {
  const {collectCnr}=await import('../scripts/monitor/adapters.mjs');
  const base='https://www.urp.cnr.it', list=base+'/gare', resume=base+'/gare?page=5';
  const a={titolo:'Sensori A',sourceUrl:base+'/node/1'}, b={titolo:'Sensori B',sourceUrl:base+'/node/2'}, c={titolo:'Sensori C',sourceUrl:base+'/node/3'};
  const lists={[list]:{rows:[a],next:'/gare?page=1'},[base+'/gare?page=1']:{rows:[b],next:'/gare?page=2'},[resume]:{rows:[c],next:''}};
  let url='';const visits=[];
  const locator=selector=>({waitFor:async()=>{},count:async()=>0,isVisible:async()=>false,innerText:async()=> 'CNR',first(){return this;},getAttribute:async()=>lists[url]?.next || ''});
  const page={url:()=>url,locator,waitForLoadState:async()=>{},goto:async next=>{url=next;visits.push(next);return {ok:()=>true};},
    evaluate:async fn=>fn.name==='extractCnrListing' ? lists[url].rows : {cig:'',deadlineRaw:'',publicationRaw:'',documents:[]}};
  const result=await collectCnr({page,portal:{key:'cnr',name:'CNR',searchUrl:list,allowedHosts:['www.urp.cnr.it'],maxPages:4},
    previous:[a,b],following:new Set(),previousRun:{nextPage:resume,coverageComplete:false}});
  assert.equal(result.coverageComplete,true);assert.equal(result.partial,false);assert.equal(result.tenders.length,3);
  assert.equal(visits.includes(resume),true);assert.equal(visits.includes(base+'/gare?page=2'),false);
});
test('successful archives use private object paths and contain no signed links',async() => {
  const {archiveDocuments}=await import('../scripts/monitor/storage.mjs');
  const doc={url:'https://www.urp.cnr.it/bando.pdf',name:'Bando'}, calls=[];
  const config={workspaceId:'shared',archive:{bucket:'monitor-documents',maxBytes:1000,maxFileBytes:100,maxDocumentsPerRun:2}};
  const context={request:{get:async()=>({status:()=>200,headers:()=>({'content-length':'8','content-type':'application/pdf'}),
    body:async()=>Buffer.from('%PDF-1.7'),dispose:async()=>{}})}};
  const result=await archiveDocuments({api:{request:async(...args)=>calls.push(args)},config,portal:{allowedHosts:['www.urp.cnr.it']},context,tenders:[{id:'one',documents:[doc]}],usedBytes:0});
  assert.match(doc.storagePath,/^shared\/one\//);assert.equal(doc.archiveStatus,'saved');assert.equal(result.usedBytes,8);
  assert.match(calls[0][0],/^\/storage\/v1\/object\/monitor-documents\//);assert.equal(JSON.stringify(doc).includes('signedUrl'),false);
});
test('an archived file is revalidated and a 304 response does not use storage again',async() => {
  const {archiveDocuments}=await import('../scripts/monitor/storage.mjs');
  const doc={url:'https://www.urp.cnr.it/bando.pdf',name:'Bando',storagePath:'shared/one/previous',etag:'"first"',bytes:8};
  let requests=0,uploads=0;
  const context={request:{get:async(url,options)=>{requests++;assert.equal(options.headers['If-None-Match'],'"first"');return {status:()=>304,dispose:async()=>{}};}}};
  const result=await archiveDocuments({api:{request:async()=>uploads++},config:{workspaceId:'shared',archive:{bucket:'monitor-documents',maxBytes:100,maxFileBytes:100,maxDocumentsPerRun:2}},
    portal:{allowedHosts:['www.urp.cnr.it']},context,tenders:[{id:'one',documents:[doc]}],usedBytes:8});
  assert.equal(requests,1);assert.equal(uploads,0);assert.equal(result.usedBytes,8);assert.ok(doc.lastCheckedAt);
});
test('a document replaced at the same address creates a revision and a new private copy',async() => {
  const {archiveDocuments}=await import('../scripts/monitor/storage.mjs');
  const doc={url:'https://www.urp.cnr.it/bando.pdf',name:'Bando',storagePath:'shared/one/previous',etag:'"first"',bytes:8};
  const tender={id:'one',documents:[doc],revisions:[]};let uploads=0;
  const context={request:{get:async()=>({status:()=>200,headers:()=>({'content-length':'8','content-type':'application/pdf',etag:'"second"'}),body:async()=>Buffer.from('%PDF-2.0'),dispose:async()=>{}})}};
  await archiveDocuments({api:{request:async()=>uploads++},config:{workspaceId:'shared',archive:{bucket:'monitor-documents',maxBytes:100,maxFileBytes:100,maxDocumentsPerRun:2}},
    portal:{allowedHosts:['www.urp.cnr.it']},context,tenders:[tender],usedBytes:8});
  assert.equal(uploads,1);assert.notEqual(doc.storagePath,'shared/one/previous');assert.equal(doc.etag,'"second"');assert.equal(tender.revisions.length,1);
});
