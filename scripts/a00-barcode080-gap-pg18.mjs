/**
 * A00: prove the exact live 001–065 + independently installed 080 lineage
 * can be safely upgraded to canonical 66 migrations in LOCAL PG18.
 *
 * A00_BARCODE080_GAP_LOCAL_ONLY=YES A00_BARCODE080_EXPECTED_SHA=<HEAD> \
 * NODE_ENV=test node --import tsx scripts/a00-barcode080-gap-pg18.mjs --isolated-only
 *
 * Never uses production config, shared DB, R2, billing/payment providers or
 * a production role. Deliberately corrupts a checksum ONLY inside throwaway DB
 * to certify fail-closed/ROLLBACK before the legitimate upgrade/replay.
 */
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {verifyRestoredArchiveMigrationPrefix} from './cp88-archive-migration-prefix.mjs';
import {assertMigrationCommandResults,verifyMigrationLedger}
  from './cp87-backup-evidence.mjs';

assert.equal(process.env.A00_BARCODE080_GAP_LOCAL_ONLY,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.argv[2],'--isolated-only');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'GitHub Actions cannot run local recovery QA');
assert.match(process.env.A00_BARCODE080_EXPECTED_SHA??'',/^[a-f0-9]{40}$/);
function command(bin,args,env=process.env,throwOnError=true){
  const r=spawnSync(bin,args,{cwd:process.cwd(),env,encoding:'utf8',timeout:110000,
    maxBuffer:4*1024*1024});
  if(r.error || (throwOnError && r.status!==0))
    throw Error('A00_080_LOCAL_COMMAND_FAILED_'+bin+'_'+args[0]);
  return r;
}
const sourceSha=command('git',['rev-parse','HEAD']).stdout.trim();
assert.equal(sourceSha,process.env.A00_BARCODE080_EXPECTED_SHA);
assert.equal(command('git',['status','--porcelain']).stdout.trim(),'',
  'Exact source must be clean');
