/**
 * A13/F6 — disposable PostgreSQL 18 migration + transaction failure injection.
 *
 * Runs only with an exact clean source SHA and explicit local QA opt-in.
 * Creates a random, tmpfs-backed Docker database on 127.0.0.1 only.
 * Never connects to production PostgreSQL, a shared developer database, R2,
 * a payment provider or a message/notification service.
 *
 * Usage: A13_F6_PG_QA_LOCAL_ONLY=YES A13_F6_EXPECTED_SHA=<HEAD> \\
 *        node --import tsx scripts/agent13-f6-pg18-qa.mjs
 */
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {DB_TRANSACTION_LIMITS} from '../src/db-transaction-policy.js';
import {verifyRestoredFinanceIntegrity} from './verify-finance-integrity.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const expected=process.env.A13_F6_EXPECTED_SHA??'';
if(process.env.A13_F6_PG_QA_LOCAL_ONLY!=='YES' ||
  process.env.CI || process.env.GITHUB_ACTIONS || process.env.NODE_ENV==='production')
  throw Error('A13_F6_DISPOSABLE_LOCAL_OPT_IN_REQUIRED');
if(!/^[a-f0-9]{40}$/.test(expected))throw Error('A13_F6_EXACT_SHA_REQUIRED');

function proc(bin,args,{env=process.env,timeout=35000}={}){
  const r=spawnSync(bin,args,{cwd:root,env,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
  if(r.error||r.status!==0){
    // Never echo command arguments: they can contain ephemeral credentials.
    throw Error('A13_F6_QA_PROCESS_FAILED: '+bin+' '+(r.error?.code??r.status));
  }
  return r.stdout.trim();
}
assert.equal(proc('git',['rev-parse','HEAD']),expected,'A13 exact source SHA mismatch');
assert.equal(proc('git',['status','--porcelain']),'','A13 QA worktree must be clean');
assert.ok(MIGRATION_FILES.length>=61,'A13 candidate has unexpectedly short migration manifest');
assert.equal(MIGRATION_FILES.at(-1),'065_g11_coupon_financial_ledger.sql','manifest must be from reconciled main');

const nonce=randomBytes(4).toString('hex');
const container='ozzyl-a13-f6-pg18-'+nonce;
const database='ozzyl_a13_f6_'+nonce;
const label='ozzyl.qa=agent13-f6-disposable';
const rootPassword=randomBytes(24).toString('hex');
const appPassword=randomBytes(24).toString('hex');
let created=false;
let port=0;
let owner=null;
let rootClient=null;
let pool=null;
let passCount=0;
function pass(name){passCount++;console.log('A13 F6 PASS '+name);}
const docker=args=>proc('docker',args,{timeout:45000});
try{
  docker(['run','--rm','-d','--pull=never','--name',container,'--label',label,
    '--publish','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '--env','POSTGRES_DB='+database,'--env','POSTGRES_PASSWORD='+rootPassword,
    'postgres:18-alpine']);
  created=true;
  assert.equal(docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]),
    'agent13-f6-disposable');
  const portResult=docker(['port',container,'5432/tcp']);
  const match=/^127\.0\.0\.1:(\d+)$/m.exec(portResult);
  assert.ok(match,'PostgreSQL QA must bind 127.0.0.1 only');
  port=Number(match[1]);
  const ownerUrl='postgres://postgres:'+rootPassword+'@127.0.0.1:'+port+'/'+database;
  const appUrl='postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+port+'/'+database;
  for(let i=0;i<75;i++){
    try{
      rootClient=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1500});
      await rootClient.connect();
      break;
    }catch{
      await rootClient?.end().catch(()=>{});
      rootClient=null;
      await sleep(200);
    }
  }
  assert.ok(rootClient,'ephemeral postgres:18 did not become ready');
  owner=rootClient;
  const version=await owner.query("SELECT current_setting('server_version_num')::int AS v");
  assert.ok(version.rows[0].v>=180000&&version.rows[0].v<190000);
  pass('fresh PG18, random password, isolated tmpfs and loopback-only port');

  const env={
    PATH:process.env.PATH??'',HOME:process.env.HOME??'/tmp',
    TMPDIR:process.env.TMPDIR??'/tmp',NODE_ENV:'test',
    EMAIL_PROVIDER:'smtp',APP_ORIGIN:'http://127.0.0.1:5180',
    SMTP_URL:'smtp://127.0.0.1:55494',
    DATABASE_URL:appUrl,DATABASE_OWNER_URL:ownerUrl,DATABASE_APP_PASSWORD:appPassword
  };
  function migrator(){
    const r=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{
      cwd:root,env,encoding:'utf8',timeout:100000,maxBuffer:2*1024*1024
    });
    assert.equal(r.status,0,'actual migrator failure; do not alter live schema');
    const line=(r.stdout??'').trim().split(/\r?\n/).at(-1);
    return JSON.parse(line??'{}');
  }
  const initial=migrator();
  assert.equal(initial.status,'MIGRATION_PASS');
  assert.equal(initial.applied,MIGRATION_FILES.length);
  assert.equal(initial.skipped,0);
  const replay=migrator();
  assert.equal(replay.status,'MIGRATION_PASS');
  assert.equal(replay.applied,0);
  assert.equal(replay.skipped,MIGRATION_FILES.length);
  pass(String(MIGRATION_FILES.length)+' ordered SHA256 migrations applied, replay 0 applied');

  const ledger=await owner.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
  assert.equal(ledger.rowCount,MIGRATION_FILES.length);
  const exact=new Map();
  for(const name of MIGRATION_FILES){
    const bytes=await readFile(new URL('../sql/'+name,import.meta.url));
    exact.set(name,createHash('sha256').update(bytes).digest('hex'));
  }
  for(const item of ledger.rows)assert.equal(item.checksum,exact.get(item.filename));
  const roles=await owner.query("SELECT rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'");
  assert.equal(roles.rows[0]?.rolsuper,false);
  assert.equal(roles.rows[0]?.rolbypassrls,false);
  const acl=await owner.query(
    "SELECT has_table_privilege('ozzyl_app','public.schema_migrations','SELECT') AS rd,"+
    "has_table_privilege('ozzyl_app','public.schema_migrations','INSERT') AS wr");
  assert.deepEqual(acl.rows[0],{rd:false,wr:false});
  const rls=await owner.query(
    "SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "+
    "WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity");
  assert.ok(rls.rows[0].n>=20);
  pass('immutable ledger checksum, non-bypass app role, FORCE RLS and migration ACL');

  Object.assign(process.env,env);
  const scoped=await import('../src/db.js');
  pool=scoped.pool;
  assert.equal(pool.options.connectionTimeoutMillis,DB_TRANSACTION_LIMITS.poolAcquireMs);
  const shopA=randomUUID(),shopB=randomUUID();
  const write=await scoped.scopedTx(shopA,async tx=>{
    const x=await tx.query(
      "SELECT current_setting('statement_timeout') AS stmt,"+
      "current_setting('lock_timeout') AS lock,"+
      "current_setting('idle_in_transaction_session_timeout') AS idle,"+
      "current_setting('app.shop_id') AS shop");
    return x.rows[0];
  });
  assert.equal(write.shop,shopA);
  assert.equal(write.stmt,'30s');
  assert.equal(write.lock,'5s');
  assert.equal(write.idle,'1min');
  const report=await scoped.scopedTx(shopB,async tx=>{
    const x=await tx.query(
      "SELECT current_setting('statement_timeout') AS stmt,"+
      "current_setting('transaction_read_only') AS ro,"+
      "current_setting('app.shop_id') AS shop");
    return x.rows[0];
  },{isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(report.shop,shopB);
  assert.equal(report.stmt,'45s');
  assert.equal(report.ro,'on');
  pass('transaction-local 30s write/45s report, 5s lock, 60s idle, tenant context');

  const before=await owner.query("SELECT current_setting('statement_timeout') AS stmt");
  assert.equal(before.rows[0].stmt,'0','owner/migrator must not inherit runtime settings');
  await owner.query('SELECT pg_advisory_lock(2026,1111)');
  try{
    await assert.rejects(
      scoped.scopedTx(shopA,tx=>tx.query('SELECT pg_advisory_xact_lock(2026,1111)')),
      error=>error?.code==='55P03',
      'blocked advisory lock should fail with PostgreSQL 55P03 within 5 seconds'
    );
  }finally{
    await owner.query('SELECT pg_advisory_unlock(2026,1111)');
  }
  const after=await scoped.scopedTx(shopB,tx=>tx.query('SELECT 1::int AS alive'));
  assert.equal(after.rows[0].alive,1);
  pass('real lock-timeout failure 55P03, rollback, release and next-tenant reuse');

  await assert.rejects(
    scoped.scopedTx(shopA,async tx=>{
      await tx.query("SELECT set_config('statement_timeout','70ms',true)");
      await tx.query('SELECT pg_sleep(0.25)');
    }),
    error=>error?.code==='57014',
    'real PostgreSQL timeout must abort, not post a financial success'
  );
  const recovery=await scoped.scopedTx(shopA,tx=>tx.query('SELECT 2::int AS alive'));
  assert.equal(recovery.rows[0].alive,2);
  pass('injected SQL statement timeout 57014 recovers without leaked transaction');

  const finance=await verifyRestoredFinanceIntegrity(owner);
  assert.equal(finance.allZero,true);
  pass('7/7 read-only F5 financial integrity checks on fresh schema');

  console.log(JSON.stringify({status:'A13_F6_DISPOSABLE_PG18_QA_PASS',checks:passCount,
    sourceSha:expected,applied:MIGRATION_FILES.length,replayedApplied:0,forcedRlsTables:rls.rows[0].n,
    productionDatabaseChanged:false,productionR2Changed:false,
    unknownCommitNetworkFailureInjected:false,productionGO:false}));
}finally{
  if(pool)await pool.end().catch(()=>{});
  if(owner)await owner.end().catch(()=>{});
  if(created){
    try{
      const owned=docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]);
      if(owned==='agent13-f6-disposable')docker(['rm','-f','-v',container]);
      else console.error('A13 cleanup blocked: unexpected container owner');
    }catch{console.error('A13 cleanup status unavailable; verify disposable container manually');}
  }
}
