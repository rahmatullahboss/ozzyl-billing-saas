/** Canonical src/migrate.ts in disposable PG18 with temporary QA-only manifest. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,symlinkSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:net';
import pg from 'pg';
import {fingerprintHistoricalBilling,seedHistoricalBilling72} from './qa-fixtures/historical-billing-72.mjs';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.AGENT6_MIGRATOR_DISPOSABLE_QA,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.GITHUB_ACTIONS);
assert.ok(!process.env.CI&&!process.env.CODESPACES,'CI/Codespaces QA forbidden');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[key],'external database target denied');
const mode=process.argv[2]||'clean';
assert.ok(['clean','upgrade87','upgrade72','rollback','rollback222','early080','business72','business222','business232','populated72','populated231','populated232'].includes(mode));
const business232=mode==='business232';
const business=mode==='business72'||mode==='business222'||business232;
const financeSuccessor=mode==='business222'||mode==='rollback222';
const populated231=mode==='populated231',populated232=mode==='populated232';
const fullReviewPacket=populated231||populated232;
const totalMigrationFiles=business232?232:populated232?232:populated231?231:financeSuccessor?222:221;
const populated=mode==='populated72'||fullReviewPacket||business232;
const dbName=business?'g16qa':'agent6qa';
const stage=mkdtempSync(join(tmpdir(),'ozzyl-agent6-stage-'));
const container='agent6-final-mig-'+randomBytes(5).toString('hex'),label='agent6-final-only';
let started=false;
const run=(cmd,args,opts={})=>{
 const r=spawnSync(cmd,args,{encoding:'utf8',timeout:110000,maxBuffer:4*1024*1024,...opts});
 if(r.status!==0||r.error)throw Error(cmd+' failed '+(r.stderr||r.stdout||r.error).slice(-5000));
 return r.stdout.trim();
};
async function allocatePort(){
 for(let i=0;i<80;i++){
  const server=createServer();
  try{
   await new Promise((ok,bad)=>{server.once('error',bad);server.listen(business?55800+Math.floor(Math.random()*180):0,'127.0.0.1',ok)});
   const selected=server.address().port;
   await new Promise(ok=>server.close(ok));
   return selected;
  }catch(e){if(!business)throw e;try{server.close()}catch{}}
 }
 throw Error('No isolated QA port available');
}
const port=await allocatePort();
const url=db=>{
 const u=new URL('postgresql://localhost');
 u.username='postgres';u.hostname='127.0.0.1';u.port=String(port);u.pathname='/'+db;
 return u.toString();
};
const qaMigrate=(dir,expectedSuccess=true)=>{
 const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:url(dbName),DATABASE_URL:url(dbName)};
 const r=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{cwd:dir,env,encoding:'utf8',timeout:108000,maxBuffer:4*1024*1024});
 if(!expectedSuccess){assert.notEqual(r.status,0,'expected migrator failure');return r.stderr.slice(-900);}
 assert.equal(r.status,0,'canonical migration failed '+r.stderr.slice(-4000));
 const receipt=r.stdout.split(/\r?\n/).find(x=>x.includes('"MIGRATION_PASS"'));
 assert.ok(receipt,'canonical migrator receipt absent');
 return JSON.parse(receipt);
};
async function dbQuery(q,db=dbName){
 const c=new pg.Client({connectionString:url(db),connectionTimeoutMillis:3000});
 await c.connect();try{return (await c.query(q)).rows;}finally{await c.end();}
}
try{
 run(process.execPath,[business232||populated232?'scripts/a00-g11-owner-232-review-package.mjs':populated231?'scripts/a00-g11-g16-231-review-package.mjs':financeSuccessor?'scripts/agent6-finance-successor-222-package.mjs':'scripts/agent6-final-migration-package.mjs','--stage='+stage],{cwd:root});
 const m=JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8'));
 if(fullReviewPacket||business232){
  assert.equal(m.registered.length,87);
  assert.equal(m.forward.length,totalMigrationFiles-87);
  assert.equal(m.productionSqlAuthorized,false);
  assert.equal(m.decision,'ADMISSION_HOLD');
 }
 const originals=m.registered.map(x=>x.filename);
 const names=[...originals,...m.forward.map(x=>x.proposedFilename)];
 const runtime=join(stage,'runtime'),src=join(runtime,'src');
 mkdirSync(src,{recursive:true});mkdirSync(join(runtime,'sql'));
 writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
 symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
 for(const name of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',name),join(src,name));
 for(const name of names)copyFileSync(join(stage,'sql',name),join(runtime,'sql',name));
 const sourceManifest=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
 const pattern=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
 assert.equal((sourceManifest.match(pattern)||[]).length,1);
 const writeManifest=files=>writeFileSync(join(src,'migration-manifest.ts'),
   sourceManifest.replace(pattern,'export const MIGRATION_FILES='+JSON.stringify(files,null,1)+' as const;'));
 writeManifest(names);
 run('docker',['run','--rm','-d','--name',container,'--label','ozzyl.qa='+label,
 '-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_DB='+dbName,
 '-p','127.0.0.1:'+port+':5432','postgres:18-alpine']);
 started=true;
 let ready=false;
 for(let i=0;i<100;i++){
  const r=spawnSync('docker',['exec',container,'pg_isready','-U','postgres','-d',dbName],{timeout:2000});
  if(r.status===0){ready=true;break;}await new Promise(ok=>setTimeout(ok,150));
 }
 assert.ok(ready,'disposable PG18 not ready');
 for(let i=0;i<100;i++){
  try{const v=await dbQuery("SELECT current_setting('server_version_num')::int AS v");
   assert.equal(Math.floor(v[0].v/10000),18);break;
  }catch(e){if(i===99)throw e;await new Promise(ok=>setTimeout(ok,150))}
 }
 await dbQuery('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 if(mode==='clean'){
  const first=qaMigrate(runtime);
  assert.deepEqual([first.ledgerEntries,first.applied],[221,221]);
  const replay=qaMigrate(runtime);
  assert.deepEqual([replay.applied,replay.skipped],[0,221]);
  const guard=await dbQuery("SELECT pg_get_functiondef('public.g16_tracked_refund_allocation_complete_guard()'::regprocedure) AS body");
  assert.match(guard[0].body,/G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED/);
  run('docker',['restart',container]);
  const afterRestart=qaMigrate(runtime);
  assert.deepEqual([afterRestart.applied,afterRestart.skipped],[0,221]);
  // Real fail-closed migration history checks on this disposable database only.
  await dbQuery("UPDATE schema_migrations SET checksum=repeat('0',64) WHERE filename='001_init.sql'");
  const tamper=qaMigrate(runtime,false);
  assert.match(tamper,/MIGRATION_CHECKSUM_MISMATCH/);
  await dbQuery("UPDATE schema_migrations SET checksum='"+m.registered[0].sha256+"' WHERE filename='001_init.sql'");
  await dbQuery("INSERT INTO schema_migrations(filename,checksum) VALUES('087_alternate_electronics.sql',repeat('a',64))");
  const collision=qaMigrate(runtime,false);
  assert.match(collision,/MIGRATION_NAMESPACE_CONFLICT/);
  await dbQuery("DELETE FROM schema_migrations WHERE filename='087_alternate_electronics.sql'");
  assert.equal((await dbQuery('SELECT count(*)::int n FROM schema_migrations'))[0].n,221);
  // Independent PostgreSQL18 local custom-format archive and restore.
  run('docker',['exec',container,'pg_dump','-U','postgres','-Fc','-f','/tmp/agent6.pgc','agent6qa']);
  run('docker',['exec',container,'createdb','-U','postgres','agent6restore']);
  run('docker',['exec',container,'pg_restore','-U','postgres','--no-owner','-d','agent6restore','/tmp/agent6.pgc']);
  assert.equal((await dbQuery('SELECT count(*)::int n FROM schema_migrations','agent6restore'))[0].n,221);
  const restoredGuard=await dbQuery("SELECT pg_get_functiondef('public.g16_tracked_refund_allocation_complete_guard()'::regprocedure) AS body",'agent6restore');
  assert.match(restoredGuard[0].body,/G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED/);
  console.log('AGENT6_CANONICAL_CLEAN_221_REPLAY_PASS '+JSON.stringify({first,replay,afterRestart,strongGuard:true,
    checksumTamperDenied:true,namespaceCollisionDenied:true,disposableBackupRestoreLedger:221}));
 }else{
  const prefix=(mode==='upgrade72'||business||populated)?72:mode==='early080'?61:87;
  writeManifest(originals.slice(0,prefix));
  const baseline=qaMigrate(runtime);
  assert.equal(baseline.ledgerEntries,prefix);
  let historicalBefore=null;
  let historicalLedger=null;
  if(populated){
   const c=new pg.Client({connectionString:url(dbName)});
   await c.connect();
   try{
    await c.query('BEGIN');
    try{await seedHistoricalBilling72(c);await c.query('COMMIT');}
    catch(e){await c.query('ROLLBACK');throw e;}
    historicalBefore=await fingerprintHistoricalBilling(c,true);
    assert.equal(historicalBefore.shops.n,2);
    for(const table of ['users','memberships','customers','invoices','invoice_lines','invoice_payments','catalog_products'])assert.equal(historicalBefore[table].n,2);
    assert.equal(historicalBefore.stock_movements.n,4);
    historicalLedger=(await c.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
    assert.equal(historicalLedger.length,72);
    if(fullReviewPacket){
     const expected72=m.registered.slice(0,72).map(x=>({filename:x.filename,checksum:x.sha256})).sort((a,b)=>a.filename.localeCompare(b.filename));
     assert.deepEqual(historicalLedger,expected72,'Historical ledger mismatch before populated review-only upgrade');
    }
   }finally{await c.end();}
  }
  if(mode==='early080'){
   const v=originals.indexOf('080_product_manufacturer_barcode_aliases.sql');
   assert.equal(v,65);
   const sql080=readFileSync(join(stage,'sql',originals[v]),'utf8');
   await dbQuery(sql080);
   const sha080=m.registered[v].sha256;
   await dbQuery("INSERT INTO public.schema_migrations(filename,checksum) VALUES ('080_product_manufacturer_barcode_aliases.sql','"+sha080+"')");
   const n=await dbQuery('SELECT COUNT(*)::int n FROM schema_migrations');
   assert.equal(n[0].n,62);
  }
  writeManifest(names);
  if(fullReviewPacket){
   const last=join(runtime,'sql',names.at(-1)),saved=readFileSync(last);
   try{
    // Corrupt ONLY the staged final file to exercise the actual all-or-nothing
    // 72-to-231/232 upgrade on populated synthetic historical tenant data.
    writeFileSync(last,Buffer.concat([saved,Buffer.from('\nSELECT 1/0;\n')]));
    const error=qaMigrate(runtime,false);
    assert.match(error,/division by zero/i,'Must fail at the deliberately invalid last SQL statement');
    const c=new pg.Client({connectionString:url(dbName)});
    await c.connect();
    try{
     assert.deepEqual((await c.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,historicalLedger);
     assert.deepEqual(await fingerprintHistoricalBilling(c,true),historicalBefore);
    }finally{await c.end();}
    console.log('A00_NUMBERED_'+totalMigrationFiles+'_POPULATED_ATOMIC_ROLLBACK_'+(totalMigrationFiles-72)+'_PASS');
   }finally{writeFileSync(last,saved);}
  }
  if(mode==='rollback'||mode==='rollback222'){
   const last=join(runtime,'sql',names.at(-1)),saved=readFileSync(last);
   writeFileSync(last,Buffer.concat([saved,Buffer.from('\nSELECT 1/0;\n')]));
   const error=qaMigrate(runtime,false);
   const n=await dbQuery('SELECT COUNT(*)::int n FROM schema_migrations');
   assert.equal(n[0].n,87,'rollback failure: non-atomic SQL');
   writeFileSync(last,saved);
   console.log('AGENT6_FORCED_ROLLBACK_RETAINED_87_PASS '+error.slice(-300));
   if(financeSuccessor)console.log('AGENT6_222_FINAL_236_ATOMIC_ROLLBACK_PASS');
  }
  const upgrade=qaMigrate(runtime);
  assert.equal(upgrade.ledgerEntries,totalMigrationFiles);
  assert.equal(upgrade.applied,totalMigrationFiles-prefix-(mode==='early080'?1:0));
  if(process.env.A00_PG247_FINANCE_COMPAT_QA==='YES'){
   assert.equal(process.env.A00_COMBINED_DISPOSABLE_QA,'YES');
   assert.equal(mode,'business232','Pharmacy post-236 Finance compatibility requires the exact 232-entry business mode');
   assert.equal(dbName,'g16qa');
   assert.equal(totalMigrationFiles,232,'Only the reviewed 232 proposed predecessor may receive this unadmitted local successor');
   const patch=readFileSync(join(root,'sql/review/a00_pg247_pharmacy_original_return_after_refund_236_UNNUMBERED.sql'),'utf8');
   await dbQuery(patch);
   const check=(await dbQuery("SELECT p.prosecdef AS definer,p.proowner::regrole::text AS owner,has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_exec,(SELECT count(*)::int FROM schema_migrations) AS ledger FROM pg_proc p WHERE p.oid='public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure"))[0];
   assert.deepEqual(check,{definer:true,owner:'ozzyl_g16_bill_poster',app_exec:true,ledger:232});
   console.log('A00_PG247_FINANCE_AFTER_PHARMACY_REPAIR_EFFECTIVE_WRITER_PASS');
    if(process.env.A00_PG248_FINANCE_COMPAT_QA==='YES'){
     assert.equal(process.env.A00_PG247_FINANCE_COMPAT_QA,'YES',
       'PG248 Finance compatibility must follow the exact PG247 Pharmacy repair');
     const guardIdentitySql="SELECT p.proowner::regrole::text AS owner,p.proacl::text AS acl,p.proconfig::text AS config,p.prosecdef AS definer,(SELECT string_agg(t.tgname||':'||t.tgrelid::regclass::text||':'||t.tgenabled::text,',' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgfoid=p.oid AND NOT t.tgisinternal) AS triggers FROM pg_proc p WHERE p.oid='public.g16_serial_unit_custody_guard()'::regprocedure";
     const guardBefore=(await dbQuery(guardIdentitySql))[0];
     const serialPatch=readFileSync(join(root,'sql/review/a00_pg248_serial_partial_return_trusted_writer_UNNUMBERED.sql'),'utf8');
     await dbQuery(serialPatch);
     const guardAfter=(await dbQuery(guardIdentitySql))[0];
     assert.deepEqual(guardAfter,guardBefore,'PG248 must preserve original trigger function owner/ACL/search_path/SECURITY INVOKER/trigger bindings in Finance/Warranty fixture');
     assert.equal(guardAfter.definer,false);
     assert.match(guardAfter.triggers,/g16_serial_unit_custody_guard:.*electronics_serial_units:/);
     const guardDefinition=(await dbQuery("SELECT pg_get_functiondef('public.g16_serial_unit_custody_guard()'::regprocedure) AS definition"))[0].definition;
     assert.match(guardDefinition,/A00_PG248_TRUSTED_PARTIAL_RETURN_CALL_REQUIRED/);
     assert.equal((await dbQuery('SELECT count(*)::int AS ledger FROM schema_migrations'))[0].ledger,232);
     console.log('A00_PG248_FINANCE_AFTER_PHARMACY_REPAIR_EFFECTIVE_SERIAL_GUARD_PASS',JSON.stringify(guardAfter));
    }
  }
  if(populated232){
   const fullReturn=(await dbQuery("SELECT pg_get_functiondef('public.g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)'::regprocedure) AS body"))[0].body;
   const mixedReturn=(await dbQuery("SELECT pg_get_functiondef('public.g16_restore_original_mixed_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)'::regprocedure) AS body"))[0].body;
   assert.match(fullReturn,/RETURN public\.g16_restore_original_mixed_full_return\(/i,
    'Final numbered dispatcher must target later mixed-line writer, not old sealed-only step 134');
   assert.match(mixedReturn,/v_packed\s*:=\s*EXISTS/i,'Per-line sealed-pack selection');
   assert.match(mixedReturn,/IF v_packed THEN/i,'Sealed original line custody');
   assert.match(mixedReturn,/ELSE[\s\S]*?G16_SERIAL_FULL_RETURN_EXACT_IDENTITIES_REQUIRED/i,
    'Loose original serial identity branch');
   assert.match(mixedReturn,/G16_SERIAL_FULL_RETURN_EXACT_IDENTITIES_MISMATCH/i,
    'Original full return exact serial/source conservation');
   const refundSelector=(await dbQuery("SELECT pg_get_functiondef('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure) AS body"))[0].body;
   const refundGuard=(await dbQuery("SELECT pg_get_functiondef('public.g16_tracked_refund_allocation_complete_guard()'::regprocedure) AS body"))[0].body;
   assert.match(refundSelector,/EXCHANGE_CREDIT/i);
   assert.match(refundGuard,/NEW.method IN \('MANUAL_BANK', 'MANUAL_MOBILE'\)|NEW.method IN\('MANUAL_BANK','MANUAL_MOBILE'\)/i,
    'Claim-bound manual bank/mobile restricted by final deferred refund guard');
   assert.match(refundGuard,/G16_WARRANTY_REFUND_G10_ORIGINAL_PAIR_REQUIRED/i);
   console.log('A00_NUMBERED_232_EFFECTIVE_MIXED_RETURN_AND_REFUND_GUARD_PROVENANCE_PASS');
   const tenants=await dbQuery("SELECT id,owner_user_id FROM shops WHERE slug IN ('migp0-a','migp0-b') ORDER BY slug");
   assert.equal(tenants.length,2);
   const acl=await dbQuery("SELECT has_table_privilege('ozzyl_marketing_writer','public.memberships','SELECT') AS global_memberships,has_table_privilege('ozzyl_marketing_writer','public.shops','SELECT') AS global_shops,has_table_privilege('ozzyl_marketing_writer','public.pos_sms_owner_membership','SELECT') AS scoped_owner");
   assert.deepEqual(acl,[{global_memberships:false,global_shops:false,scoped_owner:true}]);
   const c=new pg.Client({connectionString:url(dbName)});
   await c.connect();
   try{
    await c.query('BEGIN');
    await c.query('SET LOCAL ROLE ozzyl_marketing_writer');
    await c.query("SELECT set_config('app.shop_id',$1,true)",[tenants[0].id]);
    const scoped=await c.query('SELECT shop_id,user_id FROM pos_sms_owner_membership');
    assert.deepEqual(scoped.rows,[{shop_id:tenants[0].id,user_id:tenants[0].owner_user_id}]);
    const allowed=await c.query(`
     INSERT INTO g11_campaigns(shop_id,created_by,request_key,request_fingerprint,
       kind,channel,purpose,segment,window_days,language,title,body,
       starts_at,ends_at,estimated_unit_cost_minor,budget_minor)
     VALUES($1,$2,gen_random_uuid(),repeat('a',64),'SEASONAL','SMS',
       'PROMOTIONAL_OFFERS','repeat',30,'bn','QA only Owner draft',
       'Safe disabled campaign draft without outbound send',
       now(),now()+interval '1 day',50,500) RETURNING state,kill_switch`,
     [tenants[0].id,tenants[0].owner_user_id]);
    assert.deepEqual(allowed.rows,[{state:'DRAFT',kill_switch:true}]);
    await c.query('ROLLBACK');
    await c.query('BEGIN');
    await c.query('SET LOCAL ROLE ozzyl_marketing_writer');
    await c.query("SELECT set_config('app.shop_id',$1,true)",[tenants[0].id]);
    await assert.rejects(c.query(`
     INSERT INTO g11_campaigns(shop_id,created_by,request_key,request_fingerprint,
       kind,channel,purpose,segment,language,title,body,starts_at,ends_at,
       estimated_unit_cost_minor,budget_minor)
     VALUES($1,$2,gen_random_uuid(),repeat('b',64),'SEASONAL','SMS',
       'PROMOTIONAL_OFFERS','repeat','bn','Wrong shop actor',
       'Must reject unauthorized foreign owner in active shop',now(),
       now()+interval '1 day',50,500)`,
     [tenants[0].id,tenants[1].owner_user_id]),e=>e.code==='42501');
    await c.query('ROLLBACK');
   }finally{await c.query('ROLLBACK').catch(()=>undefined);await c.end();}
   console.log('A00_NUMBERED_232_G11_SCOPED_OWNER_AUTHORITY_PASS');
  }
  const replay=qaMigrate(runtime);
  assert.equal(replay.applied,0);
  console.log('AGENT6_CANONICAL_UPGRADE_REPLAY_PASS '+JSON.stringify({mode,baseline,upgrade,replay}));
  if(populated){
   const expected=[...m.registered.map(x=>[x.filename,x.sha256]),...m.forward.map(x=>[x.proposedFilename,x.sha256])].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
   async function verifyHistorical(db){
    const c=new pg.Client({connectionString:url(db)});
    await c.connect();
    try{
     assert.deepEqual(await fingerprintHistoricalBilling(c,true),historicalBefore);
     const history=(await c.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
     assert.deepEqual(history.map(x=>[x.filename,x.checksum]),expected);
     assert.deepEqual(history.filter(x=>historicalLedger.some(y=>x.filename===y.filename)),historicalLedger);
    }finally{await c.end();}
   }
   await verifyHistorical(dbName);
   run('docker',['exec',container,'pg_dump','-U','postgres','-Fc','-f','/tmp/agent6-populated.pgc',dbName]);
   run('docker',['exec',container,'createdb','-U','postgres','agent6restore']);
   run('docker',['exec',container,'pg_restore','-U','postgres','--no-owner','-d','agent6restore','/tmp/agent6-populated.pgc']);
   await verifyHistorical('agent6restore');
   console.log('A00_NUMBERED_'+totalMigrationFiles+'_POPULATED_72_HISTORY_AND_RESTORE_PASS '+JSON.stringify({groups:Object.keys(historicalBefore).length,tenants:2,originalLedger:72,finalLedger:totalMigrationFiles,rows:Object.fromEntries(Object.entries(historicalBefore).map(([k,v])=>[k,v.n]))}));
  }
  if(business){
   // With ALL 221 forward SQL entries already installed, resolve the actual
   // COGS/nonstock salvage source query against this database's final tables.
   // This is a read-only schema/predicate probe, NOT a fabricated positive
   // physical salvage posting or merchant acceptance.
   const cogsSource=readFileSync(join(root,'src/retail/cogs-physical-evidence-audit.ts'),'utf8');
   const cogsMatch=cogsSource.match(/export const COGS_PHYSICAL_PROOF_SQL=`([\s\S]*?)`;/);
   assert.ok(cogsMatch,'COGS source SQL export changed');
   const cogsSql=cogsMatch[1];
   assert.match(cogsSql,/se\.event_type='NONSTOCK_SALVAGED'/);
   assert.match(cogsSql,/origin\.event_type='RETURNED'/);
   assert.match(cogsSql,/se\.actor_user_id=m\.actor_user_id/);
   assert.match(cogsSql,/to_jsonb\(se\)->>'nonstock_destination_id'=to_jsonb\(m\)->>'location_id'/);
   const cogsClient=new pg.Client({connectionString:url(dbName)});
   await cogsClient.connect();
   try{
    await cogsClient.query('BEGIN TRANSACTION READ ONLY');
    const empty='00000000-0000-0000-0000-000000000000';
    const probe=await cogsClient.query(cogsSql,[empty,empty,1]);
    assert.equal(probe.rowCount,0,'synthetic all-zero shop must not produce COGS');
    await cogsClient.query('ROLLBACK');
   }finally{await cogsClient.query('ROLLBACK').catch(()=>undefined);await cogsClient.end();}
   const costUnit=run(process.execPath,['--import','tsx','--test','tests/ri-exact-source-proof.test.ts'],
    {cwd:root,timeout:60000});
   assert.match(costUnit,/# fail 0\b/);
   assert.match(costUnit,/# skipped 0\b/);
   console.log('AGENT6_NUMBERED_'+totalMigrationFiles+'_COGS_SALVAGE_SCHEMA_AND_CLASSIFIER_PASS');
   // Reuse the existing disposable fixture's runtime role setup, not a new writer.
   const fixture=readFileSync(join(root,'scripts/a00-combined-candidate-fresh-pg18-qa.ts'),'utf8');
   const setup=fixture.split('\n').filter(line=>/await admin\.query\('(CREATE ROLE (g16_writer|g16_fin_refund_qa)|GRANT (ozzyl_g16_executor|ozzyl_cash_refund_executor|USAGE ON SCHEMA public TO g16_(writer|fin_refund_qa)))/.test(line));
   assert.equal(setup.length,6,'Existing QA fixture role setup drifted');
   for(const line of setup){
    const sql=line.match(/await admin\.query\('([^']+)'\);/);
    assert.ok(sql);
    await dbQuery(sql[1]);
   }
   // A real non-owner login must be able to read COGS with a tenant scope,
   // but must not read the migration ledger or assume cash payout authority.
   const appUrl=new URL(url(dbName));appUrl.username='ozzyl_app';
   const appCogs=new pg.Client({connectionString:appUrl.toString()});
   await appCogs.connect();
   try{
    const zero='00000000-0000-0000-0000-000000000000';
    await appCogs.query('BEGIN TRANSACTION READ ONLY');
    await appCogs.query("SELECT set_config('app.shop_id',$1,true)",[zero]);
    const result=await appCogs.query(cogsSql,[zero,zero,1]);
    assert.equal(result.rowCount,0,'restricted app role must not see foreign COGS evidence');
    await appCogs.query('ROLLBACK');
    let migrationDenied=false;
    try{await appCogs.query('SELECT count(*) FROM public.schema_migrations');}
    catch(e){migrationDenied=e.code==='42501';}
    assert.ok(migrationDenied,'app role may not read migration-control ledger');
    const payoutRole=await dbQuery("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_cash_refund_executor') AS exists");
    assert.equal(payoutRole[0].exists,true,'cash authority role absent from final schema');
    let payoutRoleDenied=false;
    try{await appCogs.query('SET ROLE ozzyl_cash_refund_executor');}
    catch(e){payoutRoleDenied=e.code==='42501';}
    assert.ok(payoutRoleDenied,'generic app session cannot escalate to cash authority');
    console.log('AGENT6_NUMBERED_'+totalMigrationFiles+'_COGS_RESTRICTED_APP_AND_MIGRATION_DENIAL_PASS');
   }finally{await appCogs.query('ROLLBACK').catch(()=>undefined);await appCogs.end();}
   const before=await dbQuery('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
   const expected=[...m.registered.map(x=>[x.filename,x.sha256]),...m.forward.map(x=>[x.proposedFilename,x.sha256])].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
   assert.deepEqual(before.map(x=>[x.filename,x.checksum]),expected);
   const env={...process.env,NODE_ENV:'test',A00_COMBINED_DISPOSABLE_QA:'YES',A00_FINAL_NUMBERED_BUSINESS_QA:'YES',
    G16_QA_PORT:String(port),AGENT2_ACTIVE_G16_BOUNDARY_QA:'YES',AGENT2_ACTIVE_G16_SERIAL_QA:'YES',
    AGENT2_G16_WARRANTY_RETURN_QA:'YES',AGENT2_G16_SOURCE_LOCK_QA:'YES',AGENT2_G16_RESOLUTION_QA:'YES',
    AGENT2_G16_ZERO_COMMIT_QA:'YES',AGENT2_G16_FUNDED_BRIDGE_QA:'YES'};
   const cash=run(process.execPath,financeSuccessor?['scripts/agent6-warranty-222-adapter.mjs', 'cash']:['--import','tsx','scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'],{cwd:root,env:{...env,AGENT3_FUNDED_CASH_QA:'YES',A00_CASH_AUTH_BROWSER_QA:'YES'},timeout:108000});
   assert.match(cash,/AUTHENTICATED_CHROMIUM_REAL_PG18_FUNDED_CASH_DOWNGRADE_COMMIT_PASS/);
   assert.match(cash,/A00_CASH_AUTH_BROWSER_READBACK_REPLAY_ROLLBACK_PASS/);
   assert.ok(cash.includes('ZERO-PAID-BACKED REAL ATOMIC COMMIT EQUAL/UPGRADE/DOWNGRADE 3/3 PASS'));
   console.log('A00_NUMBERED_'+totalMigrationFiles+'_AUTHENTICATED_CASH_AND_ZERO_BACKED_PASS');
   // A second browser fixture uses the same configured origin only after the first exits.
   const funded=run(process.execPath,financeSuccessor?['scripts/agent6-warranty-222-adapter.mjs', 'funded']:['--import','tsx','scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'],{cwd:root,env:{...env,AGENT3_FUNDED_CASH_QA:'NO',A00_CASH_AUTH_BROWSER_QA:'NO'},timeout:108000});
   assert.ok(funded.includes('FUNDED G10 EQUAL/UPGRADE 2/2 REAL COMMIT PASS'));
   assert.match(funded,/AUTHENTICATED_CHROMIUM_REAL_PG18_FUNDED_EQUAL_COMMIT_PASS/);
   assert.deepEqual(await dbQuery('SELECT filename,checksum FROM schema_migrations ORDER BY filename'),before);
   console.log('A00_NUMBERED_'+totalMigrationFiles+'_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS');
   if(business232&&process.env.A00_232_ONE_SIDED_SERIAL_QA==='YES'){
    const oneSided=run(process.execPath,['scripts/a00-232-one-sided-serial-qa.mjs'],{
     cwd:root,env:{...env,A00_232_ONE_SIDED_SERIAL_QA:'YES'},timeout:120000,maxBuffer:8*1024*1024});
    assert.match(oneSided,/A00_232_ORIGINAL_ONE_SIDED_SERIAL_CUSTODY_9_OF_9_PASS/);
    console.log('A00_NUMBERED_232_ONE_SIDED_SERIAL_CUSTODY_PASS');
   }

   if(business232&&process.env.A00_232_ORIGINAL_CASH_QA==='YES'){
    assert.equal(process.env.A00_PG248_FINANCE_COMPAT_QA,'YES');
    const tracked=run(process.execPath,['--import','tsx','scripts/agent3-original-cash-correction-pg18-qa.ts'],{
     cwd:root,env:{...env,AGENT3_CASH_CORRECTION_DISPOSABLE_QA:'YES'},timeout:180000,maxBuffer:8*1024*1024});
    assert.match(tracked,/A00_232_ORIGINAL_TRACKED_CASH_CORRECTION_PASS/);
    console.log('A00_232_ORIGINAL_TRACKED_CASH_CORRECTION_PASS');
    const immediate=run(process.execPath,['--import','tsx','scripts/agent3-immediate-cash-method-pg18-qa.ts'],{
     cwd:root,env:{...env,AGENT3_IMMEDIATE_DISPOSABLE_QA:'YES'},timeout:180000,maxBuffer:8*1024*1024});
    assert.match(immediate,/A00_232_ORIGINAL_IMMEDIATE_CASH_METHOD_PASS/);
    console.log('A00_232_ORIGINAL_IMMEDIATE_CASH_METHOD_PASS');
    assert.deepEqual(await dbQuery('SELECT filename,checksum FROM schema_migrations ORDER BY filename'),before);
   }

   if(business232&&process.env.A00_PG248_HISTORICAL_RECEIPT_QA==='YES'){
    assert.equal(process.env.A00_PG248_FINANCE_COMPAT_QA,'YES');
    const receipt=run(process.execPath,['--import','tsx','--test','--test-reporter=tap','tests/android-historical-receipt-pg18.test.ts'],{
     cwd:root,env:{...env,DATABASE_URL:appUrl.toString(),DATABASE_OWNER_URL:url(dbName),
      DATABASE_APP_PASSWORD:'qa',OZZYL_INTEGRATION_QA:'1',A00_PG248_HISTORICAL_RECEIPT_QA:'YES'},
     timeout:120000,maxBuffer:8*1024*1024});
    assert.match(receipt,/^ok \d+ - historical cashier receipt is own-only, read-only and cannot authorize refund\s*$/m);
    assert.match(receipt,/# fail 0\b/);
    assert.match(receipt,/# skipped 0\b/);
    console.log('A00_PG248_HISTORICAL_RECEIPT_ORIGINAL_FASTIFY_PG18_PASS');
   }

   if(financeSuccessor){
    const fresh=run(process.execPath,['scripts/agent6-positive-salvage-222-qa.mjs'],
     {cwd:root,env:{...env,AGENT6_POSITIVE_SALVAGE_QA:'YES',AGENT_A_TRACKED_MIXED_PACK_QA:'YES',
       AGENT_A_TRACKED_NONSTOCK_RESTORE_QA:'YES',AGENT_A_TRACKED_MIXED_PAID_QA:'YES',AGENT_A_NONSTOCK_PACK_OPEN_QA:'YES'},timeout:108000,maxBuffer:8*1024*1024});
    assert.match(fresh,/AGENT6_222_ACTUAL_SALVAGE_COGS_PROVENANCE_PASS/);
    console.log('AGENT6_222_POSITIVE_PERSISTED_SALVAGE_PG18_PASS');
   }
  }
 }
}finally{
 let cleanupOk=!started;
 try{
  if(started){
   const own=spawnSync('docker',['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container],{encoding:'utf8',timeout:5000});
   if(own.status===0&&own.stdout.trim()===label){
    // --rm may remove the owned container asynchronously as soon as it stops.
    // Verify absence with a bounded poll instead of racing a single `ps -a`.
    spawnSync('docker',['stop','--time','1',container],{encoding:'utf8',timeout:20000});
    for(let i=0;i<40;i++){
     const remaining=spawnSync('docker',['ps','-a','--filter','name='+container,'--format','{{.Names}}'],{encoding:'utf8',timeout:5000});
     if(remaining.status===0&&!remaining.stdout.trim().split('\n').includes(container)){
      cleanupOk=true;break;
     }
     await new Promise(ok=>setTimeout(ok,250));
    }
   }else if(own.status!==0){
    // The --rm container can already be gone before finally runs. Treat that
    // as success only when Docker itself confirms no matching container remains.
    const remaining=spawnSync('docker',['ps','-a','--filter','name='+container,'--format','{{.Names}}'],{encoding:'utf8',timeout:5000});
    cleanupOk=remaining.status===0&&!remaining.stdout.trim().split('\n').includes(container);
   }
  }
 }finally{rmSync(stage,{recursive:true,force:true});}
 if(!cleanupOk)throw Error('Owned disposable migration fixture cleanup not verified: '+container);
 console.log('AGENT6_CANONICAL_DISPOSABLE_DESTROYED');
}