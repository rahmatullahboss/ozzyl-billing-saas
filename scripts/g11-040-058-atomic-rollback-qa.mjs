/**
 * G11 cutover atomicity proof on a throwaway, loopback-only PG18 Docker cluster.
 * Baseline exactly the 35 historic POS migrations, sabotage the last (058)
 * function name, prove 040-057 are ROLLED BACK, remove the sabotage and replay
 * the unmodified authoritative owner migrator all the way to 054 entries.
 * No production, production backup, network billing endpoint or real user.
 */
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

assert.equal(process.env.G11_CUTOVER_LOCAL_ONLY,'YES','explicit isolated-only QA opt in');
assert.ok(process.env.NODE_ENV!=='production'&&!process.env.CI&&!process.env.GITHUB_ACTIONS);
const sha=process.env.G11_CUTOVER_EXPECTED_SHA??'';
assert.match(sha,/^[0-9a-f]{40}$/);
function run(program,args,{env=process.env,timeout=90000}={}){
  const r=spawnSync(program,args,{cwd:process.cwd(),encoding:'utf8',
    maxBuffer:4*1024*1024,timeout,env});
  return {exit:r.status,error:r.error?.code,stdout:r.stdout??'',stderr:r.stderr??''};
}
const git=run('git',['rev-parse','HEAD']);
assert.equal(git.exit,0);assert.equal(git.stdout.trim(),sha);
assert.equal(MIGRATION_FILES.length,55);
assert.equal(MIGRATION_FILES[34],'039_supplier_paid_return_receivables.sql');
assert.equal(MIGRATION_FILES[35],'040_dealer_control_plane.sql');
assert.deepEqual(MIGRATION_FILES.slice(-2),[
  '058_dealer_verified_identity_lock.sql','059_marketing_consent_authority_row_locks.sql']);
