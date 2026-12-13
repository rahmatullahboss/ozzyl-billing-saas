/** OPS-04 canonical PG18 rehearsal; never accepts an external database target. */
import './require-local-qa-host.mjs';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {importBdmeddataMissing} from '../src/pharmacy/bdmeddata-missing-import.mjs';
import {parseBdmeddataCandidates} from '../src/pharmacy/bdmeddata-admission.mjs';
if(process.env.NODE_ENV!=='test')throw Error('ISOLATED_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','DEALER_DATABASE_URL'])if(process.env[k])throw Error('EXTERNAL_DB_TARGET_FORBIDDEN_'+k);
const file=process.argv[2];
const metadata=process.argv[3];
if(!file||process.argv.length>4)throw Error('Provide the verified v5-candidates.ndjson file and optional v5 metadata');
const bytes=await readFile(file);
assert.equal(createHash('sha256').update(bytes).digest('hex'),'9bc8ba4d13be34d880ac9627a10c3500510bbec8397d76d418f0a3dd0661f89f');
const rows=parseBdmeddataCandidates(bytes);
assert.equal(rows.length,32777);
assert.equal(new Set(rows.map(r=>r.source_key)).size,rows.length);
for(const r of rows){
 assert.equal(r.source,'BDMEDDATA');assert.equal(r.source_version,5);
 assert.equal(r.registration_no,null);assert.equal(r.pack_size,null);assert.equal(r.mrp_minor,null);assert.equal(r.source_verified,false);
 assert.equal(r.dispensing_enabled,false);
 assert.equal(r.source_sha256,'56b8116e0de1ad9d313b8e3dad4404bae95a0d0122deb499a7b809b4cd99ba46');
}
const name='bdmeddata-canonical-qa-'+randomUUID().slice(0,12);
const random=()=>randomBytes(24).toString('hex');
const rootPass=random(),appPass=random(),controlPass=random();
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
let started=false,db,appDb,passed=0;
const pass=s=>{console.log('PASS '+s);passed++};
async function importMissing(input){
 const preview=await importBdmeddataMissing(db,input);
 await assert.rejects(importBdmeddataMissing(db,input,{apply:true,expectedPreview:'0'.repeat(64)}),/BDMEDDATA_PREVIEW_CHANGED/);
 return (await importBdmeddataMissing(db,input,{apply:true,expectedPreview:preview.previewSha})).counts;
}
try{
 docker('run','-d','--pull=never','--name',name,'-e','POSTGRES_PASSWORD='+rootPass,'-e','POSTGRES_DB=bdmeddata_qa','-p','127.0.0.1::5432','postgres:18');started=true;
 const port=Number(docker('port',name,'5432/tcp').match(/^127\.0\.0\.1:(\d+)$/)?.[1]);assert.ok(port);
 const url=(u,p)=>'postgres://'+u+':'+p+'@127.0.0.1:'+port+'/bdmeddata_qa';
 for(let i=0;i<120;i++){
  const c=new pg.Client({connectionString:url('postgres',rootPass),connectionTimeoutMillis:1000});
  try{await c.connect();db=c;break}catch{await c.end().catch(()=>{});await new Promise(r=>setTimeout(r,400))}
 }
 assert.ok(db);assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{DATABASE_OWNER_URL:url('postgres',rootPass),DATABASE_URL:url('ozzyl_app',appPass),DATABASE_APP_PASSWORD:appPass,AUTH_CONTROL_DATABASE_URL:url('bdmeddata_control_qa',controlPass),AUTH062_LOCAL_ONLY:'YES'});
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 await migrate();
 const history=(await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 await migrate();assert.equal(history.length,MIGRATION_FILES.length);
 assert.deepEqual((await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,history);
 pass('canonical migrations and exact replay '+history.length+'/'+history.length);
 const sample=rows[0];
 const old=(await db.query(`INSERT INTO public.medicine_reference_catalog(source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor,source_verified)
 VALUES('HMS','bdmeddata-qa-existing',$1,$2,$3,$4,$5,'QA pack',12345,true) RETURNING id`,[sample.brand_name,sample.generic_name,sample.strength,sample.dosage_form,sample.manufacturer])).rows[0].id;
 let first;
 if(metadata){
  const cli=(mode,hash,env={})=>spawnSync(process.execPath,['scripts/import-bdmeddata-v5-owner-cc0.mjs',file,metadata,mode,...(hash?[hash]:[])],{env:{...process.env,OZZYL_BDMEDDATA_CC0_OWNER_APPROVED:'yes',OZZYL_BDMEDDATA_CC0_OWNER_DECISION:'OPS04_OWNER_CC0_V5_REFERENCE_20261213',...env},encoding:'utf8',timeout:90000});
  const blocked=cli('--apply','0'.repeat(64),{OZZYL_BDMEDDATA_CC0_OWNER_APPROVED:'no'});assert.notEqual(blocked.status,0);assert.match(blocked.stderr,/OWNER_DECISION_REQUIRED/);
  const preview=cli('--preview');assert.equal(preview.status,0,preview.stderr);const proof=JSON.parse(preview.stdout);
  assert.equal(proof.admission.basis,'PUBLISHED_CC0_OWNER_ADOPTION');assert.equal(proof.admission.independentReview,false);assert.equal(proof.applied,false);
  const stale=cli('--apply','0'.repeat(64));assert.notEqual(stale.status,0);assert.match(stale.stderr,/PREVIEW_CHANGED/);
  assert.equal((await db.query("SELECT count(*)::int n FROM medicine_reference_catalog WHERE source='BDMEDDATA'")).rows[0].n,0);
  const applied=cli('--apply',proof.previewSha);assert.equal(applied.status,0,applied.stderr);const receipt=JSON.parse(applied.stdout);
  assert.equal(receipt.applied,true);first=receipt.counts;
  pass('owner-adopted exact CC0 v5 CLI validates metadata, preview and explicit decision');
 }else first=await importMissing(rows);
 assert.ok(first.insert>0);assert.ok(first.cross_source_hold>=1);
 pass('actual official v5 missing-only import '+JSON.stringify(first));
 const replay=await importMissing(rows);assert.equal(replay.insert??0,0);assert.equal(replay.existing,first.insert);
 pass('exact replay no inserts '+JSON.stringify(replay));
 const preserved=(await db.query('SELECT mrp_minor::text,source_verified FROM public.medicine_reference_catalog WHERE id=$1',[old])).rows[0];
 assert.deepEqual(preserved,{mrp_minor:'12345',source_verified:true});
 const state=(await db.query(`SELECT count(*)::int AS n,count(*) FILTER(WHERE mrp_minor IS NOT NULL OR pack_size IS NOT NULL OR registration_no IS NOT NULL OR source_verified)::int AS unsafe FROM public.medicine_reference_catalog WHERE source='BDMEDDATA'`)).rows[0];
 assert.deepEqual(state,{n:first.insert,unsafe:0});
 pass('existing price unchanged and no false registry/MRP/pack');
 const selected=(await db.query("SELECT id,source_key,brand_name FROM public.medicine_reference_catalog WHERE source='BDMEDDATA' ORDER BY source_key LIMIT 1")).rows[0];
 const changed={...rows.find(r=>r.source_key===selected.source_key),brand_name:'Synthetic drift'};
 await assert.rejects(importMissing([changed]),/BDMEDDATA_IDENTITY_DRIFT/);
 assert.equal((await db.query('SELECT brand_name FROM public.medicine_reference_catalog WHERE id=$1',[selected.id])).rows[0].brand_name,selected.brand_name);
 pass('changed identity rejects atomically');
 for(const clause of ['mrp_minor=100','registration_no=\'QA-FALSE-DAR\'','source_verified=true','pack_size=\'QA pack\'','source_dataset_row=NULL']){
  await assert.rejects(db.query('UPDATE public.medicine_reference_catalog SET '+clause+' WHERE id=$1',[selected.id]),e=>e.code==='23514');
 }
 pass('canonical DB denies unsupported price/registration/pack/lineage');
 appDb=new pg.Client({connectionString:url('ozzyl_app',appPass)});await appDb.connect();
 const prefix=selected.brand_name.toLowerCase().replace(/[\\%_]/g,ch=>'\\'+ch);
 const found=await appDb.query("SELECT source,source_key FROM public.medicine_reference_catalog WHERE lower(brand_name) LIKE $1 || '%' ESCAPE '\\' OR lower(generic_name) LIKE $1 || '%' ESCAPE '\\' ORDER BY brand_name,id LIMIT 25",[prefix]);
 assert.ok(found.rows.some(r=>r.source==='BDMEDDATA'));
 await assert.rejects(appDb.query('UPDATE public.medicine_reference_catalog SET source_verified=true WHERE id=$1',[selected.id]),e=>e.code==='42501');
 pass('restricted app search works; app writer denied');
 console.log('BDMEDDATA_CANONICAL_QA '+passed+'/'+passed+' PASS');
}finally{
 await appDb?.end().catch(()=>{});await db?.end().catch(()=>{});
 if(started)docker('rm','-f','-v',name);
}
