/** OPS04 local-only canonical migration + real platform HTTP security QA. */
import './require-local-qa-host.mjs';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import pg from 'pg';
import {makeSyntheticHmsRightsReview,makeSyntheticHmsReviewerRegistry} from '../tests/helpers/hms-rights-fixture.mjs';
if(process.env.NODE_ENV!=='test')throw Error('ISOLATED_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','DEALER_DATABASE_URL'])if(process.env[k])throw Error('EXTERNAL_DB_TARGET_FORBIDDEN_'+k);
const name='ozzyl-price-canonical-'+randomUUID().slice(0,12);
const pw=()=>randomBytes(24).toString('hex');
const rootPass=pw(),appPass=pw(),controlPass=pw();
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
let started=false,db,server,database,controlDb,passed=0;
const pass=s=>{console.log('PASS '+s);passed++;};
const header='source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor';
const csv=(...rows)=>header+'\n'+rows.join('\n')+'\n';
const row=(id,price,pack='10 tablets')=>'HMS,'+id+',Example,Generic,500 mg,Tablet,Company,'+pack+','+price;
try{
 run('run','-d','--pull=never','--name',name,'-e','POSTGRES_PASSWORD='+rootPass,'-e','POSTGRES_DB=price_qa','-p','127.0.0.1::5432','postgres:18');started=true;
 const port=Number(run('port',name,'5432/tcp').match(/^127\.0\.0\.1:(\d+)$/)?.[1]);assert.ok(port);
 const url=(user,password)=>'postgres://'+user+':'+password+'@127.0.0.1:'+port+'/price_qa';
 for(let i=0;i<120;i++){
  const c=new pg.Client({connectionString:url('postgres',rootPass),connectionTimeoutMillis:1000});
  try{await c.connect();db=c;break;}catch{await c.end().catch(()=>{});await new Promise(r=>setTimeout(r,400));}
 }
 assert.ok(db);
 assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{DATABASE_OWNER_URL:url('postgres',rootPass),DATABASE_URL:url('ozzyl_app',appPass),DATABASE_APP_PASSWORD:appPass,AUTH_CONTROL_DATABASE_URL:url('price_control_qa',controlPass),AUTH062_LOCAL_ONLY:'YES'});
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.ok(MIGRATION_FILES.includes('311_pharmacy_reference_price_publication.sql'));
 await migrate();
 const history=(await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 await migrate();
 assert.equal(history.length,MIGRATION_FILES.length);
 assert.deepEqual((await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,history);
 pass('canonical migration and exact replay '+history.length+'/'+history.length);
 await db.query("CREATE ROLE price_control_qa LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '"+controlPass+"'");
 await db.query('GRANT ozzyl_auth_control_writer TO price_control_qa');
 const admin=randomUUID(),merchant=randomUUID(),adminToken=randomUUID()+randomUUID(),merchantToken=randomUUID()+randomUUID();
 for(const [id,token] of [[admin,adminToken],[merchant,merchantToken]]){
  await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','qa-only',now())",[id,id+'@example.invalid']);
  await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
 }
 await db.query('INSERT INTO platform_admins(user_id,enabled) VALUES($1,true)',[admin]);
 await db.query(`INSERT INTO medicine_reference_catalog(source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor,source_verified)
 VALUES ('HMS','101','Example','Generic','500 mg','Tablet','Company','10 tablets',1000,true),('HMS','102','Example','Generic','500 mg','Tablet','Company','10 tablets',NULL,false)`);
 // Stage a real approved non-PHI HMS export against the restricted POS app login.
 const stageDir=await mkdtemp(join(tmpdir(),'ops04-hms-refresh-'));
 try{
  const source=join(stageDir,'approved.ndjson'),out=join(stageDir,'staged');
  const row=(id,price)=>({id,brand_name:'Example',generic_name:'Generic',strength:'500 mg',form:'Tablet',company_name:'Company',pack_size:'10 tablets',price});
  const feedRows=[row('101','12.00'),row('102','8.00'),row('103','9.00')];
   const feed=Buffer.from(feedRows.map(x=>JSON.stringify(x)).join('\n')+'\n');
  await writeFile(source,feed,{mode:0o600});
  const feedHash=createHash('sha256').update(feed).digest('hex');
   const signedRefresh=makeSyntheticHmsRightsReview(feedHash,3);
   const reviewFile=join(stageDir,'refresh-rights.json');
   await writeFile(reviewFile,JSON.stringify(signedRefresh.manifest),{mode:0o600});
   const feedProofFile=join(stageDir,'refresh-per-row.json');
   await writeFile(feedProofFile,JSON.stringify(signedRefresh.signRowProvenance(feedRows)),{mode:0o600});
   const feedTrustFile=join(stageDir,'refresh-reviewer-registry.json');
   await writeFile(feedTrustFile,JSON.stringify(signedRefresh.trustRegistry.manifest),{mode:0o600});
   const flags=[source,out,'--expect-source-rows=3',
    '--approved-export-sha256='+feedHash,'--signed-rights-manifest='+reviewFile,
    '--signed-row-provenance='+feedProofFile,
     '--signed-reviewer-registry='+feedTrustFile];
  const env={...process.env,OZZYL_HMS_MEDICINE_REFRESH_APPROVED:'yes',
    OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:signedRefresh.trustRegistry.rootSpkiBase64,
     OZZYL_HMS_REVIEWER_TRUST_SHA256:signedRefresh.trustRegistry.sha256};
  const invoke=(extra={})=>spawnSync(process.execPath,['scripts/stage-hms-medicine-refresh.mjs',...flags],{env:{...env,...extra},encoding:'utf8',timeout:30000});
  assert.notEqual(invoke({DATABASE_URL:url('postgres',rootPass)}).status,0);
  assert.notEqual(invoke({OZZYL_HMS_MEDICINE_REFRESH_APPROVED:'no'}).status,0);
   assert.notEqual(invoke({OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:''}).status,0);
   assert.notEqual(invoke({OZZYL_HMS_REVIEWER_TRUST_SHA256:'0'.repeat(64)}).status,0);
   const stageRevoked=makeSyntheticHmsReviewerRegistry([{
    reviewerId:signedRefresh.manifest.reviewerId,
    keySpkiBase64:signedRefresh.publicKeySpkiBase64,
    status:'REVOKED',validFrom:signedRefresh.manifest.approvedOn,
    validUntil:signedRefresh.manifest.expiresOn
   }],{revision:2});
   const stageRevokedPath=join(stageDir,'revoked-registry.json');
   await writeFile(stageRevokedPath,JSON.stringify(stageRevoked.manifest),{mode:0o600});
   const stageRevokedArgs=flags.map(x=>x.startsWith('--signed-reviewer-registry=')
    ?'--signed-reviewer-registry='+stageRevokedPath:x);
   const deniedStage=spawnSync(process.execPath,
    ['scripts/stage-hms-medicine-refresh.mjs',...stageRevokedArgs],{
      env:{...env,OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:stageRevoked.rootSpkiBase64,
       OZZYL_HMS_REVIEWER_TRUST_SHA256:stageRevoked.sha256,
       DATABASE_URL:'postgres://denied:denied@127.0.0.1:1/never'},
      encoding:'utf8',timeout:30000});
   assert.notEqual(deniedStage.status,0);
   assert.match(deniedStage.stderr,/HMS_REVIEWER_REVOKED_OR_UNKNOWN/);
   assert.doesNotMatch(deniedStage.stderr,/ECONNREFUSED/);
  const staged=invoke();assert.equal(staged.status,0,staged.stderr);
  const manifest=JSON.parse(await readFile(join(out,'manifest.json'),'utf8'));
  assert.equal(manifest.counts.changedPrice,2);assert.equal(manifest.counts.newIdentity,1);assert.equal(manifest.applied,false);
   assert.equal(manifest.commercialRightsIndependentlyConfirmedBySoftware,false);
   assert.match(manifest.sourceRightsReviewDigest,/^[a-f0-9]{64}$/);
   assert.match(manifest.perRowProvenanceDigest,/^[a-f0-9]{64}$/);
   assert.equal(manifest.perRowProvenanceCount,3);
   assert.equal(manifest.reviewerTrustDigest,signedRefresh.trustRegistry.sha256);
   assert.equal(manifest.reviewerTrustRevision,1);
  const prices=await db.query("SELECT source_key,mrp_minor::text p FROM medicine_reference_catalog ORDER BY source_key");
  assert.deepEqual(prices.rows,[{source_key:'101',p:'1000'},{source_key:'102',p:null}]);
  assert.equal((await db.query('SELECT count(*)::int n FROM medicine_reference_price_publications')).rows[0].n,0);
  assert.notEqual(invoke().status,0);
  assert.equal(JSON.parse(await readFile(join(out,'manifest.json'),'utf8')).approvedSourceSha256,manifest.approvedSourceSha256);
  pass('approved HMS staged feed uses restricted app login, no writes, no overwrite');
 }finally{await rm(stageDir,{recursive:true,force:true});}
 // Verify real OWNER import against disposable PG18 with exact-hash replay.
 const importDir=await mkdtemp(join(tmpdir(),'ops04-hms-import-'));
 try{
  const input=join(importDir,'approved.ndjson');
  const sample=[{id:'QAIMP01',brand_name:'Import QA one',generic_name:'Generic QA',strength:'500 mg',
   form:'Tablet',company_name:'Synthetic Ltd',pack_size:'10 tablets',price:'5.25'},
   {id:'QAIMP02',brand_name:'Import QA two',generic_name:'Generic QA',strength:'250 mg',
   form:'Capsule',company_name:'Synthetic Ltd',pack_size:'8 capsules',price:'7.75'}];
  const feed=Buffer.from(sample.map(r=>JSON.stringify(r)).join('\n')+'\n');
  await writeFile(input,feed,{mode:0o600});
  const hash=createHash('sha256').update(feed).digest('hex');
  const signed=makeSyntheticHmsRightsReview(hash,2);
  const signedFile=join(importDir,'signed-rights.json');
  await writeFile(signedFile,JSON.stringify(signed.manifest),{mode:0o600});
   const rowFile=join(importDir,'signed-row-evidence.json');
   await writeFile(rowFile,JSON.stringify(signed.signRowProvenance(sample)),{mode:0o600});
   const trustFile=join(importDir,'signed-trust-registry.json');
   await writeFile(trustFile,JSON.stringify(signed.trustRegistry.manifest),{mode:0o600});
  const flags=['--expect-source-rows=2','--approved-export-sha256='+hash,
    '--signed-rights-manifest='+signedFile,'--signed-row-provenance='+rowFile,
     '--signed-reviewer-registry='+trustFile];
  const env={...process.env,OZZYL_HMS_MEDICINE_IMPORT_APPROVED:'yes',
    OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:signed.trustRegistry.rootSpkiBase64,
     OZZYL_HMS_REVIEWER_TRUST_SHA256:signed.trustRegistry.sha256};
  const invoke=(args,environment=env)=>spawnSync(process.execPath,['scripts/import-hms-medicines.mjs',input,...args],
   {env:environment,encoding:'utf8',timeout:30000});
  const preview=invoke(['--dry-run',...flags]);assert.equal(preview.status,0,preview.stderr);
   const previewProof=JSON.parse(preview.stdout);
   assert.equal(previewProof.perRowProvenanceCount,2);
   assert.match(previewProof.perRowProvenanceDigest,/^[a-f0-9]{64}$/);
   assert.equal(previewProof.reviewerTrustDigest,signed.trustRegistry.sha256);
   const revoked=makeSyntheticHmsReviewerRegistry([{
    reviewerId:signed.manifest.reviewerId,keySpkiBase64:signed.publicKeySpkiBase64,
    status:'REVOKED',validFrom:signed.manifest.approvedOn,validUntil:signed.manifest.expiresOn
   }],{revision:2});
   const revokedPath=join(importDir,'reviewer-revoked.json');
   await writeFile(revokedPath,JSON.stringify(revoked.manifest),{mode:0o600});
   const revokedFlags=flags.map(x=>x.startsWith('--signed-reviewer-registry=')
    ?'--signed-reviewer-registry='+revokedPath:x);
   const revokedAttempt=invoke(['--apply',...revokedFlags],{
     ...env,DATABASE_OWNER_URL:'postgres://denied:denied@127.0.0.1:1/never',
     OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:revoked.rootSpkiBase64,
     OZZYL_HMS_REVIEWER_TRUST_SHA256:revoked.sha256});
   assert.notEqual(revokedAttempt.status,0);
   assert.match(revokedAttempt.stderr,/HMS_REVIEWER_REVOKED_OR_UNKNOWN/);
   assert.doesNotMatch(revokedAttempt.stderr,/ECONNREFUSED/);
   const rollbackAttempt=invoke(['--apply',...flags],{
     ...env,DATABASE_OWNER_URL:'postgres://denied:denied@127.0.0.1:1/never',
     OZZYL_HMS_REVIEWER_TRUST_SHA256:revoked.sha256});
   assert.notEqual(rollbackAttempt.status,0);
   assert.match(rollbackAttempt.stderr,/HMS_REVIEWER_REGISTRY_PIN_MISMATCH/);
   assert.doesNotMatch(rollbackAttempt.stderr,/ECONNREFUSED/);
   const noRowProof=invoke(['--apply',...flags.filter(x=>!x.startsWith('--signed-row-provenance='))]);
   assert.notEqual(noRowProof.status,0);
   assert.match(noRowProof.stderr,/APPLY_BLOCKED/);
  assert.equal(JSON.parse(preview.stdout).uniqueApprovedRows,2);
  assert.notEqual(invoke(['--apply',...flags],{...env,OZZYL_HMS_MEDICINE_IMPORT_APPROVED:''}).status,0);
  const applied=invoke(['--apply',...flags]);assert.equal(applied.status,0,applied.stderr);
  assert.equal(JSON.parse(applied.stdout).importedRows,2);
  const replay=invoke(['--apply',...flags]);assert.equal(replay.status,0,replay.stderr);
  assert.equal(JSON.parse(replay.stdout).importedRows,0);assert.equal(JSON.parse(replay.stdout).alreadyPresent,2);
  const query="SELECT source_key,mrp_minor::text,source_verified,brand_name FROM medicine_reference_catalog WHERE source='HMS' AND source_key IN ('QAIMP01','QAIMP02') ORDER BY source_key";
  const before=(await db.query(query)).rows;
  assert.deepEqual(before,[
   {source_key:'QAIMP01',mrp_minor:'525',source_verified:false,brand_name:'Import QA one'},
   {source_key:'QAIMP02',mrp_minor:'775',source_verified:false,brand_name:'Import QA two'}]);
  sample[0].price='99.99';
  const drift=Buffer.from(sample.map(r=>JSON.stringify(r)).join('\n')+'\n');
  await writeFile(input,drift,{mode:0o600});
  const driftHash=createHash('sha256').update(drift).digest('hex');
  const signedDrift=makeSyntheticHmsRightsReview(driftHash,2);
  const driftSignedFile=join(importDir,'signed-drift.json');
  await writeFile(driftSignedFile,JSON.stringify(signedDrift.manifest),{mode:0o600});
   const driftProofFile=join(importDir,'signed-drift-rows.json');
   await writeFile(driftProofFile,JSON.stringify(signedDrift.signRowProvenance(sample)),{mode:0o600});
   const driftTrustFile=join(importDir,'signed-drift-trust.json');
   await writeFile(driftTrustFile,JSON.stringify(signedDrift.trustRegistry.manifest),{mode:0o600});
  const altered=invoke(['--apply','--expect-source-rows=2',
   '--approved-export-sha256='+driftHash,'--signed-rights-manifest='+driftSignedFile,
    '--signed-row-provenance='+driftProofFile,'--signed-reviewer-registry='+driftTrustFile],
   {...env,OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:signedDrift.trustRegistry.rootSpkiBase64,
      OZZYL_HMS_REVIEWER_TRUST_SHA256:signedDrift.trustRegistry.sha256});
  assert.notEqual(altered.status,0);assert.match(altered.stderr,/HMS_REFERENCE_DRIFT_REQUIRES_REVIEW/);
  assert.deepEqual((await db.query(query)).rows,before);
  pass('real PG18 HMS import: strict source hash, apply, replay, drift rollback');
  const missingFeed=[...sample,{...sample[1],id:'QAIMP_ALIAS'}, {...sample[1],id:'QAIMP_NEW',pack_size:'12 capsules'}, {...sample[1],id:'QAIMP_UNKNOWN',pack_size:null}];
  const missingBytes=Buffer.from(missingFeed.map(r=>JSON.stringify(r)).join('\n')+'\n');
  await writeFile(input,missingBytes,{mode:0o600});
  const missingHash=createHash('sha256').update(missingBytes).digest('hex');
  const signedMissing=makeSyntheticHmsRightsReview(missingHash,missingFeed.length);
  await writeFile(signedFile,JSON.stringify(signedMissing.manifest),{mode:0o600});
  await writeFile(rowFile,JSON.stringify(signedMissing.signRowProvenance(missingFeed)),{mode:0o600});
  await writeFile(trustFile,JSON.stringify(signedMissing.trustRegistry.manifest),{mode:0o600});
  const missingFlags=['--apply','--missing-only','--expect-source-rows='+missingFeed.length,'--approved-export-sha256='+missingHash,
   '--signed-rights-manifest='+signedFile,'--signed-row-provenance='+rowFile,'--signed-reviewer-registry='+trustFile];
  const missingEnv={...env,OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:signedMissing.trustRegistry.rootSpkiBase64,
   OZZYL_HMS_REVIEWER_TRUST_SHA256:signedMissing.trustRegistry.sha256};
  const missingApply=invoke(missingFlags,missingEnv);assert.equal(missingApply.status,0,missingApply.stderr);
  const counts=JSON.parse(missingApply.stdout);
  assert.deepEqual([counts.importedRows,counts.alreadyPresent,counts.existingKeyDrift,counts.existingIdentity,counts.unresolvedPack],[1,1,1,1,1]);
  assert.deepEqual((await db.query(query)).rows,before);
  assert.deepEqual((await db.query("SELECT source_key FROM medicine_reference_catalog WHERE source_key IN ('QAIMP_ALIAS','QAIMP_NEW','QAIMP_UNKNOWN')")).rows,[{source_key:'QAIMP_NEW'}]);
  const missingReplay=invoke(missingFlags,missingEnv);assert.equal(missingReplay.status,0,missingReplay.stderr);
  assert.equal(JSON.parse(missingReplay.stdout).importedRows,0);
  pass('signed missing-only import preserves old price and skips alias and unresolved pack');
   const {mkdir}=await import('node:fs/promises');
   const bundle=join(importDir,'bundle'),syncOut=join(importDir,'sync-output');
   await mkdir(bundle,{mode:0o700});await mkdir(syncOut,{mode:0o700});
   const syncFeed=[{...sample[0],id:'QA_SYNC_NEW',brand_name:'Sync QA distinct',price:'6.25'}];
   const syncBytes=Buffer.from(syncFeed.map(r=>JSON.stringify(r)).join('\n')+'\n');
   const syncHash=createHash('sha256').update(syncBytes).digest('hex');
   const syncSigned=makeSyntheticHmsRightsReview(syncHash,syncFeed.length);
   for(const [name,body]of Object.entries({'bundle.json':JSON.stringify({schemaVersion:1,exportSha256:syncHash,expectedSourceRows:syncFeed.length}),'export.ndjson':syncBytes,'rights.json':JSON.stringify(syncSigned.manifest),'provenance.json':JSON.stringify(syncSigned.signRowProvenance(syncFeed)),'reviewers.json':JSON.stringify(syncSigned.trustRegistry.manifest)}))
    await writeFile(join(bundle,name),body,{mode:0o600});
   const syncEnv={...env,OZZYL_HMS_MEDICINE_REFRESH_APPROVED:'yes',OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:syncSigned.trustRegistry.rootSpkiBase64,OZZYL_HMS_REVIEWER_TRUST_SHA256:syncSigned.trustRegistry.sha256};
   const sync=(mode,override={})=>spawnSync(process.execPath,['scripts/sync-approved-hms-medicine-bundle.mjs',bundle,syncOut,mode],{env:{...syncEnv,...override},encoding:'utf8',timeout:40000});
   const syncCount=async()=>Number((await db.query("SELECT count(*) AS n FROM medicine_reference_catalog WHERE source='HMS' AND source_key='QA_SYNC_NEW'")).rows[0].n);
   const stageOnly=sync('--stage');assert.equal(stageOnly.status,0,stageOnly.stderr);assert.equal(JSON.parse(stageOnly.stdout).applied,false);assert.equal(await syncCount(),0);
   assert.notEqual(sync('--apply-missing-only',{OZZYL_HMS_REVIEWER_TRUST_SHA256:'0'.repeat(64)}).status,0);assert.equal(await syncCount(),0);
   const synced=sync('--apply-missing-only');assert.equal(synced.status,0,synced.stderr);const syncReceipt=JSON.parse(synced.stdout);
   assert.equal(syncReceipt.importedRows,1);assert.equal(await syncCount(),1);assert.equal(syncReceipt.automaticPricePublication,false);
   assert.equal(JSON.parse(await readFile(join(syncReceipt.stageDirectory,'sync-receipt.json'),'utf8')).importedRows,1);
   const syncReplay=sync('--apply-missing-only');assert.equal(syncReplay.status,0,syncReplay.stderr);assert.equal(JSON.parse(syncReplay.stdout).importedRows,0);assert.equal(await syncCount(),1);
   assert.deepEqual((await db.query(query)).rows,before);
   assert.equal((await db.query('SELECT count(*)::int n FROM medicine_reference_price_publications')).rows[0].n,0);
   pass('actual signed HMS bundle runner: stage only, denied pin, missing-only apply, receipt, replay');

 }finally{await rm(importDir,{recursive:true,force:true});}
 const {buildApp}=await import('../src/app.ts');database=await import('../src/db.ts');controlDb=await import('../src/auth-control-db.ts');
 server=await buildApp();await server.ready();
 let seq=0;
 const send=(action,body,token=adminToken)=>server.inject({method:'POST',url:'/api/platform/medicine-prices/'+action,remoteAddress:'10.17.2.'+(++seq),
 headers:{...(token?{cookie:'ozzyl_session='+token}:{}),'x-ozzyl-client':'1'},payload:body});
 const ok=r=>{assert.equal(r.statusCode,200,r.body);return r.json();};

 const shop=randomUUID();
 await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic medicine QA',$3,now()+interval '7 days')",[shop,'price-qa-'+shop.slice(0,13),merchant]);
 await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,merchant]);
 const lookup=(q,shopId=shop)=>server.inject({method:'GET',url:'/api/shops/'+shopId+'/pharmacy/medicines?q='+encodeURIComponent(q),remoteAddress:'10.17.4.'+(++seq),headers:{cookie:'ozzyl_session='+merchantToken,'x-ozzyl-client':'1'}});
 const originalLookup=ok(await lookup('Example'));
 assert.equal(originalLookup.catalogHasData,true);assert.equal(originalLookup.saleAllowed,false);
 assert.equal(originalLookup.medicines.find(m=>m.sourceKey==='101').mrpMinor,'1000');
 assert.ok(Number.isFinite(Date.parse(originalLookup.medicines[0].referenceUpdatedAt)));
 assert.equal((await lookup('Example',randomUUID())).statusCode,403);
 assert.equal(ok(await lookup('Unmatched')).catalogHasData,true);
 pass('shop reference lookup price, timestamp, catalog status and tenant denial');
 const evidencePayload={brandName:'PrimaryQA',genericName:'Independent QA generic',strength:'500 mg',dosageForm:'Tablet',
  manufacturer:'Synthetic Primary QA Ltd',packSize:'10 tablets',registrationNo:'QA-DAR-123',mrpMinor:'1250',priceBasis:'PACK',
  evidenceKind:'PACKAGE_LABEL',evidenceReference:'SYNTHETIC-PACK-01',independentPrimaryEvidence:true};
 const shop2=randomUUID(),cashier=randomUUID(),cashierToken=randomUUID()+randomUUID();
 await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic cashier','qa-only',now())",[cashier,cashier+'@example.invalid']);
 await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(cashierToken).digest('hex'),cashier]);
 await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic second shop',$3,now()+interval '7 days')",[shop2,'price-qa-'+shop2.slice(0,13),admin]);
 await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($3,$4,'CASHIER',true)",[shop2,admin,shop,cashier]);
 const evidence=(body=evidencePayload,shopId=shop,token=merchantToken)=>server.inject({method:'POST',url:'/api/shops/'+shopId+'/pharmacy/medicine-evidence',
  remoteAddress:'10.17.5.'+(++seq),headers:{...(token?{cookie:'ozzyl_session='+token}:{}),'x-ozzyl-client':'1'},payload:body});
 const lookupEvidence=(q,shopId=shop,token=merchantToken,external=false)=>server.inject({method:'GET',url:'/api/shops/'+shopId+'/pharmacy/medicines?q='+encodeURIComponent(q)+(external?'&external=1':''),
  remoteAddress:'10.17.6.'+(++seq),headers:{...(token?{cookie:'ozzyl_session='+token}:{}),'x-ozzyl-client':'1'}});
 const globalsBefore=(await db.query('SELECT count(*)::int n FROM medicine_reference_catalog')).rows[0].n;
 const miss=ok(await lookupEvidence('PrimaryQA'));assert.equal(miss.evidenceCaptureAvailable,true);assert.deepEqual(miss.shopEvidence,[]);
 const denied=await evidence(evidencePayload,shop,cashierToken);assert.equal(denied.statusCode,403);
 assert.equal((await evidence(evidencePayload,shop,null)).statusCode,403);
 assert.equal((await evidence(evidencePayload,shop2,merchantToken)).statusCode,403);
 assert.equal((await evidence({...evidencePayload,independentPrimaryEvidence:false})).statusCode,422);
 assert.equal((await evidence({...evidencePayload,priceBasis:null})).statusCode,422);
 assert.equal((await evidence({...evidencePayload,mrpMinor:'10000000001'})).statusCode,422);
 assert.equal((await evidence({...evidencePayload,source:'MEDEX'})).statusCode,422);
 assert.equal((await evidence({...evidencePayload,brandName:'Example',genericName:'Generic',manufacturer:'Company'})).statusCode,409);
 pass('single medicine primary evidence rejects unconfirmed, invalid and foreign inputs');
 const attempts=await Promise.all([evidence(),evidence()]);
 assert.deepEqual(attempts.map(r=>r.statusCode).sort(),[200,201],attempts.map(r=>r.body).join(' '));
 const a=attempts[0].json(),b=attempts[1].json();assert.equal(a.id,b.id);assert.equal(a.globalPublished,false);assert.equal(a.saleAllowed,false);assert.equal(a.sourceVerified,false);
 assert.equal((await evidence({...evidencePayload,mrpMinor:'1300'})).statusCode,409);
 const retained=ok(await lookupEvidence('PrimaryQA'));assert.equal(retained.medicines.length,0);assert.equal(retained.shopEvidence.length,1);
 assert.equal(retained.shopEvidence[0].mrpMinor,'1250');assert.equal(retained.shopEvidence[0].priceBasis,'PACK');assert.equal(retained.shopEvidence[0].source,'SHOP_EVIDENCE');
 assert.equal(retained.shopEvidence[0].sourceVerified,false);assert.equal(retained.fallbackStatus,'not_needed');
 assert.equal(ok(await lookupEvidence('Independent QA generic')).shopEvidence[0].id,a.id);
 assert.deepEqual(ok(await lookupEvidence('PrimaryQA',shop2,adminToken)).shopEvidence,[]);
 assert.equal((await db.query('SELECT count(*)::int n FROM medicine_reference_catalog')).rows[0].n,globalsBefore);
 const role=new pg.Client({connectionString:url('ozzyl_app',appPass)});await role.connect();
 try{
  await role.query('BEGIN');await role.query("SELECT set_config('app.shop_id',$1,true)",[shop2]);
  assert.equal((await role.query('SELECT count(*)::int n FROM shop_medicine_primary_evidence')).rows[0].n,0);
  await role.query('ROLLBACK');await role.query('BEGIN');await role.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  assert.equal((await role.query('SELECT count(*)::int n FROM shop_medicine_primary_evidence')).rows[0].n,1);
  await assert.rejects(role.query("UPDATE shop_medicine_primary_evidence SET mrp_minor=1"),e=>e.code==='42501');
  await role.query('ROLLBACK');
 }finally{await role.end();}
 pass('single-row concurrent replay, drift rejection, private lookup, no global publication and RLS');
 const revisionPayload={registrationNo:'QA-DAR-456',mrpMinor:'1450',priceBasis:'PACK',evidenceKind:'PACKAGE_LABEL',
 evidenceReference:'SYNTHETIC-PACK-02',independentPrimaryEvidence:true,expectedRevision:0,reason:'Updated printed price'};
 const revision=(payload=revisionPayload,shopId=shop,token=merchantToken)=>server.inject({method:'POST',
 url:'/api/shops/'+shopId+'/pharmacy/medicine-evidence/'+a.id+'/revisions',remoteAddress:'10.17.7.'+(++seq),
 headers:{...(token?{cookie:'ozzyl_session='+token}:{}),'x-ozzyl-client':'1'},payload});
 const revisionHistory=(shopId=shop,token=merchantToken)=>server.inject({method:'GET',
 url:'/api/shops/'+shopId+'/pharmacy/medicine-evidence/'+a.id+'/revisions',remoteAddress:'10.17.8.'+(++seq),
 headers:{...(token?{cookie:'ozzyl_session='+token}:{}),'x-ozzyl-client':'1'}});
 assert.equal(ok(await lookupEvidence('PrimaryQA')).shopEvidence[0].revisionNo,0);
 assert.equal((await revision(revisionPayload,shop,cashierToken)).statusCode,403);
 assert.equal((await revision(revisionPayload,shop2,adminToken)).statusCode,404);
 assert.equal((await revisionHistory(shop2,adminToken)).statusCode,404);
 assert.equal((await revision({...revisionPayload,priceBasis:null})).statusCode,422);
 const revs=await Promise.all([revision(),revision()]);
 assert.deepEqual(revs.map(x=>x.statusCode).sort(),[200,201],revs.map(x=>x.body).join(' '));
 assert.equal(revs[0].json().id,revs[1].json().id);
 assert.equal((await revision({...revisionPayload,mrpMinor:'1500'})).statusCode,409);
 const latest=ok(await lookupEvidence('PrimaryQA')).shopEvidence[0];
 assert.equal(latest.revisionNo,1);assert.equal(latest.mrpMinor,'1450');
 const audited=ok(await revisionHistory());assert.equal(audited.latestRevision,1);
 assert.equal(audited.original.mrp_minor,'1250');assert.equal(audited.revisions[0].mrp_minor,'1450');
 const clear=await revision({...revisionPayload,expectedRevision:1,mrpMinor:null,priceBasis:null,registrationNo:null,reason:'Unknown printed price'});
 assert.equal(clear.statusCode,201,clear.body);
 assert.equal(ok(await lookupEvidence('PrimaryQA')).shopEvidence[0].mrpMinor,null);
 assert.equal(ok(await revision()).revisionNo,1);
 assert.equal(ok(await lookupEvidence('PrimaryQA')).shopEvidence[0].revisionNo,2);
 assert.equal(ok(await revisionHistory()).original.mrp_minor,'1250');
 pass('private revision history, replay, stale conflict and shop isolation');

 const beforeFlag=process.env.OZZYL_MEDEX_FALLBACK_ALLOWED,realFetch=globalThis.fetch;let externalCalls=0;
 try{
  delete process.env.OZZYL_MEDEX_FALLBACK_ALLOWED;
  assert.equal(ok(await lookupEvidence('MissingPrimaryQA',shop,merchantToken,true)).fallbackStatus,'disabled');
  globalThis.fetch=async(input,init)=>{assert.equal(new URL(String(input)).hostname,'medex.com.bd');assert.equal(init?.redirect,'error');externalCalls++;
   return new Response('<html></html>',{status:200,headers:{'content-type':'text/html'}});};
  process.env.OZZYL_MEDEX_FALLBACK_ALLOWED='true';
  assert.equal(ok(await lookupEvidence('PrimaryQA',shop,merchantToken,true)).fallbackStatus,'not_needed');
  assert.equal(ok(await lookupEvidence('Example',shop,merchantToken,true)).fallbackStatus,'not_needed');
  assert.equal(ok(await lookupEvidence('MissingPrimaryQA')).fallbackStatus,'available');assert.equal(externalCalls,0);
  assert.equal(ok(await lookupEvidence('MissingPrimaryQA',shop,merchantToken,true)).fallbackStatus,'searched');assert.equal(externalCalls,1);
 }finally{globalThis.fetch=realFetch;if(beforeFlag===undefined)delete process.env.OZZYL_MEDEX_FALLBACK_ALLOWED;else process.env.OZZYL_MEDEX_FALLBACK_ALLOWED=beforeFlag;}
 pass('local and private evidence always precede explicitly authorized external lookup');

 const file=csv(row('101','1200'),row('102','800'));
 assert.equal((await send('preview',{csv:file},null)).statusCode,401);
 assert.equal((await send('preview',{csv:file},merchantToken)).statusCode,403);
 pass('anonymous and ordinary account denied');
 const preview=ok(await send('preview',{csv:file}));
 assert.equal(preview.publishable,true);assert.equal(preview.counts.PRICE_CHANGED,1);
 const make=(p,file)=>({csv:file,publicationId:randomUUID(),inputSha:p.input_sha256,previewSha:p.preview_digest,evidenceReference:'Synthetic authorized company list',expected:p.results.map(r=>({source:r.source,source_key:r.source_key,previous_mrp_minor:r.previous_mrp_minor}))});
 const approval=make(preview,file);
 assert.equal((await send('publish',{...approval,previewSha:'0'.repeat(64)})).statusCode,422);
 const receipt=ok(await send('publish',approval));assert.equal(receipt.changedCount,2);assert.equal(receipt.replayed,false);
 assert.equal(ok(await send('publish',approval)).replayed,true);
 assert.equal((await send('publish',{...approval,evidenceReference:'Different approved company list'})).statusCode,409);
 const prices=(await db.query("SELECT source_key,mrp_minor::text price,source_verified FROM medicine_reference_catalog WHERE source_key IN ('101','102') ORDER BY source_key")).rows;
 assert.deepEqual(prices,[{source_key:'101',price:'1200',source_verified:true},{source_key:'102',price:'800',source_verified:false}]);
 assert.equal((await db.query('SELECT count(*)::int n FROM medicine_reference_price_revisions')).rows[0].n,2);
 pass('approved exact CSV, history, replay and source verification preserved');
 const staleFile=csv(row('101','1300'),row('102','900'));
 const stale=make(ok(await send('preview',{csv:staleFile})),staleFile);
 const newerFile=csv(row('101','1400'));
 ok(await send('publish',make(ok(await send('preview',{csv:newerFile})),newerFile)));
 assert.equal((await send('publish',stale)).statusCode,409);
 assert.equal((await db.query("SELECT mrp_minor::text p FROM medicine_reference_catalog WHERE source_key='102'")).rows[0].p,'800');
 pass('stale multi-row request rejected atomically');
 const invalid=ok(await send('preview',{csv:csv(row('101','1300','20 tablets'),row('999','800'))}));
 assert.equal(invalid.publishable,false);assert.equal(invalid.counts.IDENTITY_CHANGED,1);assert.equal(invalid.counts.UNKNOWN_REFERENCE,1);
 pass('identity drift and unknown reference blocked');
 const read=await db.query(`SELECT has_table_privilege('ozzyl_app','medicine_reference_catalog','SELECT') app_read,
 has_table_privilege('ozzyl_app','medicine_reference_catalog','UPDATE') app_write,
 has_table_privilege('price_control_qa','medicine_reference_catalog','UPDATE') control_write,
 has_function_privilege('ozzyl_app','platform_publish_medicine_prices(uuid,text,uuid,text,text,text,jsonb)','EXECUTE') app_exec,
 has_function_privilege('price_control_qa','platform_publish_medicine_prices(uuid,text,uuid,text,text,text,jsonb)','EXECUTE') control_exec`);
 assert.deepEqual(read.rows[0],{app_read:true,app_write:false,control_write:false,app_exec:false,control_exec:true});
 for(const table of ['medicine_reference_catalog','medicine_reference_price_publications','medicine_reference_price_revisions']){
  assert.equal((await db.query('SELECT relforcerowsecurity f FROM pg_class WHERE oid=$1::regclass',[table])).rows[0].f,true);
 }
 pass('least privilege and FORCE RLS');
 const getHistory=(query='',token=adminToken)=>server.inject({method:'GET',url:'/api/platform/medicine-prices/history'+query,remoteAddress:'10.17.3.'+(++seq),
 headers:{...(token?{cookie:'ozzyl_session='+token}:{}),'x-ozzyl-client':'1'}});
 assert.equal((await getHistory('',merchantToken)).statusCode,403);
 const audit=ok(await getHistory());assert.equal(audit.total,2);
 assert.ok(audit.items.some(p=>p.id===approval.publicationId&&p.changed_count===2));
 const revisions=ok(await getHistory('?publicationId='+approval.publicationId));
 assert.equal(revisions.total,2);
 assert.deepEqual(revisions.items.map(r=>[r.source_key,r.previous_mrp_minor,r.new_mrp_minor]).sort(),[['101','1000','1200'],['102',null,'800']]);
 assert.equal((await getHistory('?limit=101')).statusCode,422);
 pass('admin-only publication history and exact immutable old/new price readback');

 await db.query('UPDATE platform_admins SET enabled=false WHERE user_id=$1',[admin]);
 assert.equal((await send('publish',approval)).statusCode,403);
 const direct=new pg.Client({connectionString:url('price_control_qa',controlPass)});await direct.connect();
 try{await assert.rejects(direct.query('SELECT * FROM platform_medicine_price_preview_rows($1,$2,$3)',[admin,createHash('sha256').update(adminToken).digest('hex'),JSON.stringify([{source:'HMS',source_key:'101'}])]),e=>e.code==='42501');}finally{await direct.end();}
 pass('revoked admin rejected at HTTP and SQL boundary');
 // Real HTTP route with synthetic DGDA response. No network or production writes.
 const dgdaRow=(await db.query("INSERT INTO medicine_reference_catalog(source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,source_dataset_version,source_dataset_sha256,source_dataset_row) VALUES('BDMEDDATA',$1,'Marvelous-FE','QA generic','QA strength','Tablet','QA manufacturer',5,$2,1) RETURNING id",['identity-sha256:'+'c'.repeat(64),'d'.repeat(64)])).rows[0].id;
 const dgdaCode='353-0026-039--marvelous-fe';
 const globalBefore=(await db.query("SELECT to_jsonb(c) AS row FROM medicine_reference_catalog c WHERE id=$1",[dgdaRow])).rows[0];
 const dgdaRequest=(body={medicineId:dgdaRow,code:dgdaCode},shopId=shop,token=merchantToken)=>server.inject({method:'POST',url:'/api/shops/'+shopId+'/pharmacy/medicines/dgda-review',remoteAddress:'10.18.1.'+(++seq),headers:{...(token?{cookie:'ozzyl_session='+token}:{}),'x-ozzyl-client':'1'},payload:body});
 const savedFetch=globalThis.fetch;let dgdaCalls=0,unavailable=false;
 try{
  globalThis.fetch=async(url,options)=>{dgdaCalls++;const u=new URL(url);assert.equal(u.hostname,'tr.ocl.dghs.gov.bd');assert.equal(u.searchParams.get('code'),dgdaCode);assert.equal(options.method,'GET');assert.equal(u.searchParams.size,2);
   if(unavailable)return new Response('Unavailable',{status:503});
   return new Response(JSON.stringify({resourceType:'Parameters',parameter:[{name:'name',valueString:'DGDA Registered Drug Products'},{name:'version',valueString:'v2.0.0'},{name:'display',valueString:'Marvelous-FE'}]}),{headers:{'content-type':'application/json'}})};
  assert.equal((await dgdaRequest(undefined,shop,null)).statusCode,403);
  assert.equal((await dgdaRequest(undefined,shop,cashierToken)).statusCode,403);
  assert.equal((await dgdaRequest(undefined,shop2,merchantToken)).statusCode,403);
  assert.equal((await dgdaRequest({medicineId:dgdaRow,code:'353-0026-039'})).statusCode,422);
  assert.equal((await dgdaRequest({medicineId:dgdaRow,code:dgdaCode,brand:'injected'})).statusCode,422);
  assert.equal((await dgdaRequest({medicineId:randomUUID(),code:dgdaCode})).statusCode,404);assert.equal(dgdaCalls,0);
  const match=ok(await dgdaRequest());assert.equal(match.tradeNameMatch,true);assert.equal(match.registrationWriteAllowed,false);assert.equal(match.currentRegistrationVerified,false);assert.equal(match.dispensingAllowed,false);assert.equal(dgdaCalls,1);
  unavailable=true;assert.equal((await dgdaRequest()).statusCode,503);
  assert.deepEqual((await db.query("SELECT to_jsonb(c) AS row FROM medicine_reference_catalog c WHERE id=$1",[dgdaRow])).rows[0],globalBefore);
 }finally{globalThis.fetch=savedFetch}
 pass('DGDA review HTTP owner authorization, validated row, explicit lookup, no writes and unavailable handling');
 assert.equal(passed,18,'OPS04_EXPECTED_HTTP_TEST_COUNT');
 console.log('CANONICAL_PRICE_HTTP_QA '+passed+'/18 PASS');
}finally{
 await server?.close().catch(()=>{});await database?.pool.end().catch(()=>{});await controlDb?.closeAuthControlPoolForLocalQa().catch(()=>{});
 await db?.end().catch(()=>{});if(started)run('rm','-f',name);
}
