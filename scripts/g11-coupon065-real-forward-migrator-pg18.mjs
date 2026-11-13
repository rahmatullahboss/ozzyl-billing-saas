/**
 * G11-065: execute the REAL src/migrate.ts 60->61 and replay contract,
 * including advisory-lock concurrency, in a disposable PostgreSQL 18.
 *
 * No production SQL/migration, credential, backup PUT, or feature activation.
 * The 60/61 manifest variants are exercised only inside a temporary
 * SOURCE sandbox, never written to the Git worktree or production schema.
 * All SQL dependencies are immutable source symlinks; candidate 065 is a
 * PRIVATE COPY and is deliberately tampered only inside the sandbox.
 */
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,copyFile,writeFile,symlink,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {
  expectedCouponLedger,auditCouponLedgerHistory,G11_COUPON_FILENAME,
  G11_COUPON_PINNED_SHA256
} from './g11-coupon065-ledger-proof.mjs';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const roleSha=x=>createHash('sha256').update(x).digest('hex');
const startAt=process.hrtime.bigint();
const report={status:'G11_065_FORWARD_MIGRATOR_QA_HOLD',
  productionDatabaseMutated:false,productionMigrationAttempted:false,
  releaseApproved:false,disposableContainerRemoved:false};
let container=null,temp=null,owner=null,stage='PRECHECK';

