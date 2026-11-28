/**
 * Original canonical 72 -> 87 migration acceptance on fresh DISPOSABLE PG18.
 * Full 72 already-applied filename/SHA identities are pinned to the actual
 * canonical read-only snapshot. Uses the UNMODIFIED original migrate.ts, only
 * swapping an isolated staging manifest from 72 to 87. No production DB.
 *
 * A00_72_TO_87_DISPOSABLE_QA=YES NODE_ENV=test node --import tsx scripts/a00-v1-72-to-87-pg18-qa.mjs --sha=<exact-40-hex>
 */
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,
 symlinkSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import pg from 'pg';

assert.equal(process.env.A00_72_TO_87_DISPOSABLE_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT',
 'PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[key],'Existing database environment is forbidden: '+key);
const root=resolve(new URL('..',import.meta.url).pathname);
const sha=process.argv[2]?.match(/^--sha=([0-9a-f]{40})$/)?.[1];
assert.equal(process.argv.length,3,'Explicit exact source --sha required');
assert.ok(sha,'Invalid exact source SHA');
function cmd(bin,args,{cwd=root,env=process.env,timeout=30000}={}){
 const r=spawnSync(bin,args,{cwd,env,encoding:'utf8',timeout,maxBuffer:3*1024*1024});
 return {status:r.status,error:r.error,stdout:String(r.stdout??''),stderr:String(r.stderr??'')};
}
function ok(bin,args,options){
 const r=cmd(bin,args,options);
 if(r.status!==0||r.error)
  throw Error('DISPOSABLE_QA_COMMAND_FAILED '+bin+': '+r.stderr.slice(-1400));
 return r.stdout.trim();
}
assert.equal(ok('git',['rev-parse','HEAD']),sha,'Source SHA mismatch');
assert.equal(ok('git',['status','--porcelain','--untracked-files=normal']),'','QA source must be clean');
const review=JSON.parse(readFileSync(join(root,'docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json')));
const historical=JSON.parse(readFileSync(join(root,'docs/coordination/tasks/AGENT6-RAW-CANONICAL-LEDGER-OWNER-REQUIRED.json')));
assert.equal(review.registered.length,87);
assert.equal(review.forward.length,144);
assert.equal(review.productionSqlAuthorized,false);
assert.equal(review.decision,'ADMISSION_HOLD');
assert.equal(historical.rows.length,72);
assert.equal(historical.installationId,'canonical_billing_compose');
const files=review.registered.map(x=>x.filename);
const expected72=new Map(historical.rows.map(x=>[x.filename,x.checksum]));
assert.equal(expected72.size,72);
for(const [i,item] of review.registered.entries()){
 const actual=createHash('sha256').update(readFileSync(join(root,item.path))).digest('hex');
 assert.equal(actual,item.sha256,'Source SHA drift '+item.filename);
 if(i<72)assert.equal(expected72.get(item.filename),item.sha256,
  'Original live 72 checksum differs from immutable canonical source');
 else assert.ok(!expected72.has(item.filename),'New candidate already in observed 72');
}
const sourceManifest=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
const pattern=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
assert.equal((sourceManifest.match(pattern)||[]).length,1);
const work=mkdtempSync(join(tmpdir(),'ozzyl-a00-72to87-'));
const runtime=join(work,'runtime');
const db='v1qa',container='ozzyl-a00-72to87-'+randomBytes(6).toString('hex');
let containerStarted=false,port=0;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const url=()=> 'postgresql://postgres@127.0.0.1:'+port+'/'+db;
function setManifest(length){
 assert.ok(length===72||length===87);
 writeFileSync(join(runtime,'src/migration-manifest.ts'),
  sourceManifest.replace(pattern,'export const MIGRATION_FILES='+JSON.stringify(files.slice(0,length),null,1)+' as const;'));
}
function migrate(){
 const r=cmd(process.execPath,['--import','tsx','src/migrate.ts'],{
  cwd:runtime,timeout:95000,
  env:{...process.env,NODE_ENV:'test',DATABASE_URL:url(),DATABASE_OWNER_URL:url(),DATABASE_APP_PASSWORD:'qa-disposable-only'}});
 const receipt=r.stdout.split('\n').find(x=>x.includes('"status":"MIGRATION_PASS"'));
 return {code:r.status,receipt:receipt?JSON.parse(receipt):null,
  failure:(r.stderr||r.stdout).slice(-1700)};
}
async function dbQuery(sql,params=[]){
 const client=new pg.Client({connectionString:url(),connectionTimeoutMillis:4000});
 await client.connect();
 try{return (await client.query(sql,params)).rows}finally{await client.end()}
}
async function checkRaw(count){
 const rows=await dbQuery('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.equal(rows.length,count);
 for(const row of rows)assert.equal(
  review.registered.find(x=>x.filename===row.filename)?.sha256,row.checksum,
  'Migration checksum drift '+row.filename);
 return rows;
}
try{
 mkdirSync(join(runtime,'src'),{recursive:true});
 mkdirSync(join(runtime,'sql'),{recursive:true});
 writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
 symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
 for(const source of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',source),join(runtime,'src',source));
 for(const filename of files)copyFileSync(join(root,'sql',filename),join(runtime,'sql',filename));
 const listener=createServer();
 await new Promise((resolve,reject)=>{
  listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);
 });
 port=listener.address().port;
 await new Promise((resolve,reject)=>listener.close(e=>e?reject(e):resolve()));
 ok('docker',['run','-d','--rm','--pull=never','--name',container,
  '--label','ozzyl.qa=a00-72to87',
  '--publish','127.0.0.1:'+port+':5432',
  '--tmpfs','/var/lib/postgresql:rw,size=512m',
  '-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_DB='+db,
  'postgres:18-alpine']);
 containerStarted=true;
 assert.equal(ok('docker',['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]),'a00-72to87');
 let connected=false;
 for(let i=0;i<95;i++){
  try{const row=(await dbQuery("SELECT current_database() db,current_setting('server_version_num')::int v"))[0];
   if(row.db===db&&Math.floor(row.v/10000)===18){connected=true;break}}
  catch{}
  await sleep(160);
 }
 assert.ok(connected,'Disposable PG18 did not start');
 await dbQuery('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 setManifest(72);
 const original=migrate();
 assert.equal(original.code,0,'72 original migration failed '+original.failure);
 assert.deepEqual({applied:original.receipt.applied,skipped:original.receipt.skipped,
  total:original.receipt.ledgerEntries},{applied:72,skipped:0,total:72});
 const before=await checkRaw(72);
 for(const r of before)assert.equal(expected72.get(r.filename),r.checksum);
 console.log('A00_72_TO_87_ORIGINAL_72_PASS');
 // Prove the current source can still serve the 72-migration canonical
 // baseline before any upgrade. Synthetic-only, in-process Fastify.inject.
 Object.assign(process.env,{
  DATABASE_URL:'postgresql://ozzyl_app:qa-disposable-only@127.0.0.1:'+port+'/'+db,
  DATABASE_OWNER_URL:url(),
  OZZYL_G16_RUNTIME_ENABLED:'false',OZZYL_G12_HOLD_ENABLED:'false',
  OZZYL_G13_EVIDENCE_ENABLED:'0',OZZYL_POS_SMS_ADMIN_API_ENABLED:'false',
  OZZYL_ELECTRONICS_SERIAL_ENABLED:'0',OZZYL_SMART_PACK_ENABLED:'false',
  ENABLE_G07_CYCLE_COUNT:'false',ENABLE_G08_PRODUCT_VARIANTS:'false'
 });
 let service;
 try{
  const {buildApp}=await import('../src/app.js');
  service=await buildApp();
  await service.ready();
  const health=await service.inject({method:'GET',url:'/api/health'});
  assert.equal(health.statusCode,200,health.body);
  assert.equal(health.json().service,'ozzyl-billing');
  const ready=await service.inject({method:'GET',url:'/api/ready'});
  assert.equal(ready.statusCode,200,ready.body);
  assert.equal(ready.json().ok,true);
  const config=await service.inject({method:'GET',url:'/api/public-config'});
  assert.equal(config.statusCode,200,config.body);
  assert.ok(config.json().trialDays>0);
  console.log('A00_72_SCHEMA_CURRENT_APP_READONLY_BOOT_PASS');
 }finally{
  if(service)await service.close();
  const {pool}=await import('../src/db.js');
  await pool.end();
 }
 setManifest(87);
 const final=join(runtime,'sql',files[86]);
 const originalLast=readFileSync(final);
 writeFileSync(final,Buffer.concat([originalLast,Buffer.from('\nSELECT 1/0;\n')]));
 const denied=migrate();
 assert.notEqual(denied.code,0,'Tampered 101 migration unexpectedly succeeded');
 assert.match(denied.failure,/division by zero|MIGRATION/i,'DDL fault not authenticated');
 const rolled=await checkRaw(72);
 assert.deepEqual(rolled,before,'Failed transaction altered original 72 ledger');
 const pending=(await dbQuery("SELECT to_regclass('public.product_selling_units') IS NULL AS missing"))[0];
 assert.equal(pending.missing,true,'087 schema leaked from failed 101');
 console.log('A00_72_TO_87_ATOMIC_ROLLBACK_15_PASS');
 writeFileSync(final,originalLast);
 const upgraded=migrate();
 assert.equal(upgraded.code,0,'Real 72->87 upgrade failed '+upgraded.failure);
 assert.deepEqual({applied:upgraded.receipt.applied,skipped:upgraded.receipt.skipped,
  total:upgraded.receipt.ledgerEntries},{applied:15,skipped:72,total:87});
 const all=await checkRaw(87);
 assert.deepEqual(all.filter(x=>expected72.has(x.filename)),before);
 const replay=migrate();
 assert.equal(replay.code,0,'Idempotent 87 replay failed '+replay.failure);
 assert.deepEqual({applied:replay.receipt.applied,skipped:replay.receipt.skipped,
  total:replay.receipt.ledgerEntries},{applied:0,skipped:87,total:87});
 await dbQuery("UPDATE schema_migrations SET checksum=repeat('0',64) WHERE filename='001_init.sql'");
 const invalid=migrate();
 assert.notEqual(invalid.code,0,'Historical checksum drift was not rejected');
 assert.match(invalid.failure,/MIGRATION_CHECKSUM_MISMATCH/);
 assert.equal((await dbQuery('SELECT count(*)::int n FROM schema_migrations'))[0].n,87);
 await dbQuery('UPDATE schema_migrations SET checksum=$1 WHERE filename=$2',
  [review.registered[0].sha256,'001_init.sql']);
 assert.equal(migrate().receipt?.applied,0);
 console.log('A00_72_TO_87_CHECKSUM_FENCE_REPLAY_PASS');
 assert.equal(ok('git',['rev-parse','HEAD']),sha);
 assert.equal(ok('git',['status','--porcelain','--untracked-files=normal']),'');
 console.log('A00_72_TO_87_DISPOSABLE_PG18_PASS '+JSON.stringify({
  sha,originalApplied:72,upgradeApplied:15,finalLedger:87,
  historicalHashesUnchanged:true,atomicFailureRollback:true,
  strictChecksumFence:true,exactReplay:true,
  unadmittedForwardProposals:144,productionSqlAuthorized:false,
  customerDatabaseTouched:false}));
}catch(e){
 process.exitCode=1;console.error('A00_72_TO_87_DISPOSABLE_PG18_FAIL '+String(e).slice(0,4200));
}finally{
 if(containerStarted){
  try{
   assert.equal(ok('docker',['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]),'a00-72to87');
   ok('docker',['rm','-f','-v',container]);
   console.log('A00_72_TO_87_QA_CONTAINER_REMOVED');
  }catch(e){console.error('A00_72_TO_87_QA_CLEANUP_FAILED '+String(e).slice(0,900));process.exitCode=1}
 }
 rmSync(work,{recursive:true,force:true});
}
