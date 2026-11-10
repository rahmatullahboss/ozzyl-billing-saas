/** CP84 — POSNEXT 039 -> immutable Dealer 040–053 + RI-07 054 + RI-05 055.
 * Local disposable PG18 migration, historical restore, RLS and Fastify acceptance.
 * This is an isolated, disposable Docker QA gate, not production migration.
 *
 * Usage:
 * env -u CI -u GITHUB_ACTIONS -u NODE_ENV \
 *  CP84_PG_QA_LOCAL_ONLY=YES CP84_EXPECTED_SHA=<exact HEAD> \
 *  node --import tsx scripts/cp84-combined-ri57-pg18-qa.mjs
 */
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile,readdir} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {MIGRATION_FILES,assertMigrationNamespaceCompatible,
  findMigrationNamespaceCollisions,MigrationHistoryError}
 from '../src/migration-manifest.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const pinnedMain='52a31637ff9aed4b4974c60ca84c8d6ada86f81d';
const dealerSource='42aa7e61e1778aea7f5172ad49c5e5adf4a8c891';
const container='ozzyl-cp84-combined-ri57-pg18-qa-20261110';
const label='ozzyl.qa=cp84-combined-disposable';
const expected=process.env.CP84_EXPECTED_SHA??'';
const panic=(message)=>{throw new Error('[CP84 PG18] '+message)};
function proc(exe,args,{env=process.env,timeout=30000,raw=false}={}){
 const r=spawnSync(exe,args,{cwd:root,env,encoding:'utf8',timeout,maxBuffer:12*1024*1024});
 if(r.error||r.status!==0)panic(exe+' '+args[0]+' FAILED: '+(r.stderr??r.error?.message??'').slice(-700));
 return raw?r.stdout:r.stdout.trim();
}
const digest=s=>createHash('sha256').update(s).digest('hex');
if(process.env.CP84_PG_QA_LOCAL_ONLY!=='YES'||
 process.env.CI||process.env.GITHUB_ACTIONS||process.env.NODE_ENV==='production')
 panic('local-only opt-in required; CI/production prohibited');
if(!/^[a-f0-9]{40}$/.test(expected)||proc('git',['rev-parse','HEAD'])!==expected)
 panic('exact reviewed SHA mismatch');
const nonGeneratedDirty=proc('git',['status','--porcelain'],{raw:true})
 .split('\n').filter(Boolean).filter(row=>{
   // Standalone browser suites overwrite screenshots / generate diagnostics.
   // These are NON-SOURCE artifacts. Any code/SQL/script change aborts QA.
   const name=row.slice(3);
   return !/^docs\/visual-evidence\//.test(name)&&
     !/^docs\/retail-intelligence-20261109\/a00-ri57-batches\//.test(name)&&
     !/^test-results\//.test(name)&&name!=='node_modules/';
 });
if(nonGeneratedDirty.length)panic('non-generated source dirty: '+nonGeneratedDirty.join(', '));
for(const dir of [root,join(root,'web')]){
 for(const file of await readdir(dir)){
   if(file!=='.env.example'&&(file==='.env'||file.startsWith('.env.')))
     panic('dotenv files forbidden for isolated CP84 QA');
 }
}
for(const sha of [pinnedMain,dealerSource]){
 if(proc('git',['cat-file','-t',sha])!=='commit')
   panic('pinned git object not available locally '+sha);
}
function readGitText(sha,path){
 return proc('git',['show',sha+':'+path],{raw:true});
}
function manifestAt(sha){
 const text=readGitText(sha,'src/migration-manifest.ts');
 const x=/export const MIGRATION_FILES=\[([\s\S]+?)\]\s*as const/.exec(text);
 if(!x)panic('missing pinned source manifest '+sha);
 return [...x[1].matchAll(/'([0-9]{3}_[a-z0-9_]+\.sql)'/g)].map(m=>m[1]);
}
const retail=manifestAt(pinnedMain);
const dealer=manifestAt(dealerSource);
assert.equal(retail.length,35);
assert.equal(dealer.length,41);
assert.equal(MIGRATION_FILES.length,51);
assert.deepEqual(MIGRATION_FILES.slice(0,35),retail);
const dealerTail=dealer.slice(27);
assert.equal(dealerTail.length,14);
const renamed=dealerTail.map((file,i)=>
 String(i+40).padStart(3,'0')+'_'+file.slice(4));