assert.equal(MIGRATION_FILES.length,71);
assert.deepEqual(MIGRATION_FILES.slice(60),[
  '065_g11_coupon_financial_ledger.sql',
  '066_storefront_requests.sql','067_warranty_management.sql',
  '068_g07_cycle_count.sql','069_g08_product_variants.sql',
  '080_product_manufacturer_barcode_aliases.sql',
  '081_retail_smart_pack_groups.sql',
  '082_storefront_courier.sql','083_storefront_custom_domains.sql',
  '084_merchant_pathao_courier.sql','085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql'
]);
const sql=await Promise.all(MIGRATION_FILES.map(async filename=>{
  const source=await readFile(new URL('../sql/'+filename,import.meta.url),'utf8');
  return {filename,source,checksum:createHash('sha256').update(source).digest('hex')};
}));
const tag=randomBytes(5).toString('hex'),container='ozzyl-a00-080-gap-'+tag;
const secret=randomBytes(24).toString('hex'),appSecret=randomBytes(24).toString('hex');
let started=false,owner=null,stage='START';
const parse=(raw)=>raw.split(/\r?\n/).map(line=>{
  try{return JSON.parse(line);}catch{return null;}
}).find(value=>value?.status==='MIGRATION_PASS');
try{
  stage='DOCKER_START';
  command('docker',['run','--rm','-d','--pull=never','--name',container,
    '--label','ozzyl.qa=barcode080-gap','--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '-e','POSTGRES_DB=ozzyl_billing','-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_PASSWORD='+secret,'postgres:18-alpine']);
  started=true;
  assert.equal(command('docker',['inspect','--format',
    '{{index .Config.Labels "ozzyl.qa"}}',container]).stdout.trim(),'barcode080-gap');
  const port=/127\.0\.0\.1:(\d+)/.exec(
    command('docker',['port',container,'5432/tcp']).stdout)?.[1];
  assert.ok(port);
  const ownerUrl='postgres://ozzyl_owner:'+secret+'@127.0.0.1:'+port+'/ozzyl_billing';
  const appUrl='postgres://ozzyl_app:'+appSecret+'@127.0.0.1:'+port+'/ozzyl_billing';
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
    DATABASE_URL:appUrl,DATABASE_APP_PASSWORD:appSecret,
    CASH_REFUND_DATABASE_URL:'',AUTH_CONTROL_DATABASE_URL:'',
    AUTH_SESSION_DATABASE_URL:'',DEALER_DATABASE_URL:'',CONSENT_WRITER_DATABASE_URL:'',
    OZZYL_G10_EXCHANGE_ENABLED:'false',OZZYL_G12_HOLD_ENABLED:'false'};
  stage='PG18_CONNECT';
  for(let i=0;i<150;i++){
    try{
      owner=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:750});
      await owner.connect();break;
    }catch{
      await owner?.end().catch(()=>undefined);owner=null;
      await new Promise(resolve=>setTimeout(resolve,200));
    }
  }
  assert.ok(owner,'isolated PostgreSQL 18 unavailable');
  const version=Number((await owner.query('SHOW server_version_num')).rows[0].server_version_num);
  assert.ok(version>=180000&&version<190000);
  stage='RECREATE_EXACT_62_LIVE_HISTORY';
  await owner.query('BEGIN');
  try{
    await owner.query("CREATE ROLE ozzyl_app LOGIN PASSWORD '"+appSecret+
      "' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE");
    await owner.query(`CREATE TABLE schema_migrations (
      filename TEXT PRIMARY KEY,
      checksum TEXT NOT NULL CHECK(checksum ~ '^[a-f0-9]{64}$'),
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      baselined BOOLEAN NOT NULL DEFAULT false
    )`);
    for(const index of [...Array(61).keys(),65]){
      const file=sql[index];
      await owner.query(file.source);
      await owner.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',
        [file.filename,file.checksum]);
    }
    await owner.query('COMMIT');
  }catch(error){await owner.query('ROLLBACK');throw error;}
  const prefix=(await owner.query(
    'SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
  assert.equal(prefix.length,62);
  assert.equal(prefix.at(-1).filename,'080_product_manufacturer_barcode_aliases.sql');
  const archive=verifyRestoredArchiveMigrationPrefix(
    prefix,MIGRATION_FILES,sql.map(x=>x.checksum));
  assert.equal(archive.preUpgradeBarcode080EarlyVerified,true);
  const firstRole=(await owner.query(`SELECT c.relrowsecurity AS rls,
    c.relforcerowsecurity AS forced
    FROM pg_class c WHERE c.oid='public.product_barcode_aliases'::regclass`)).rows[0];
  assert.deepEqual(firstRole,{rls:true,forced:true});
  stage='TAMPERED_080_CHECKSUM_MUST_ROLL_BACK';
  await owner.query("UPDATE schema_migrations SET checksum=$1 WHERE filename=$2",[
    '0'.repeat(64),'080_product_manufacturer_barcode_aliases.sql']);
  const denial=command(process.execPath,['--import','tsx','src/migrate.ts'],env,false);
  assert.notEqual(denial.status,0,'forged 080 checksum was accepted');
  assert.match(denial.stderr,/MIGRATION_CHECKSUM_MISMATCH/,
    'checksum rejection must be attributable to the pinned mismatch');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM schema_migrations'))
    .rows[0].n,62,'failed migration must not partially apply DDL');
  await owner.query("UPDATE schema_migrations SET checksum=$1 WHERE filename=$2",[
    sql[65].checksum,'080_product_manufacturer_barcode_aliases.sql']);
  stage='TRUE_FORWARD_066_TO_069_AND_081';
  const first=parse(command(process.execPath,['--import','tsx','src/migrate.ts'],env).stdout);
  assert.deepEqual({applied:first?.applied,skipped:first?.skipped,entries:first?.ledgerEntries},
    {applied:9,skipped:62,entries:71});
  stage='REPLAY_EXACT';
  const second=parse(command(process.execPath,['--import','tsx','src/migrate.ts'],env).stdout);
  assert.deepEqual({applied:second?.applied,skipped:second?.skipped,
    entries:second?.ledgerEntries},{applied:0,skipped:71,entries:71});
  assertMigrationCommandResults([first,second],MIGRATION_FILES.length);
  const final=(await owner.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
  verifyMigrationLedger(final,MIGRATION_FILES,sql.map(x=>x.checksum));
  const preserved=(await owner.query(`SELECT
    to_regclass('public.product_barcode_aliases') IS NOT NULL AS barcode,
    to_regclass('public.catalog_product_variants') IS NOT NULL AS variants,
    to_regclass('public.inventory_cycle_counts') IS NOT NULL AS cycles`)).rows[0];
  assert.equal(preserved.barcode,true);
  assert.equal(preserved.variants,true);
  assert.equal(preserved.cycles,true);
  assert.equal((await owner.query("SELECT to_regclass('public.retail_scan_groups') IS NOT NULL AS installed")).rows[0].installed,true);
  const postRole=(await owner.query(`SELECT relrowsecurity AS rls,
    relforcerowsecurity AS forced FROM pg_class
    WHERE oid='public.product_barcode_aliases'::regclass`)).rows[0];
  assert.deepEqual(postRole,firstRole);
  console.log(JSON.stringify({
    status:'A00_BARCODE080_LIVE_ORDER_FORWARD_PG18_PASS',sourceSha,
    originalHistoryEntries:62,originalCoupon065AndBarcode080Sha256Verified:true,
    checksumCorruptionDenied:true,failedAttemptLedgerUnchanged:true,
    forwardApplied:9,forwardSkipped:62,
    replayApplied:0,replaySkipped:71,finalLedgerEntries:71,
    barcodeForcedRlsPreserved:true,productionChanged:false,
    offsiteR2RestoreCertified:false,productionGo:false
  }));
}catch(error){
  console.error(JSON.stringify({status:'A00_BARCODE080_LIVE_ORDER_FORWARD_PG18_FAIL',
    stage,productionChanged:false,error:String(error?.message||error).slice(0,190)}));
  process.exitCode=1;
}finally{
  await owner?.end().catch(()=>undefined);
  if(started){
    const r=command('docker',['rm','-f','-v',container],process.env,false);
    if(r.status!==0){
      console.error('A00_BARCODE080_QA_DISPOSABLE_CLEANUP_REQUIRED');
      process.exitCode=1;
    }
  }
}