function exec(bin,args,{cwd=root,env=process.env,timeout=90000}={}){
  const r=spawnSync(bin,args,{cwd,env,timeout,encoding:'utf8',
    maxBuffer:2*1024*1024});
  if(r.error)throw Error('QA_COMMAND_UNAVAILABLE_'+bin);
  return {status:r.status??-1,stdout:r.stdout??'',stderr:r.stderr??''};
}
function checked(bin,args,options){
  const r=exec(bin,args,options);
  if(r.status!==0)throw Error('QA_COMMAND_FAILED_'+bin+'_'+args[0]);
  return r.stdout.trim();
}
function receipt(output){
  const obj=String(output).split(/\r?\n/).map(line=>{
    try{return JSON.parse(line);}catch{return null;}
  }).find(x=>x?.status==='MIGRATION_PASS');
  assert.ok(obj,'Real migration runner did not return MIGRATION_PASS');
  return obj;
}
function concurrentMigrate(shadow,env){
  return new Promise((done,reject)=>{
    const child=spawn(process.execPath,['--import','tsx',
      join(shadow,'src/migrate.ts')],{
      cwd:shadow,env,signal:AbortSignal.timeout(90000),
      stdio:['ignore','pipe','pipe']
    });
    let stdout='',stderr='';
    child.stdout.on('data',part=>{stdout+=String(part).slice(0,32768);});
    child.stderr.on('data',part=>{stderr+=String(part).slice(0,32768);});
    child.once('error',reject);
    child.once('close',(code)=>done({status:code,stdout,stderr}));
  });
}
function runner(shadow,env){
  return exec(process.execPath,['--import','tsx',
    join(shadow,'src/migrate.ts')],{cwd:shadow,env,timeout:90000});
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
try{
  assert.equal(process.env.G11_COUPON065_FORWARD_MIGRATOR_QA,'YES',
    'Explicit disposable-only migration rehearsal required');
  assert.notEqual(process.env.NODE_ENV,'production');
  assert.ok(!process.env.GITHUB_ACTIONS&&!process.env.CI,
    'No remote CI or runner is allowed for this rehearsal');
  assert.match(process.env.G11_COUPON065_EXPECTED_SHA??'',/^[a-f0-9]{40}$/);
  assert.equal(checked('git',['rev-parse','HEAD']),
    process.env.G11_COUPON065_EXPECTED_SHA,'QA source SHA mismatch');
  const manifest=await expectedCouponLedger(root);
  assert.ok([60,61].includes(manifest.manifestCount),
    'Only original 60 or reviewed 61-source release manifest allowed');
  const sourceRegistered=manifest.manifestCount===61;
  assert.equal(manifest.candidateSha256,G11_COUPON_PINNED_SHA256);
  const officialManifest=await readFile(join(root,'src/migration-manifest.ts'),'utf8');
  const anchor="'064_membership_row_lock_anchor.sql'\n";
  if(!sourceRegistered)assert.equal(officialManifest.split(anchor).length,2,
    'Cannot safely derive isolated 61 manifest');
  else assert.ok(officialManifest.includes("'064_membership_row_lock_anchor.sql',"),
    'Registered manifest must preserve 064 historical anchor');
  const qaManifest=sourceRegistered?officialManifest:officialManifest.replace(anchor,
    "'064_membership_row_lock_anchor.sql',\n  '"+
    G11_COUPON_FILENAME+"'\n");
  const baselineManifest=sourceRegistered?
    officialManifest.replace("  '"+G11_COUPON_FILENAME+"'\n",''):
    officialManifest;
  assert.notEqual(baselineManifest,qaManifest,
    'Cannot derive 60-history and 61-release manifest pair');
  temp=await mkdtemp(join(tmpdir(),'g11-065-real-migrator-qa-'));
  const shadow=join(temp,'source');
  await mkdir(join(shadow,'src'),{recursive:true});
  await mkdir(join(shadow,'sql'),{recursive:true});
  await writeFile(join(shadow,'package.json'),JSON.stringify({type:'module'}));
  // These copies are the exact production migrator and config under test.
  for(const file of ['migrate.ts','config.ts'])
    await copyFile(join(root,'src',file),join(shadow,'src',file));
  await writeFile(join(shadow,'src/migration-manifest.ts'),qaManifest);
  // Only historical SQL is symlinked read-only. The 065 copy is isolated.
  for(const name of manifest.names)
    await symlink(join(root,'sql',name),join(shadow,'sql',name));
  const canonical065=await readFile(join(root,'sql',G11_COUPON_FILENAME));
  assert.equal(roleSha(canonical065),G11_COUPON_PINNED_SHA256);
  const copied065=join(shadow,'sql',G11_COUPON_FILENAME);
  await writeFile(copied065,canonical065);
  await symlink(join(root,'node_modules'),join(shadow,'node_modules'),'dir');

  const id=randomBytes(6).toString('hex');
  container='ozzyl-g11-065-migrator-'+id;
  const ownerPass=randomBytes(24).toString('hex');
  const appPass=randomBytes(24).toString('hex');
  stage='ISOLATED_DOCKER_START';
  checked('docker',['run','-d','--rm','--pull=never','--name',container,
    '--label','ozzyl.qa=g11_065_real_migrator',
    '--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_DB=ozzyl_billing',
    '-e','POSTGRES_PASSWORD='+ownerPass,'postgres:18-alpine']);
  const port=/127\.0\.0\.1:(\d+)/.exec(checked('docker',
    ['port',container,'5432/tcp']))?.[1];
  assert.ok(port,'Disposable PostgreSQL port not assigned');
  const host='127.0.0.1:'+port+'/ozzyl_billing';
  const ownerUrl='postgres://ozzyl_owner:'+ownerPass+'@'+host;
  const appUrl='postgres://ozzyl_app:'+appPass+'@'+host;
  const env={...process.env,NODE_ENV:'test',
    DATABASE_OWNER_URL:ownerUrl,DATABASE_URL:appUrl,
    DATABASE_APP_PASSWORD:appPass,AUTH_SESSION_DATABASE_URL:'',
    AUTH_CONTROL_DATABASE_URL:'',CONSENT_WRITER_DATABASE_URL:'',
    CASH_REFUND_DATABASE_URL:'',DEALER_PLATFORM_ENABLED:'false',
    DEALER_DATABASE_URL:''};
  for(let i=0;i<90;i++){
    try{
      owner=new pg.Client({connectionString:ownerUrl,
        connectionTimeoutMillis:1200});
      await owner.connect();break;
    }catch{
      await owner?.end().catch(()=>undefined);
      owner=null;await wait(150);
    }
  }
  assert.ok(owner,'Isolated PostgreSQL 18 unavailable');
  assert.ok(Number((await owner.query('SHOW server_version_num'))
    .rows[0].server_version_num)>=180000);

  stage='APPLY_REAL_CANONICAL_60';
  await writeFile(join(shadow,'src/migration-manifest.ts'),baselineManifest);
  const base=runner(shadow,env);
  await writeFile(join(shadow,'src/migration-manifest.ts'),qaManifest);
  assert.equal(base.status,0,'Real 60 migration failed');
  assert.deepEqual([
    receipt(base.stdout).applied,receipt(base.stdout).ledgerEntries
  ],[60,60]);
  const baseline=await owner.query('SELECT filename,checksum FROM schema_migrations');
  assert.equal(baseline.rowCount,60);
  const baselineProof=auditCouponLedgerHistory(baseline.rows,
    {...manifest,manifestCount:60,sourceCandidateRegistered:false});
  assert.equal(baselineProof.status,'G11_065_EXACT_60_PREFIX_PREINSTALL');

  // Deliberately fail AFTER all 065 DDL, while the official migrator is in
  // one transaction. Every 065 table/role/ledger row must roll back atomically.
  stage='INJECT_065_SQL_FAILURE_AND_ROLLBACK';
  await writeFile(copied065,Buffer.concat([canonical065,
    Buffer.from("\nDO $g11qa$ BEGIN RAISE EXCEPTION 'G11_065_QA_INJECTED'; END $g11qa$;\n")]));
  const bad=runner(shadow,env);
  assert.notEqual(bad.status,0,'Injected DDL error unexpectedly committed');
  const state=await owner.query(`SELECT
    (SELECT COUNT(*)::int FROM schema_migrations) AS ledger,
    to_regclass('public.g11_coupon_offers') IS NULL AS offers_absent,
    NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_coupon_writer')
      AS writer_absent`);
  assert.equal(state.rows[0].ledger,60);
  assert.equal(state.rows[0].offers_absent,true);
  assert.equal(state.rows[0].writer_absent,true);
  await writeFile(copied065,canonical065);

  stage='CONCURRENT_REAL_60_TO_61_ADVISORY_LOCK';
  const runs=await Promise.all([
    concurrentMigrate(shadow,env),concurrentMigrate(shadow,env)
  ]);
  assert.ok(runs.every(x=>x.status===0),
    'Concurrent migration failed; no automatic SQL retry allowed');
  const r1=receipt(runs[0].stdout),r2=receipt(runs[1].stdout);
  assert.deepEqual([r1.applied,r2.applied].sort((a,b)=>a-b),[0,1]);
  assert.ok(runs.every(x=>x.status===0&&x.stderr.length<100_000));
  assert.ok([r1,r2].every(r=>r.ledgerEntries===61));
  const after=await owner.query(
    'SELECT filename,checksum FROM schema_migrations ORDER BY filename');
  const releasedManifest={...manifest,manifestCount:61,
    sourceCandidateRegistered:true};
  assert.equal(auditCouponLedgerHistory(after.rows,releasedManifest).status,
    'G11_065_EXACT_LEDGER_INSTALLED');
  const rls=await owner.query(`SELECT
    (SELECT COUNT(*)::int FROM pg_class WHERE relkind='r'
      AND relname IN('g11_coupon_offers','g11_coupon_redemptions',
        'g11_coupon_reversals') AND relrowsecurity AND relforcerowsecurity)
      AS forced,
    (SELECT COUNT(*)::int FROM pg_trigger WHERE tgname IN(
      'g11_coupon_closed_invoice_requires_compensation',
      'g11_coupon_partial_event_requires_compensation')
      AND tgdeferrable AND tginitdeferred AND tgenabled IN ('O','A')) AS guards,
    (SELECT COUNT(*)::int FROM pg_roles WHERE rolname='ozzyl_coupon_writer'
      AND NOT rolcanlogin AND NOT rolbypassrls AND NOT rolsuper) AS writer`);
  assert.deepEqual(Object.values(rls.rows[0]),[3,2,1]);

  stage='REAL_61_NO_OP_REPLAY';
  const replay=runner(shadow,env);
  assert.equal(replay.status,0,'Real migration replay failed');
  assert.deepEqual([receipt(replay.stdout).applied,
    receipt(replay.stdout).skipped,receipt(replay.stdout).ledgerEntries],
    [0,61,61]);

  stage='TAMPERED_065_REPLAY_REJECTED';
  await writeFile(copied065,Buffer.concat([canonical065,
    Buffer.from('\n-- tampered candidate must be rejected\n')]));
  const tampered=runner(shadow,env);
  assert.notEqual(tampered.status,0,
    'Modified 065 checksum must be rejected by the real migrator');
  assert.ok(tampered.stderr.includes('MIGRATION_CHECKSUM_MISMATCH'),
    'Expected exact candidate checksum replay rejection');
  await writeFile(copied065,canonical065);

  stage='CONFLICTING_065_NAMESPACE_REJECTED';
  const collided=qaManifest.replace(
    "'"+G11_COUPON_FILENAME+"'",
    "'065_competing_agent_settlement.sql'");
  assert.notEqual(collided,qaManifest);
  await writeFile(join(shadow,'src/migration-manifest.ts'),collided);
  await writeFile(join(shadow,'sql/065_competing_agent_settlement.sql'),
    'SELECT 1;\n');
  const conflict=runner(shadow,env);
  assert.notEqual(conflict.status,0,
    'Conflicting migration number must be rejected before DDL');
  assert.ok(conflict.stderr.includes('MIGRATION_NAMESPACE_CONFLICT'),
    'Expected migration namespace mismatch');
  await writeFile(join(shadow,'src/migration-manifest.ts'),qaManifest);

  stage='HISTORICAL_LEDGER_TAMPER_REJECTED';
  const canonicalName=manifest.names[7];
  const historyHash=manifest.checksums.get(canonicalName);
  await owner.query('UPDATE schema_migrations SET checksum=$1 WHERE filename=$2',
    ['0'.repeat(64),canonicalName]);
  const historicalTamper=runner(shadow,env);
  assert.notEqual(historicalTamper.status,0);
  assert.ok(historicalTamper.stderr.includes('MIGRATION_CHECKSUM_MISMATCH'));
  await owner.query('UPDATE schema_migrations SET checksum=$1 WHERE filename=$2',
    [historyHash,canonicalName]);
  const finalRows=await owner.query('SELECT filename,checksum FROM schema_migrations');
  assert.equal(auditCouponLedgerHistory(finalRows.rows,releasedManifest).status,
    'G11_065_EXACT_LEDGER_INSTALLED');

  report.status='G11_065_REAL_FORWARD_MIGRATOR_PG18_PASS';
  Object.assign(report,{
    sourceSha:process.env.G11_COUPON065_EXPECTED_SHA,
    canonicalMigratorApplied:60,candidateMigrationViaActualMigrator:1,
    installedLedgerCount:61,concurrentAdvisoryLockSerialized:true,
    injectedSqlFailureRolledBackAllCandidateDdl:true,
    replayApplied:0,replaySkipped:61,
    modifiedCandidateSqlDenied:true,conflicting065NamespaceDenied:true,
    tamperedHistoricalChecksumDenied:true,
    verifiedForceRlsTables:3,verifiedDeferredFinanceTriggers:2,
    couponWriterNoLogin:true,
    candidateSqlSha256:G11_COUPON_PINNED_SHA256,
    sourceCandidateRegistered:sourceRegistered,
    productionSchemaUntouched:true
  });
}catch(error){
  process.exitCode=1;
  report.stage=stage;
  report.failureCode=error?.code??null;
  report.error=String(error?.message??error).slice(0,210);
}finally{
  await owner?.end().catch(()=>undefined);
  if(container){
    const stop=exec('docker',['rm','-f',container],{timeout:30000});
    report.disposableContainerRemoved=stop.status===0;
    if(stop.status!==0)process.exitCode=1;
  }
  if(temp){
    try{await rm(temp,{recursive:true,force:true});}
    catch{process.exitCode=1;report.tempCleanup=false;}
  }
  report.durationMs=Math.round(Number(process.hrtime.bigint()-startAt)/1e6);
  console.log(JSON.stringify(report));
}