assert.deepEqual(MIGRATION_FILES.slice(35,49),renamed);
assert.deepEqual(MIGRATION_FILES.slice(49),[
  '054_marketing_consent_events.sql','055_cogs_evidence_sidecar.sql']);
assert.deepEqual(findMigrationNamespaceCollisions(MIGRATION_FILES,[]),[]);
assert.deepEqual(findMigrationNamespaceCollisions(MIGRATION_FILES,dealer)
 .map(x=>x.version),Array.from({length:14},(_,i)=>i+32));
assert.throws(()=>assertMigrationNamespaceCompatible(MIGRATION_FILES,dealer),
 err=>err instanceof MigrationHistoryError&&
   err.reason==='MIGRATION_NAMESPACE_CONFLICT');
assert.doesNotThrow(()=>assertMigrationNamespaceCompatible(MIGRATION_FILES,retail));
const mergedSQL=new Map(await Promise.all(MIGRATION_FILES.map(async file=>
 [file,await readFile(join(root,'sql',file),'utf8')])));
const originalDealerSQL=new Map(dealer.map(file=>[
 file,readGitText(dealerSource,'sql/'+file)
]));
for(let i=0;i<retail.length;i++){
 assert.equal(digest(mergedSQL.get(retail[i])),
   digest(readGitText(pinnedMain,'sql/'+retail[i])),
   'POSNEXT applied migration was modified: '+retail[i]);
}
for(let i=0;i<renamed.length;i++){
 assert.equal(digest(mergedSQL.get(renamed[i])),
   digest(originalDealerSQL.get(dealerTail[i])),
   'Dealer copy changed its SQL bytes: '+renamed[i]);
}
const password=randomBytes(24).toString('hex');
const appPassword=randomBytes(24).toString('hex');
let created=false,port=0,passCount=0;
const clients=[];
function pass(message){passCount++;console.log('[CP84 PG18] PASS '+message);}
function docker(args){return proc('docker',args,{timeout:35000});}
async function connect(db,user='postgres',secret=password){
 const client=new pg.Client({
   host:'127.0.0.1',port,database:db,user,password:secret,
   ssl:false,connectionTimeoutMillis:2500
 });
 await client.connect();clients.push(client);return client;
}
function migrator(db){
 const e={
   PATH:process.env.PATH??'',HOME:process.env.HOME??'/tmp',
   TMPDIR:process.env.TMPDIR??'/tmp',NODE_ENV:'test',
   APP_ORIGIN:'http://127.0.0.1:5180',
   EMAIL_PROVIDER:'smtp',
   DATABASE_URL:'postgres://ozzyl_app:'+appPassword+
     '@127.0.0.1:'+port+'/'+db,
   DATABASE_OWNER_URL:'postgres://postgres:'+password+
     '@127.0.0.1:'+port+'/'+db,
   DATABASE_APP_PASSWORD:appPassword
 };
 return spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{
   cwd:root,env:e,encoding:'utf8',timeout:40000,maxBuffer:2048*1024
 });
}
async function createDB(db){docker(['exec',container,'createdb','-U','postgres',db]);}
async function seedHistory(db,files,sql){
 const conn=await connect(db);
 await conn.query(`CREATE TABLE schema_migrations(
 filename TEXT PRIMARY KEY,checksum TEXT NOT NULL,
 applied_at TIMESTAMPTZ DEFAULT now())`);
 await conn.query('BEGIN');
 try{
   for(const name of files){
     const source=sql.get(name);
     if(typeof source!=='string')panic('SQL source missing '+name);
     await conn.query(source);
     await conn.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',
       [name,digest(source)]);
   }
   await conn.query('COMMIT');
 }catch(err){await conn.query('ROLLBACK').catch(()=>{});throw err;}
 await conn.query('CREATE TABLE cp81_restore_canary(id UUID PRIMARY KEY,tag TEXT NOT NULL)');
 await conn.query('INSERT INTO cp81_restore_canary VALUES($1,$2)',
   [randomUUID(),'SYNTHETIC_CP81_CANARY_'+db]);
 return conn;
}
async function history(conn){
 const v=await conn.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 return v.rows;
}
async function canaryHash(conn){
 const [a,b]=await Promise.all([
   history(conn),
   conn.query('SELECT id,tag FROM cp81_restore_canary ORDER BY id')
 ]);
 return digest(JSON.stringify({history:a,canary:b.rows}));
}
function copyDB(from,to,filename){
 docker(['exec',container,'pg_dump','-U','postgres','--format=custom',
   '--file','/tmp/'+filename,from]);
 docker(['exec',container,'createdb','-U','postgres',to]);
 docker(['exec',container,'pg_restore','-U','postgres','--exit-on-error',
   '--dbname',to,'/tmp/'+filename]);
}
async function schemaDigest(conn){
 const rel=await conn.query(`SELECT n.nspname,c.relname,c.relkind,c.relrowsecurity
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN('r','p','v','m')
 ORDER BY c.relkind,c.relname`);
 const columns=await conn.query(`SELECT table_name,column_name,data_type,
 is_nullable,COALESCE(column_default,'') AS default_value
 FROM information_schema.columns WHERE table_schema='public'
 ORDER BY table_name,ordinal_position`);
 const policies=await conn.query(`SELECT schemaname,tablename,policyname,
 permissive,roles::text,cmd,COALESCE(qual,'') AS qual,
 COALESCE(with_check,'') AS with_check
 FROM pg_policies WHERE schemaname='public'
 ORDER BY tablename,policyname`);
 const triggers=await conn.query(`SELECT c.relname,t.tgname,
 pg_get_triggerdef(t.oid,true) AS definition
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
 JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND NOT t.tgisinternal
 ORDER BY c.relname,t.tgname`);
 const privileges=await conn.query(`SELECT table_name,grantee,privilege_type
 FROM information_schema.table_privileges WHERE table_schema='public'
 ORDER BY table_name,grantee,privilege_type`);
 return digest(JSON.stringify({relations:rel.rows,columns:columns.rows,
   policies:policies.rows,triggers:triggers.rows,privileges:privileges.rows}));
}
try{
 docker(['run','--rm','-d','--pull=never','--name',container,
   '--label',label,'--publish','127.0.0.1::5432',
   '--tmpfs','/var/lib/postgresql:rw,size=1536m',
   '--env','POSTGRES_DB=postgres','--env','POSTGRES_PASSWORD='+password,
   'postgres:18-alpine']);
 created=true;
 const labels=JSON.parse(docker(['inspect','--format','{{json .Config.Labels}}',container]));
 assert.equal(labels['ozzyl.qa'],'cp84-combined-disposable');
 const portText=docker(['port',container,'5432/tcp']);
 const match=/127\.0\.0\.1:(\d+)/.exec(portText);
 if(!match)panic('container port must be bound to loopback only');
 port=Number(match[1]);
 let rootClient;
 for(let i=0;i<60;i++){
   try{rootClient=await connect('postgres');break;}
   catch{await new Promise(done=>setTimeout(done,150));}
 }
 if(!rootClient)panic('fresh PostgreSQL unavailable');
 const v=await rootClient.query('SHOW server_version_num');
 assert.ok(Number(v.rows[0].server_version_num)>=180000);
 await rootClient.query(`CREATE ROLE ozzyl_app LOGIN PASSWORD '${appPassword}'
   NOSUPERUSER NOBYPASSRLS`);
 pass('new isolated PostgreSQL 18, random password, ephemeral loopback only');
 pass('POSNEXT 35 + Dealer 14 byte-perfect copies + Consent/COGS 2: 51 distinct versions');

 await createDB('posnext_cp81');
 const pos=await seedHistory('posnext_cp81',retail,mergedSQL);
 const before=await canaryHash(pos);
 assert.equal((await history(pos)).length,35);
 copyDB('posnext_cp81','posnext_restore_cp81','pre-upgrade.dump');
 const restored=await connect('posnext_restore_cp81');
 assert.equal(await canaryHash(restored),before);
 pass('existing POSNEXT 035 canonical files (through version 039) dump/restored unchanged');
 const migration=migrator('posnext_restore_cp81');
 assert.equal(migration.status,0,migration.stderr??migration.stdout);
 assert.match(migration.stdout??'',/"applied":16/);
 assert.match(migration.stdout??'',/"skipped":35/);
 const migratedHistory=await history(restored);
 assert.equal(migratedHistory.length,51);
 assert.deepEqual(migratedHistory.slice(0,35),
   await history(pos),'previous ledger checksum/filenames changed');
 for(const file of [...renamed,...MIGRATION_FILES.slice(49)]){
   const found=migratedHistory.find(x=>x.filename===file);
   assert.equal(found?.checksum,digest(mergedSQL.get(file)));
 }
 pass('actual migrate.ts upgrades POSNEXT 039 with Dealer 040–053 and RI07/RI05 054–055');
 const repeat=migrator('posnext_restore_cp81');
 assert.equal(repeat.status,0,repeat.stderr??repeat.stdout);
 assert.match(repeat.stdout??'',/"applied":0/);
 assert.match(repeat.stdout??'',/"skipped":51/);
 pass('actual migrator replay 0 applied / 51 skipped, original ledger preserved');
 const app=await connect('posnext_restore_cp81','ozzyl_app',appPassword);
 const privileges=await app.query(`SELECT
 has_table_privilege(current_user,'public.purchase_receipts','SELECT') AS retail_read,
 has_table_privilege(current_user,'public.dealers','SELECT') AS dealer_read,
 has_table_privilege(current_user,'public.saas_settlement_evidence_submissions','UPDATE') AS evidence_edit,
 has_table_privilege(current_user,'public.saas_settlement_evidence_review_actions','DELETE') AS review_delete`);
 assert.equal(privileges.rows[0].retail_read,true);
 assert.equal(privileges.rows[0].dealer_read,true);
 assert.equal(privileges.rows[0].evidence_edit,false);
 assert.equal(privileges.rows[0].review_delete,false);
 pass('both POSNEXT purchase and Dealer tables coexist, least-privilege app role survives');
  // The two final migrations must not undermine tenant isolation or allow
  // fabricated marketing permission / historical cost after a restored upgrade.
  const riTables=['marketing_consent_events','cogs_product_valuations',
    'cogs_opening_evidence','cogs_stock_events'];
  const riRls=await restored.query(`SELECT relname,relrowsecurity,relforcerowsecurity
    FROM pg_class WHERE relname=ANY($1::text[]) AND relkind='r'`,[riTables]);
  assert.equal(riRls.rowCount,4);
  for(const entry of riRls.rows){
    assert.equal(entry.relrowsecurity,true,entry.relname+' RLS');
    assert.equal(entry.relforcerowsecurity,true,entry.relname+' FORCE RLS');
  }
  const riPrivilege=await app.query(`SELECT
    has_table_privilege(current_user,'marketing_consent_events','DELETE') AS consent_delete,
    has_table_privilege(current_user,'marketing_consent_events','UPDATE') AS consent_update,
    has_table_privilege(current_user,'cogs_stock_events','UPDATE') AS cogs_update,
    has_table_privilege(current_user,'cogs_stock_events','DELETE') AS cogs_delete,
    has_table_privilege(current_user,'cogs_opening_evidence','UPDATE') AS opening_update,
    has_table_privilege(current_user,'marketing_consent_events','INSERT') AS consent_append,
    has_table_privilege(current_user,'cogs_opening_evidence','INSERT') AS opening_append`);
  const grants=riPrivilege.rows[0];
  assert.equal(grants.consent_delete,false);
  assert.equal(grants.consent_update,false);
  assert.equal(grants.cogs_update,false);
  assert.equal(grants.cogs_delete,false);
  assert.equal(grants.opening_update,false);
  assert.equal(grants.consent_append,true);
  assert.equal(grants.opening_append,true);
  pass('RI07/RI05 four new tables FORCE RLS, append-only ACL, no forged evidence rewrite');
 const rls=await restored.query(`SELECT relname,relrowsecurity,relforcerowsecurity
 FROM pg_class WHERE oid IN(
 'public.stock_movements'::regclass,'public.purchase_receipts'::regclass)
 ORDER BY relname`);
 assert.equal(rls.rows.length,2);
 for(const record of rls.rows){
   assert.equal(record.relrowsecurity,true,record.relname+' RLS');
   assert.equal(record.relforcerowsecurity,true,record.relname+' FORCE RLS');
 }
 const appRole=await restored.query(
   "SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'");
 assert.deepEqual(appRole.rows[0],{rolsuper:false,rolbypassrls:false});
 pass('both stock and purchase retain FORCE RLS; app role cannot bypass tenant policies');

 // CP84: child inherits only fresh random-credential loopback PostgreSQL.
 // It never sees production or local developer database variables.
 const runtimeEnv={
   PATH:process.env.PATH??'',HOME:process.env.HOME??'/tmp',
   TMPDIR:process.env.TMPDIR??'/tmp',NODE_ENV:'test',
   APP_ORIGIN:'http://127.0.0.1:5180',EMAIL_PROVIDER:'smtp',
   SMTP_URL:'smtp://127.0.0.1:55494',
   DATABASE_URL:'postgres://ozzyl_app:'+appPassword+
     '@127.0.0.1:'+port+'/posnext_restore_cp81',
   DATABASE_OWNER_URL:'postgres://postgres:'+password+
     '@127.0.0.1:'+port+'/posnext_restore_cp81',
   DATABASE_APP_PASSWORD:appPassword,CP81_RUNTIME_QA_LOCAL_ONLY:'YES'
 };
 const runtime=spawnSync(process.execPath,[
     '--import','tsx','scripts/cp81-dealer-http-check.mjs'
   ],{cwd:root,env:runtimeEnv,encoding:'utf8',timeout:65000,maxBuffer:2*1024*1024});
 assert.equal(runtime.status,0,
   'CP81 HTTP/PG18 failed: '+(runtime.stderr??runtime.stdout??'').slice(-1200));
 assert.match(runtime.stdout??'',/CP81_ISOLATED_RUNTIME_QA_PASS/);
 console.log((runtime.stdout??'').trim());
 pass('real authenticated Fastify runtime with two-Dealer scope and revocation guards');
 const intelligence=spawnSync(process.execPath,[
     '--import','tsx','scripts/cp83-retail-intelligence-http-check.mjs'
   ],{cwd:root,env:{...runtimeEnv,CP83_RI_LOCAL_ONLY:'YES'},
     encoding:'utf8',timeout:65000,maxBuffer:3*1024*1024});
 if(intelligence.status!==0)console.error('[CP84 PG18] Intelligence details: '+
    (intelligence.stdout??'').slice(-3200));
 assert.equal(intelligence.status,0,
    'CP83 real PG18 intelligence failed: '+
    (intelligence.stderr??intelligence.stdout??'').slice(-1400));
 assert.match(intelligence.stdout??'',/CP83_RETAIL_INTELLIGENCE_PG18_PASS/);
 console.log((intelligence.stdout??'').trim());
 pass('real Fastify RI02/RI03 Owner/Cashier, two-Shop isolation and read-only QA');
 // Use the SAME disposable 51-migration PG18 database for the historical
 // local stock 500 regression. Local Mailpit is synthetic and loopback-only.
 const stock=spawnSync(process.execPath,[
     '--import','tsx','--test','tests/stock.test.ts'
   ],{cwd:root,env:{...runtimeEnv,APP_ORIGIN:'http://127.0.0.1:5175'},
     encoding:'utf8',timeout:90000,maxBuffer:3*1024*1024});
 if(stock.status!==0)console.error('[CP84 PG18] Stock smoke details: '+
   (stock.stdout??'').slice(-3000));
 assert.equal(stock.status,0,
   'isolated POS stock smoke failed: '+(stock.stderr??stock.stdout??'').slice(-900));
 assert.match(stock.stdout??'',/# pass 1/);
 pass('real retail stock Fastify/PG18 E2E passes on fresh combined 51-migration schema');
 const finalFingerprint=await canaryHash(restored);
 const expectedFinal=await schemaDigest(restored);
 copyDB('posnext_restore_cp81','combined_restored_cp81','post-upgrade.dump');
 const recovered=await connect('combined_restored_cp81');
 assert.equal(await canaryHash(recovered),finalFingerprint);
 assert.equal(await schemaDigest(recovered),expectedFinal);
 pass('actual upgraded POSNEXT+Dealer pg_dump/restore preserves 51 ledger, rows, schema');

 await createDB('fresh_combined_cp81');
 const fresh=await seedHistory('fresh_combined_cp81',MIGRATION_FILES,mergedSQL);
 assert.equal((await history(fresh)).length,51);
 assert.equal(await schemaDigest(fresh),expectedFinal);
 pass('fresh full 51-migration schema structurally matches 35+14+2 upgrade');

 // Historical POSNEXT `031` (27-file ledger) scenario: prior read-only
 // release audits showed this as an important pending-upgrade starting state.
 // The real installed production state is NOT queried or asserted here.
 await createDB('posnext_031_cp81');
 const historic=await seedHistory('posnext_031_cp81',retail.slice(0,27),mergedSQL);
 const historicBefore=await history(historic);
 const historicCanaryBefore=await historic.query(
   'SELECT id,tag FROM cp81_restore_canary ORDER BY id');
 const allUpgrade=migrator('posnext_031_cp81');
 assert.equal(allUpgrade.status,0,allUpgrade.stderr??allUpgrade.stdout);
 assert.match(allUpgrade.stdout??'',/"applied":24/);
 assert.match(allUpgrade.stdout??'',/"skipped":27/);
 const historicAfter=await history(historic);
 assert.equal(historicAfter.length,51);
 assert.deepEqual(historicAfter.slice(0,27),historicBefore);
 assert.deepEqual((await historic.query(
   'SELECT id,tag FROM cp81_restore_canary ORDER BY id')).rows,historicCanaryBefore.rows);
 assert.equal(await schemaDigest(historic),expectedFinal);
 pass('actual 27-applied POSNEXT 031 ledger -> 51 combined: 24 applied, 27 skipped, schema parity');
 copyDB('posnext_031_cp81','posnext_031_restored_cp81','historic-upgrade.dump');
 const historicRestored=await connect('posnext_031_restored_cp81');
 assert.equal(await canaryHash(historicRestored),await canaryHash(historic));
 assert.equal(await schemaDigest(historicRestored),expectedFinal);
 pass('27-ledger historical upgrade: real pg_dump/pg_restore preserves 51 ledger and schema');

 await createDB('legacy_dealer_cp81');
 const legacy=await seedHistory('legacy_dealer_cp81',dealer,originalDealerSQL);
 const legacyHash=await canaryHash(legacy);
 const blocked=migrator('legacy_dealer_cp81');
 assert.notEqual(blocked.status,0,'legacy Dealer-only lineage MUST be blocked');
 assert.match(blocked.stderr??'',
   /MIGRATION_NAMESPACE_CONFLICT|Incompatible migration 032/);
 assert.equal(await canaryHash(legacy),legacyHash);
 pass('actual migrator refuses old Dealer 032–045 ledger without any DDL or canary mutation');

 const finalRole=await connect('combined_restored_cp81','ozzyl_app',appPassword);
 const perms=await finalRole.query(`SELECT
 has_table_privilege(current_user,'public.purchase_supplier_payments','SELECT') AS pos_payments_read,
 has_table_privilege(current_user,'public.saas_manual_collection_receipts','SELECT') AS dealer_receipts_read,
 has_table_privilege(current_user,'public.saas_provider_settlement_certificates','INSERT') AS forge_provider`);
 assert.equal(perms.rows[0].pos_payments_read,true);
 assert.equal(perms.rows[0].dealer_receipts_read,true);
 assert.equal(perms.rows[0].forge_provider,false);
 pass('restored combined SQL retains POSNEXT AP + Dealer finance source restrictions');
 console.log(JSON.stringify({
  status:'CP84_COMBINED_RI57_PG18_STAGED_PASS',
  checks:passCount,pinnedMain,pinnedDealer:dealerSource,
  posnextOriginalMigrations:35,dealerAppended:14,combinedTotal:51,retailIntelligenceAppended:2,
  forwardOnly:true,retainedPOSLedger:true,existingDealerOnlyUpgradeBlocked:true,
  upgradedPostgresRestore:true,freshSchemaParity:true,
  realBankAuthenticated:false,earningsPosted:false,productionGO:false
 }));
}finally{
 for(const client of clients.reverse())await client.end().catch(()=>{});
 if(created){
   const own=spawnSync('docker',['inspect','--format',
     '{{index .Config.Labels "ozzyl.qa"}}',container],
     {encoding:'utf8',timeout:7000});
   if(own.status===0&&own.stdout.trim()==='cp84-combined-disposable')
     spawnSync('docker',['rm','-f','-v',container],
       {encoding:'utf8',timeout:20000});
   else console.error('[CP84 PG18] manual label check required for cleanup');
 }
}
