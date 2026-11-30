/** A2 independent exact 232 schema apply/replay/last-step rollback/restore.
 * Isolated Docker PostgreSQL18 only. No existing DB/production connection.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,copyFileSync,symlinkSync,
 realpathSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:net';
import pg from 'pg';
import {assertSevenEffectiveSqlCatalog} from './a2-seven-effective-sql-catalog.mjs';
import {historicalPackViolationCounts,assertHistoricalPackClean,
  verifyHistoricalPackDetectorWithDisposableFixtures} from './a2-historical-pack-admission-preflight.mjs';
import {historicalGrnCostCounts,assertHistoricalGrnCostReady,
  verifyHistoricalGrnCostDiagnosticWithTemporaryFixtures} from './a2-historical-grn-cost-admission-preflight.mjs';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.AGENT6_V1_DISPOSABLE_PG18,'YES','Explicit test opt-in required');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'CI/Codespaces QA forbidden');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[key],'External DB variable prohibited: '+key);
const work=mkdtempSync(join(tmpdir(),'ozzyl-agent6-v1-'));
const stage=join(work,'stage');
const runtime=join(work,'runtime');
const container='ozzyl-agent6-v1-'+randomBytes(5).toString('hex');
let started=false,port;
const run=(cmd,args,opts={})=>{
 const x=spawnSync(cmd,args,{encoding:'utf8',timeout:110000,maxBuffer:12*1024*1024,...opts});
 if(x.status!==0||x.error)throw Error(cmd+' failed: '+(x.stderr||x.stdout||x.error).slice(-8000));
 return x.stdout.trim();
};
const invoke=(cmd,args,opts={})=>
 spawnSync(cmd,args,{encoding:'utf8',timeout:110000,maxBuffer:8*1024*1024,...opts});
const makePort=async()=>{
 const s=createServer();
 await new Promise((ok,bad)=>{s.once('error',bad);s.listen(0,'127.0.0.1',ok)});
 const p=s.address().port;
 await new Promise(ok=>s.close(ok));
 return p;
};
const url=db=>'postgresql://postgres@127.0.0.1:'+port+'/'+db;
async function query(sql,dbname='v1qa'){
 const c=new pg.Client({connectionString:url(dbname),connectionTimeoutMillis:5000});
 await c.connect();
 try{return (await c.query(sql)).rows}finally{await c.end()}
}
const sourceManifest=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
const match=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
assert.equal((sourceManifest.match(match)||[]).length,1);
function setManifest(files){
 writeFileSync(join(runtime,'src/migration-manifest.ts'),
  sourceManifest.replace(match,'export const MIGRATION_FILES='+JSON.stringify(files,null,1)+' as const;'));
}
function migrate(expectPass=true){
 const env={...process.env,NODE_ENV:'test',DATABASE_URL:url('v1qa'),DATABASE_OWNER_URL:url('v1qa')};
 const x=invoke(process.execPath,['--import','tsx','src/migrate.ts'],{cwd:runtime,env});
 if(!expectPass){
  assert.notEqual(x.status,0,'Expected canonical migrator to fail');
  return x.stderr;
 }
 assert.equal(x.status,0,'Canonical migrator failed: '+(x.stderr||x.stdout).slice(-4500));
 const line=x.stdout.split(/\r?\n/).find(x=>x.includes('"MIGRATION_PASS"'));
 assert.ok(line,'Canonical migration receipt absent: '+x.stdout.slice(-600));
 return JSON.parse(line);
}
try{
 mkdirSync(stage);
 run(process.execPath,['scripts/a00-g11-owner-232-review-package.mjs','--stage='+stage],{cwd:root});
 const manifest=JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8'));
 assert.equal(manifest.registered.length,87);
 assert.equal(manifest.forward.length,145);
 assert.equal(manifest.decision,'ADMISSION_HOLD');
 assert.equal(manifest.productionSqlAuthorized,false);
 const names=[...manifest.registered.map(x=>x.filename),...manifest.forward.map(x=>x.proposedFilename)];
 assert.equal(names.length,232);
 mkdirSync(join(runtime,'src'),{recursive:true});
 mkdirSync(join(runtime,'sql'),{recursive:true});
 writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
 symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
 for(const f of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',f),join(runtime,'src',f));
 for(const name of names)copyFileSync(join(stage,'sql',name),join(runtime,'sql',name));
 port=await makePort();
 run('docker',['run','--rm','-d','--name',container,'--label','ozzyl.qa=agent6-v1-230',
  '-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_DB=v1qa',
  '-p','127.0.0.1:'+port+':5432','postgres:18-alpine']);
 started=true;
 let ready=false;
 for(let i=0;i<120;i++){
  const x=invoke('docker',['exec',container,'pg_isready','-U','postgres','-d','v1qa'],{timeout:3000});
  if(x.status===0){ready=true;break}
  await new Promise(ok=>setTimeout(ok,150));
 }
 assert.ok(ready,'Disposable PG18 not ready');
 // The postgres image temporarily starts/stops its init database server.
 // pg_isready can succeed during that transient server, before final startup.
 let fullyStarted=false;
 for(let i=0;i<120;i++){
  const x=invoke('docker',['logs','--tail','120',container],{timeout:3000});
  const log=String(x.stdout??'')+'\n'+String(x.stderr??'');
  if(x.status===0&&log.includes('PostgreSQL init process complete; ready for start up.')&&
      log.split('database system is ready to accept connections').length>=3){fullyStarted=true;break}
  await new Promise(ok=>setTimeout(ok,150));
 }
 assert.ok(fullyStarted,'Final PG18 startup (after init stop/restart) was not observed');
 assert.equal(Math.floor((await query("SELECT current_setting('server_version_num')::int AS v"))[0].v/10000),18);
 await query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 // Prove upgrading original installed history, never applying a free-standing QA sidecar.
 setManifest(names.slice(0,87));
 const original=migrate();
 assert.equal(original.ledgerEntries,87);
 const old87=(await query('SELECT filename,checksum FROM schema_migrations ORDER BY filename'))
   .map(x=>x.filename+':'+x.checksum);
 // Stage the 142 existing proposed successors, then deliberately fail final G13 DDL.
 setManifest(names.slice(0,231));
 const prefix=migrate();
 assert.equal(prefix.ledgerEntries,231);
 const last=join(runtime,'sql',names.at(-1)),saved=readFileSync(last);
 writeFileSync(last,Buffer.concat([saved,Buffer.from('\nSELECT 1/0;\n')]));
 setManifest(names);
 const failure=migrate(false);
 assert.match(failure,/division by zero|MIGRATION_/i);
 assert.equal((await query('SELECT count(*)::int n FROM schema_migrations'))[0].n,231,
  'Failed final migration leaked ledger entry');
 writeFileSync(last,saved);
 const finish=migrate();
 assert.equal(finish.ledgerEntries,232);
 assert.equal(finish.applied,1);

 const body=(await query("SELECT pg_get_functiondef('public.g11_campaign_insert_owner()'::regprocedure) AS body,prosecdef FROM pg_proc WHERE oid='public.g11_campaign_insert_owner()'::regprocedure"))[0];
 assert.equal(body.prosecdef,false);
 assert.match(body.body,/FROM public\.pos_sms_owner_membership/);
 const acl=(await query("SELECT has_table_privilege('ozzyl_marketing_writer','public.shops','SELECT') AS table_read,has_any_column_privilege('ozzyl_marketing_writer','public.shops','SELECT') AS column_read,has_table_privilege('ozzyl_marketing_writer','public.pos_sms_owner_membership','SELECT') AS scoped_view"))[0];
 assert.deepEqual(acl,{table_read:false,column_read:false,scoped_view:true});
 const defaults=await query("SELECT table_name,column_name,column_default FROM information_schema.columns WHERE table_schema='public' AND (table_name,column_name) IN (('g11_campaigns','state'),('g11_campaigns','kill_switch'),('g11_marketing_provider_accounts','active'),('g11_shop_dispatch_policy','enabled'),('pos_sms_settings','enabled'))");
 assert.equal(defaults.length,5);
 const rls=await query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('pos_sms_settings','pos_sms_suppressions','pos_sms_outbox','pos_sms_delivery_receipts','pos_sms_attempts','customers','invoices','invoice_payments','invoice_order_returns','invoice_order_partial_returns','refund_records','showroom_emi_plans','showroom_emi_revisions','showroom_emi_installments','customer_invoice_shares')");
 assert.equal(rls.length,15);assert.ok(rls.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
 console.log('A2_232_EFFECTIVE_FUNCTION_ACL_RLS_PASS '+JSON.stringify({invoker:true,forceRls:rls.length,defaults:defaults.length,acl}));
 const client=new pg.Client({connectionString:url('v1qa'),connectionTimeoutMillis:5000});await client.connect();
 try{
   const sevenCatalog=await assertSevenEffectiveSqlCatalog(client);
   console.log('A2_232_SEVEN_EFFECTIVE_SQL_CATALOG_PASS '+JSON.stringify(sevenCatalog));
   const historical=await historicalPackViolationCounts(client);
   assertHistoricalPackClean(historical);
   const legacyDetector=await verifyHistoricalPackDetectorWithDisposableFixtures(client);
   console.log('A2_232_HISTORICAL_IMPORT_DETECTOR_PASS '+JSON.stringify({historical,legacyDetector}));
   const historicCosts=await historicalGrnCostCounts(client);
   assertHistoricalGrnCostReady(historicCosts);
   const legacyCosts=await verifyHistoricalGrnCostDiagnosticWithTemporaryFixtures(client);
   console.log('A2_232_HISTORICAL_GRN_COST_DETECTOR_PASS '+JSON.stringify({historicCosts,legacyCosts}));
  await client.query('BEGIN');
  await client.query('GRANT SELECT(id) ON public.shops TO ozzyl_marketing_writer');
  await client.query(readFileSync(join(root,'sql/review/a00_g11_marketing_scoped_owner_acl_UNNUMBERED.sql'),'utf8'));
  const x=(await client.query("SELECT has_table_privilege('ozzyl_marketing_writer','public.shops','SELECT') AS table_read,has_any_column_privilege('ozzyl_marketing_writer','public.shops','SELECT') AS column_read")).rows[0];
  console.log('A2_246_NEGATIVE_COLUMN_GRANT '+JSON.stringify(x));assert.deepEqual(x,{table_read:false,column_read:false});
 }finally{await client.query('ROLLBACK').catch(()=>undefined);await client.end();}

 const roleClient=new pg.Client({connectionString:url('v1qa'),connectionTimeoutMillis:5000});
 await roleClient.connect();
 try{
  for(const table of ['shops','memberships']){
   await roleClient.query('BEGIN');
   await roleClient.query('SET LOCAL ROLE ozzyl_marketing_writer');
   await assert.rejects(roleClient.query('SELECT * FROM public.'+table),(e)=>e.code==='42501');
   await roleClient.query('ROLLBACK');
  }
  await roleClient.query('BEGIN');
  await roleClient.query('SET LOCAL ROLE ozzyl_marketing_writer');
  const scoped=await roleClient.query('SELECT * FROM public.pos_sms_owner_membership');
  assert.equal(scoped.rowCount,0);
  await roleClient.query('ROLLBACK');
 }finally{await roleClient.query('ROLLBACK').catch(()=>undefined);await roleClient.end();}
 console.log('A2_232_NEGATIVE_RESTRICTED_ROLE_GLOBAL_ACCESS_DENIED_PASS');

 // A00 supplemental SQL-layer foreign-tenant writer probe (not HTTP-only).
 // Real synthetic shop owners exist only inside this disposable transaction.
 const boundary=new pg.Client({connectionString:url('v1qa'),connectionTimeoutMillis:5000});
 await boundary.connect();
 try{
  await boundary.query('BEGIN');
  const shopA=randomUUID(),shopB=randomUUID(),ownerA=randomUUID(),ownerB=randomUUID();
  for(const [id,label] of [[ownerA,'a'],[ownerB,'b']])
   await boundary.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'qa-hash',now())",
    [id,'sql-tenant-'+label+'-'+container+'@example.invalid','SQL tenant '+label]);
  for(const [id,owner,label] of [[shopA,ownerA,'a'],[shopB,ownerB,'b']])
   await boundary.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '1 day')",
    [id,'sql-'+label+'-'+container,'SQL only tenant '+label,owner]);
  const readLedger=async()=>{
   const rows={};
   for(const name of ['invoice_order_partial_returns','electronics_serial_events','audit_events'])
    rows[name]=(await boundary.query(`SELECT count(*)::int count,
     md5(coalesce(string_agg(md5(to_jsonb(t)::text),'|' ORDER BY md5(to_jsonb(t)::text)),'')) digest
     FROM public.${name} t`)).rows[0];
   return rows;
  };
  const before=await readLedger();
  const checked=(await boundary.query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('invoice_order_partial_returns','electronics_serial_events')")).rows;
  assert.equal(checked.length,2);
  assert.ok(checked.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
  await boundary.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
  await boundary.query('SET LOCAL ROLE ozzyl_app');
  assert.equal((await boundary.query('SELECT current_user AS actor')).rows[0].actor,'ozzyl_app');
  const forged=[
   ["INSERT INTO public.invoice_order_partial_returns(shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,1,0,'Foreign shop forgery')",
    [shopB,randomUUID(),randomUUID(),ownerB]],
   ["INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,note) VALUES($1,$2,'RETURNED',$3,'Foreign shop direct SQL event')",
    [shopB,randomUUID(),ownerB]]
  ];
  for(const [statement,params] of forged){
   await boundary.query('SAVEPOINT forbidden_sql');
   await assert.rejects(boundary.query(statement,params),
    e=>e.code==='42501'&&/row-level security|permission denied|tenant|principal/i.test(String(e.message)));
   await boundary.query('ROLLBACK TO SAVEPOINT forbidden_sql');
  }
  await boundary.query('RESET ROLE');
  assert.deepEqual(await readLedger(),before);
  console.log('A00_232_FOREIGN_SHOP_DIRECT_SQL_HEADER_AND_SERIAL_DENIED_PASS');
 }finally{await boundary.query('ROLLBACK').catch(()=>undefined);await boundary.end();}
 // Verify the same denial from a genuine runtime LOGIN session, rather than
 // inferring it from the migration owner's SET ROLE simulation above.
 const appLoginUrl=url('v1qa').replace('://postgres@','://ozzyl_app@');
 const appLogin=new pg.Client({connectionString:appLoginUrl,connectionTimeoutMillis:5000});
 await appLogin.connect();
 try{
  assert.deepEqual((await appLogin.query('SELECT session_user AS session,current_user AS current')).rows,
   [{session:'ozzyl_app',current:'ozzyl_app'}]);
  await appLogin.query('BEGIN');
  const localTenant=randomUUID(),foreignTenant=randomUUID();
  await appLogin.query("SELECT set_config('app.shop_id',$1,true)",[localTenant]);
  await appLogin.query('SAVEPOINT app_denied');
  await assert.rejects(appLogin.query('SET LOCAL ROLE ozzyl_g16_bill_poster'),
   e=>e.code==='42501','Runtime SQL login must not assume trusted poster');
  await appLogin.query('ROLLBACK TO SAVEPOINT app_denied');
  for(const [sql,params] of [
   ["INSERT INTO invoice_order_partial_returns(shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,1,0,'Foreign shop header')",
    [foreignTenant,randomUUID(),randomUUID(),randomUUID()]],
   ["INSERT INTO electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,note) VALUES($1,$2,'RETURNED',$3,'Foreign shop Serial')",
    [foreignTenant,randomUUID(),randomUUID()]]
  ]){
   await appLogin.query('SAVEPOINT app_denied');
   await assert.rejects(appLogin.query(sql,params),
    e=>e.code==='42501'&&/row-level security|permission denied|tenant|principal/i.test(String(e.message)));
   await appLogin.query('ROLLBACK TO SAVEPOINT app_denied');
  }
  // Call the installed SECURITY DEFINER successors through the genuine
  // ozzyl_app login: their effective current_user becomes the approved poster,
  // but a foreign shop must still be rejected at PostgreSQL SQL level.
  const fakeSession=randomUUID()+randomUUID();
  const forgeries=[
   ['full_sealed_loose_return',
    'SELECT public.g16_restore_original_full_tracked_return($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::bigint,$7::uuid,$8::uuid,$9::jsonb)',
    [foreignTenant,randomUUID(),randomUUID(),randomUUID(),fakeSession,1,null,randomUUID(),'[]']],
   ['nonstock_disposition',
    'SELECT public.g16_serial_nonstock_disposition($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::bigint,$8::text,$9::text,$10::text,$11::text,$12::boolean)',
    [foreignTenant,randomUUID(),randomUUID(),randomUUID(),randomUUID(),fakeSession,1,'HOLD','FAKE','QA-REF','Synthetic foreign tenant event',true]],
   ['joint_nonstock_salvage',
    'SELECT public.g16_restore_nonstock_tracked_serial($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::uuid,$7::text,$8::bigint,$9::text,$10::text,$11::text,$12::boolean)',
    [foreignTenant,randomUUID(),randomUUID(),randomUUID(),randomUUID(),randomUUID(),fakeSession,1,'FAKE','QA-REF','Synthetic foreign tenant salvage',true]]
  ];
  for(const [name,sql,params] of forgeries){
   await appLogin.query('SAVEPOINT secdef_denied');
   await assert.rejects(appLogin.query(sql,params),
    e=>e.code==='42501'&&/PRINCIPAL_DENIED/.test(String(e.message)),
    'Approved-writer SECDEF '+name+' must refuse a foreign app.shop_id');
   await appLogin.query('ROLLBACK TO SAVEPOINT secdef_denied');
  }
  console.log('A00_232_ACTUAL_APP_SESSION_APPROVED_POSTER_THREE_FOREIGN_TENANT_FUNCTIONS_DENIED_PASS');
  console.log('A00_232_ACTUAL_APP_SESSION_SQL_FOREIGN_TENANT_AND_TRUSTED_ROLE_DENIED_PASS');
 }finally{await appLogin.query('ROLLBACK').catch(()=>undefined);await appLogin.end();}
 const replay=migrate();
 assert.equal(replay.applied,0);
 assert.equal(replay.skipped,232);
 const post87=(await query('SELECT filename,checksum FROM schema_migrations ORDER BY filename'))
  .filter(x=>manifest.registered.some(r=>r.filename===x.filename))
  .map(x=>x.filename+':'+x.checksum);
 assert.deepEqual(post87,old87);
 const expected=['g11_rewards_accounts','g11_campaigns','commerce_held_carts',
  'g13_statement_imports','g13_statement_lines'];
 const relation=await query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname IN ("+
  expected.map(x=>"'"+x+"'").join(',')+")");
 const tableNames=new Set(relation.map(x=>x.relname));
 for(const n of expected.slice(1))assert.ok(tableNames.has(n),'Expected G11/G12/G13 table missing '+n);
 for(const x of relation)if(x.relname!=='g11_rewards_accounts')assert.ok(x.relforcerowsecurity,'FORCE RLS missing '+x.relname);
 const guard=await query("SELECT pg_get_functiondef('public.g16_tracked_refund_allocation_complete_guard()'::regprocedure) AS body");
 assert.match(guard[0].body,/G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED/);
 const refund=await query("SELECT pg_get_functiondef('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure) AS body");
 assert.match(refund[0].body,/EXCHANGE_CREDIT/);
 await query("UPDATE schema_migrations SET checksum=repeat('0',64) WHERE filename='001_init.sql'");
 const bad=migrate(false);
 assert.match(bad,/MIGRATION_CHECKSUM_MISMATCH/);
 await query("UPDATE schema_migrations SET checksum='"+manifest.registered[0].sha256+"' WHERE filename='001_init.sql'");
 const rest=migrate();
 assert.equal(rest.applied,0);
 run('docker',['exec',container,'pg_dump','-U','postgres','-Fc','-f','/tmp/v1qa.pgc','v1qa']);
 run('docker',['exec',container,'createdb','-U','postgres','v1restore']);
 run('docker',['exec',container,'pg_restore','-U','postgres','--no-owner','-d','v1restore','/tmp/v1qa.pgc']);
 assert.equal((await query('SELECT COUNT(*)::int n FROM schema_migrations','v1restore'))[0].n,232);
 // Effective-schema source coverage: compare seven excluded custody/COGS
  // candidates to actual final PostgreSQL function and trigger definitions.
  const sourceReview=JSON.parse(readFileSync(join(root,
    'docs/coordination/tasks/AGENT6-COMPLETE-V1-OMITTED-SQL-REVIEW-20261126.json'),'utf8'));
  const alternatives=sourceReview.reviewedPaths.filter(x=>x.disposition.endsWith('_SEMANTIC_REVIEW'));
  assert.equal(alternatives.length,7);
  const effectiveFunctions=new Set((await query(
    "SELECT DISTINCT proname FROM pg_proc WHERE pronamespace='public'::regnamespace")).map(x=>x.proname.toLowerCase()));
  const effectiveTriggers=new Set((await query(
    "SELECT tgname FROM pg_trigger WHERE NOT tgisinternal")).map(x=>x.tgname.toLowerCase()));
  const details=alternatives.map(x=>{
    const sql=readFileSync(join(root,x.path),'utf8');
    const functions=[...new Set([...sql.matchAll(
      /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-z_0-9]+)\s*\(/ig)].map(m=>m[1].toLowerCase()))];
    const triggers=[...new Set([...sql.matchAll(
      /CREATE\s+(?:CONSTRAINT\s+)?TRIGGER\s+([a-z_0-9]+)/ig)].map(m=>m[1].toLowerCase()))];
    return {path:x.path,sha256:x.sha256,declaredFunctions:functions,declaredTriggers:triggers,
      absentIn232:{functions:functions.filter(n=>!effectiveFunctions.has(n)),
        triggers:triggers.filter(n=>!effectiveTriggers.has(n))},
      overlappingNumberedWriterNames:x.overlappingNumberedWriterNames,
      semanticEquivalenceCertified:false};
  });
  // Pin effective installed guard alternatives as a review aid. Exact catalog
  // presence is not itself semantic proof, so admission remains HOLD.
  const requiredGuardFunctions=[
    'g16_restore_original_full_tracked_return',
    'g16_restore_original_sealed_full_return',
    'g16_restore_original_loose_full_return',
    'g16_serial_combined_partial_line_complete',
    'g16_partial_mixed_return_complete',
    'g16_serial_partial_return_evidence_guard',
    'g16_serial_nonstock_event_guard',
    'g16_serial_unit_custody_guard',
    'cogs_record_stock_movement'
  ];
  const guardFunctions=await query(
    "SELECT proname,pg_get_functiondef(oid) AS body FROM pg_proc"+
    " WHERE pronamespace='public'::regnamespace AND proname IN ("+
    requiredGuardFunctions.map(n=>"'"+n+"'").join(',')+")");
  const requiredGuardTriggers=[
    'g16_serial_combined_partial_line_complete',
    'g16_partial_mixed_return_complete',
    'serial_partial_return_evidence_guard'
  ];
  const guardTriggers=await query(
    "SELECT tgname,tgrelid::regclass::text AS attached_to,tgdeferrable,tginitdeferred,"+
    " pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE NOT tgisinternal"+
    " AND tgname IN ("+requiredGuardTriggers.map(n=>"'"+n+"'").join(',')+")");
  const functionProof=requiredGuardFunctions.map(n=>{
    const f=guardFunctions.find(x=>x.proname===n);
    return {name:n,present:!!f,
      keyInvariantMarkers:n==='g16_serial_combined_partial_line_complete'?
      {countBound:/received_count\s*<>\s*NEW\.received_quantity\s*\*\s*factor/i.test(f?.body??''),
       eventMatch:/event_received\s*<>\s*received_count/i.test(f?.body??''),
       replaySameTx:/pg_current_xact_id\(\)/i.test(f?.body??'')}:
      n==='g16_restore_original_full_tracked_return'?
      {sealedDispatch:/g16_restore_original_sealed_full_return/i.test(f?.body??''),
       looseDispatch:/g16_restore_original_loose_full_return/i.test(f?.body??'')}:
      undefined};
  });
  const triggerProof=requiredGuardTriggers.map(n=>{
    const t=guardTriggers.find(x=>x.tgname===n);
    return {name:n,present:!!t,attachedTo:t?.attached_to??null,
      deferred:t?.tginitdeferred??false,
      deferrable:t?.tgdeferrable??false};
  });
  // Fail the QA audit if these actual replacement constraints disappear. This
  // verifies installed structure only; positive/negative merchant flows still
  // require G16 owner acceptance.
  const mandatoryPartial=['g16_serial_combined_partial_line_complete',
    'g16_partial_mixed_return_complete'];
  for(const name of mandatoryPartial){
    const t=triggerProof.find(x=>x.name===name);
    assert.ok(t?.present && t.deferrable && t.deferred &&
      t.attachedTo==='invoice_order_partial_return_lines',
      'Required exact partial return deferred constraint trigger absent: '+name);
  }
  const evidenceTrigger=triggerProof.find(x=>x.name==='serial_partial_return_evidence_guard');
  assert.ok(evidenceTrigger?.present &&
    evidenceTrigger.attachedTo==='electronics_serial_partial_return_units',
    'Canonical per-unit evidence trigger missing');
  const countFunction=functionProof.find(x=>x.name==='g16_serial_combined_partial_line_complete');
  assert.ok(countFunction?.present &&
    Object.values(countFunction.keyInvariantMarkers??{}).every(Boolean),
    'Canonical serial partial exact-count proof missing from effective function');
  // The sealed and loose helper names exist, but the *current* full-return
  // public function need not delegate by literal name; no equivalence claimed.
  const effectiveAudit={schema:'FULL_NUMBERED_232_DISPOSABLE_PG18',historicalOriginals:87,
    migrationLedger:232,alternatives:details,
    activeReplacementCatalog:{functions:functionProof,triggers:triggerProof},
    productionSqlAuthorized:false,
    status:'REVIEW_REQUIRED_NOT_ADMITTED'};
  console.log('A2_232_CUSTODY_EFFECTIVE_SCHEMA_AUDIT_PASS '+JSON.stringify({
    checked:details.length,absentFunctions:details.reduce((n,x)=>n+x.absentIn232.functions.length,0),
    absentTriggers:details.reduce((n,x)=>n+x.absentIn232.triggers.length,0),
    status:effectiveAudit.status}));
  console.log('A2_232_CANONICAL_PG18_PASS '+JSON.stringify({
  baseline:original.ledgerEntries,prefix:prefix.ledgerEntries,
  failedStep:246,rolledBackTo:231,final:finish.ledgerEntries,replayed:replay.skipped,
  historicalHashesPreserved:87,checksumTamperDenied:true,
  restoredLedger:232,verifiedRelations:relation.map(x=>x.relname),
  marketingProviderActivated:false,productionSqlAuthorized:false}));
}catch(error){
 if(started){
  const log=invoke('docker',['logs','--tail','35',container],{timeout:12000});
  console.error('AGENT6_V1_PG18_DISPOSABLE_DIAGNOSTIC '+String(log.stderr||log.stdout).slice(-4200));
 }
 throw error;
}finally{
 if(started){
  const x=invoke('docker',['rm','-f',container],{timeout:30000});
  console.log('AGENT6_V1_DISPOSABLE_CLEANUP '+(x.status===0?'PASS':'FAILED '+x.stderr.slice(-500)));
 }
 rmSync(work,{recursive:true,force:true});
}