const rnd=randomBytes(8).toString('hex'),container='ozzyl-g11-cutover-rollback-'+rnd;
const pass=randomBytes(24).toString('hex'),appPass=randomBytes(24).toString('hex');
let started=false,client=null,removed=false,stage='PREPARE';
let report={status:'G11_CUTOVER_ATOMICITY_NOT_RUN',sha,productionMutated:false};
function check(program,args,opts){
  const r=run(program,args,opts);
  if(r.exit!==0||r.error)
    throw Error('CUTOVER_COMMAND_FAILED:'+program+':'+args[0]+':'+String(r.error??r.exit));
  return r.stdout.trim();
}
try{
  stage='START_LOCAL_DOCKER';
  check('docker',['run','--rm','-d','--pull=never','--name',container,
    '--label','ozzyl.qa=g11-cutover',
    '--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '-e','POSTGRES_DB=ozzyl_billing','-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_PASSWORD='+pass,'postgres:18-alpine'],{timeout:45000});
  started=true;
  assert.equal(check('docker',['inspect','--format',
    '{{index .Config.Labels "ozzyl.qa"}}',container]),'g11-cutover');
  const portText=check('docker',['port',container,'5432/tcp']);
  const match=/127\.0\.0\.1:(\d+)/.exec(portText);
  assert.ok(match,'localhost-only binding required');
  const port=Number(match[1]);
  for(let i=0;i<75;i++){
    try{
      client=new pg.Client({host:'127.0.0.1',port,database:'ozzyl_billing',
        user:'ozzyl_owner',password:pass,connectionTimeoutMillis:1300});
      await client.connect();break;
    }catch{
      await client?.end().catch(()=>undefined);client=null;
      await new Promise(resolve=>setTimeout(resolve,130));
    }
  }
  assert.ok(client,'no isolated PG18');
  const version=await client.query("SELECT current_setting('server_version_num')::int AS n");
  assert.ok(version.rows[0].n>=180000&&version.rows[0].n<190000);
  stage='BASELINE_35';
  await client.query('BEGIN');
  try{
    await client.query(`CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${appPass}'`);
    await client.query(`CREATE TABLE public.schema_migrations(
      filename TEXT PRIMARY KEY, checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      baselined BOOLEAN NOT NULL DEFAULT false
    )`);
    for(const filename of MIGRATION_FILES.slice(0,35)){
      const sql=readFileSync('sql/'+filename,'utf8');
      await client.query(sql);
      await client.query('INSERT INTO public.schema_migrations(filename,checksum) VALUES($1,$2)',
        [filename,createHash('sha256').update(sql).digest('hex')]);
    }
    await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}
  const prefix=await client.query('SELECT count(*)::int AS n FROM public.schema_migrations');
  assert.equal(prefix.rows[0].n,35);
  const canonicalInvoice=await client.query(
    "SELECT has_table_privilege('ozzyl_app','public.invoices','SELECT') AS select_ok");
  assert.equal(canonicalInvoice.rows[0].select_ok,true);
  stage='INJECT_058_COLLISION';
  await client.query(`CREATE FUNCTION public.dealer_lock_verified_user(uuid)
    RETURNS boolean LANGUAGE sql AS 'SELECT false'`);
  const env={...process.env,NODE_ENV:'test',
    DATABASE_OWNER_URL:'postgres://ozzyl_owner:'+pass+'@127.0.0.1:'+port+'/ozzyl_billing',
    DATABASE_URL:'postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+port+'/ozzyl_billing',
    DATABASE_APP_PASSWORD:appPass,
    CASH_REFUND_DATABASE_URL:'',DEALER_PLATFORM_ENABLED:'false',DEALER_DATABASE_URL:''};
  stage='EXPECT_LATE_FAILURE';
  const failed=run(process.execPath,['--import','tsx','src/migrate.ts'],{env});
  assert.notEqual(failed.exit,0,'sabotaged last SQL unexpectedly committed');
  assert.match(failed.stderr,/dealer_lock_verified_user|already exists|42723/i,
    'unexpected migrator failure: must be the intentionally sabotaged 058');
  stage='VERIFY_FULL_ROLLBACK';
  const afterFail=await client.query(`SELECT
    (SELECT count(*)::int FROM public.schema_migrations) AS count,
    to_regclass('public.dealers') IS NOT NULL AS dealer_exists,
    to_regclass('public.marketing_consent_events') IS NOT NULL AS consent_exists,
    EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_dealer_platform') AS platform_exists`);
  const f=afterFail.rows[0];
  assert.equal(f.count,35,'owner migration partially committed');
  assert.equal(f.dealer_exists,false,'040 DDL leaked after 058 failure');
  assert.equal(f.consent_exists,false,'054 DDL leaked after 058 failure');
  assert.equal(f.platform_exists,false,'057 role leaked after 058 failure');
  const appAfter=await client.query(
    "SELECT has_table_privilege('ozzyl_app','public.invoices','SELECT') AS select_ok");
  assert.equal(appAfter.rows[0].select_ok,true,'rollback broke POS invoice SELECT');
  stage='RECOVER_AND_APPLY_ALL_20';
  await client.query('DROP FUNCTION public.dealer_lock_verified_user(uuid)');
  const recovered=run(process.execPath,['--import','tsx','src/migrate.ts'],{env});
  assert.equal(recovered.exit,0,'canonical migrator did not recover after clearing fault');
  const applied=recovered.stdout.trim().split('\n').map(x=>{try{return JSON.parse(x)}catch{return null}})
    .find(x=>x?.status==='MIGRATION_PASS');
  assert.ok(applied,'no migration success receipt');
  assert.deepEqual([applied.applied,applied.skipped,applied.ledgerEntries],[20,35,55]);
  stage='REPLAY_AND_ROLE_VALIDATE';
  const replay=run(process.execPath,['--import','tsx','src/migrate.ts'],{env});
  assert.equal(replay.exit,0);
  const rp=replay.stdout.trim().split('\n').map(x=>{try{return JSON.parse(x)}catch{return null}})
    .find(x=>x?.status==='MIGRATION_PASS');
  assert.deepEqual([rp.applied,rp.skipped,rp.ledgerEntries],[0,55,55]);
  const role=await client.query(`SELECT
    to_regclass('public.dealers') IS NOT NULL AS dealer_exists,
    EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_dealer_platform'
      AND NOT rolcanlogin AND NOT rolbypassrls) AS no_login_group,
    has_table_privilege('ozzyl_app','public.dealers','SELECT') AS leaked_dealer_read,
    has_table_privilege('ozzyl_app','public.invoices','SELECT') AS invoices_ok`);
  const g=role.rows[0];
  assert.ok(g.dealer_exists&&g.no_login_group&&!g.leaked_dealer_read&&g.invoices_ok);
  Object.assign(report,{status:'G11_040_058_ATOMIC_ROLLBACK_RECOVERY_PASS',
    baselineRecorded:35,intentionallyFailedMigration:'058',
    afterFailureLedgerEntries:35,
    leakedDealerTables:false,leakedConsentTables:false,leakedPlatformRole:false,
    ordinaryBillingRightsPreserved:true,recoveredApplied:20,replayedSkipped:55,
    noLiveWrites:true});
}catch(e){
  report.status='G11_CUTOVER_ATOMICITY_HOLD';
  report.failureStage=stage;
  report.reason=String(e?.message??e).slice(0,160);
  process.exitCode=1;
}finally{
  if(client)await client.end().catch(()=>undefined);
  if(started){
    try{
      const label=check('docker',['inspect','--format',
        '{{index .Config.Labels "ozzyl.qa"}}',container]);
      assert.equal(label,'g11-cutover');
      check('docker',['rm','-f',container]);removed=true;
    }catch{
      report.cleanupHold=true;process.exitCode=1;
    }
  }
}
report.disposableDockerRemoved=removed;
console.log(JSON.stringify(report));
