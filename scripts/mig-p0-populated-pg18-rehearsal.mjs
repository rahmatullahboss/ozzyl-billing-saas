/**
 * MIG-P0 disposable PG18 populated 72->87, replay, backup/restore and failure QA.
 * Explicit opt-in ONLY; never contacts any existing installed database.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

if(process.env.MIG_P0_DISPOSABLE_QA!=='YES' || process.env.NODE_ENV==='production' || process.env.GITHUB_ACTIONS)
  throw Error('DISPOSABLE_PG18_EXPLICIT_OPT_IN_REQUIRED');
assert.equal(MIGRATION_FILES.length,87);
assert.equal(MIGRATION_FILES[71],'086_auth_session_delete_lockdown.sql');
assert.equal(MIGRATION_FILES[86],'101_commerce_shop_capability_authority.sql');
const port=55670;
const ownerPass=randomBytes(24).toString('hex'),appPass=randomBytes(24).toString('hex');
const container='mig-p0-rehearsal-'+randomBytes(5).toString('hex');
const ownerUrl=(db)=>'postgres://ozzyl_owner:'+ownerPass+'@127.0.0.1:'+port+'/'+db;
const appUrl=(db)=>'postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+port+'/'+db;
const sha=(bytes)=>createHash('sha256').update(bytes).digest('hex');
let started=false;
function docker(args,input){
  const r=spawnSync('docker',args,{encoding:null,timeout:120000,maxBuffer:64*1024*1024,input});
  if(r.status!==0||r.error)throw Error('DISPOSABLE_DOCKER_COMMAND_FAILED '+String(r.status));
  return r.stdout;
}
async function freePort(){
  const s=createServer();
  await new Promise((resolve,reject)=>{
    s.once('error',reject);s.listen(port,'127.0.0.1',resolve);
  }).catch(()=>{throw Error('DISPOSABLE_QA_PORT_OCCUPIED');});
  await new Promise((resolve,reject)=>s.close(e=>e?reject(e):resolve()));
}
async function using(db,fn){
  const c=new pg.Client({connectionString:ownerUrl(db),connectionTimeoutMillis:1500});
  await c.connect();try{return await fn(c);}finally{await c.end();}
}
async function ready(){
  let last='UNKNOWN';
  for(let i=0;i<25;i++){
    try{await using('migp0_source',async c=>{
      const v=(await c.query("SHOW server_version_num")).rows[0].server_version_num;
      assert.equal(Math.floor(Number(v)/10000),18);
    });return;}catch(err){last=String(err?.code||err?.name||'CONNECT_FAILED');await new Promise(r=>setTimeout(r,200));}
  }
  const status=docker(['inspect','-f','{{.State.Status}}|{{.State.ExitCode}}',container]).toString().trim();
  throw Error('DISPOSABLE_PG18_NOT_READY '+last+' status='+status);
}
function migrate(db,success=true){
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl(db),
    DATABASE_URL:appUrl(db),DATABASE_APP_PASSWORD:appPass,
    OZZYL_SHOWROOM_EMI_ENABLED:'false',OZZYL_CUSTOMER_INVOICE_ENABLED:'false',
    OZZYL_ELECTRONICS_SERIAL_ENABLED:'false',POS_SMS_LIVE_ENABLED:'false'};
  const r=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],
    {cwd:process.cwd(),env,encoding:'utf8',timeout:120000,maxBuffer:1024*1024});
  assert.equal(r.status===0,success,'real migrator unexpected result');
  if(!success)return;
  const row=r.stdout.trim().split(/\r?\n/).find(x=>x.includes('"MIGRATION_PASS"'));
  assert.ok(row,'migrator receipt missing');
  return JSON.parse(row);
}
async function ledger(db){return using(db,async c=>(await c.query(
  'SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows);}
async function fingerprint(db){
  return using(db,async c=>{
    const out={};
    for(const table of ['users','shops','memberships']){
      const sql="SELECT count(*)::int AS n, md5(coalesce(string_agg(to_jsonb(t)::text,'|' ORDER BY to_jsonb(t)::text),'')) AS hash FROM "+table+" t";
      out[table]=(await c.query(sql)).rows[0];
    }
    return out;
  });
}
async function createDb(name){docker(['exec',container,'createdb','-U','ozzyl_owner',name]);}
function backup(db){
  const bytes=docker(['exec',container,'pg_dump','-U','ozzyl_owner','-d',db,'-Fc']);
  assert.ok(bytes.length>2000);return bytes;
}
async function restore(name,bytes){
  await createDb(name);
  docker(['exec','-i',container,'pg_restore','-U','ozzyl_owner','-d',name],bytes);
}
async function seed72(){
  await using('migp0_source',async c=>{
    await c.query('BEGIN');
    try{
      await c.query("CREATE ROLE ozzyl_app LOGIN PASSWORD '"+appPass+"' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE");
      await c.query("CREATE TABLE schema_migrations(filename TEXT PRIMARY KEY, checksum TEXT NOT NULL CHECK(checksum ~ '^[a-f0-9]{64}$'), applied_at TIMESTAMPTZ NOT NULL DEFAULT now(), baselined BOOLEAN NOT NULL DEFAULT false)");
      for(const name of MIGRATION_FILES.slice(0,72)){
        const sql=await readFile(new URL('../sql/'+name,import.meta.url));
        await c.query(sql.toString('utf8'));
        await c.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[name,sha(sql)]);
      }
      const user=(await c.query("INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES('migp0-a@example.invalid','Synthetic A','qa-no-login',now()) RETURNING id")).rows[0].id;
      const other=(await c.query("INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES('migp0-b@example.invalid','Synthetic B','qa-no-login',now()) RETURNING id")).rows[0].id;
      const a=(await c.query("INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES('migp0-a','Synthetic Shop A',$1,now()+interval '10 days') RETURNING id",[user])).rows[0].id;
      const b=(await c.query("INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES('migp0-b','Synthetic Shop B',$1,now()+interval '10 days') RETURNING id",[other])).rows[0].id;
      await c.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER'),($3,$4,'OWNER')",[a,user,b,other]);
      await c.query('COMMIT');
    }catch(err){await c.query('ROLLBACK').catch(()=>{});throw err;}
  });
}
try{
  await freePort();
  docker(['run','--detach','--rm','--pull=never','--name',container,'--label','ozzyl.qa=mig-p0-disposable',
    '--publish','127.0.0.1:'+port+':5432','--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '--env','POSTGRES_USER=ozzyl_owner','--env','POSTGRES_DB=migp0_source',
    '--env','POSTGRES_PASSWORD='+ownerPass,'postgres:18-alpine']);
  started=true;
  assert.equal(docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]).toString().trim(),'mig-p0-disposable');
  await ready();
  await seed72();
  const old=await ledger('migp0_source'),before=await fingerprint('migp0_source');
  assert.equal(old.length,72);assert.equal(before.users.n,2);
  assert.equal(before.shops.n,2);assert.equal(before.memberships.n,2);
  const backup72=backup('migp0_source');
  console.log('PASS MIG_P0_POPULATED_PREFIX_72 backup_sha256='+sha(backup72));
  const first=migrate('migp0_source');
  assert.deepEqual({applied:first.applied,skipped:first.skipped,ledgerEntries:first.ledgerEntries},
    {applied:15,skipped:72,ledgerEntries:87});
  const up=await ledger('migp0_source');
  assert.deepEqual(up.slice(0,72),old);
  assert.deepEqual(await fingerprint('migp0_source'),before);
  const replay=migrate('migp0_source');
  assert.deepEqual({applied:replay.applied,skipped:replay.skipped,ledgerEntries:replay.ledgerEntries},
    {applied:0,skipped:87,ledgerEntries:87});
  console.log('PASS MIG_P0_POPULATED_72_TO_87_UPGRADE_AND_REPLAY');
  const backup87=backup('migp0_source');
  await restore('migp0_restored87',backup87);
  assert.deepEqual(await fingerprint('migp0_restored87'),before);
  assert.deepEqual(await ledger('migp0_restored87'),up);
  assert.equal(migrate('migp0_restored87').applied,0);
  console.log('PASS MIG_P0_BACKUP_RESTORE_87 backup_sha256='+sha(backup87));
  await restore('migp0_fail72',backup72);
  assert.deepEqual(await ledger('migp0_fail72'),old);
  await using('migp0_fail72',async c=>{
    await c.query('CREATE SEQUENCE migp0_ddl_failure_counter');
    await c.query("CREATE FUNCTION migp0_fail_after_three() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF nextval('migp0_ddl_failure_counter') >= 3 THEN RAISE EXCEPTION 'MIGP0_SYNTHETIC_MID_MIGRATION_ABORT'; END IF; END $$");
    await c.query('CREATE EVENT TRIGGER migp0_synthetic_fail ON ddl_command_end EXECUTE FUNCTION migp0_fail_after_three()');
  });
  migrate('migp0_fail72',false);
  await using('migp0_fail72',async c=>{
    const n=(await c.query('SELECT last_value FROM migp0_ddl_failure_counter')).rows[0].last_value;
    assert.ok(Number(n)>=3,'failure must happen after multiple DDL attempts');
    const cnt=(await c.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n;
    assert.equal(cnt,72);
    const rolledBack=(await c.query("SELECT to_regclass('public.product_selling_units') AS relation")).rows[0].relation;
    assert.equal(rolledBack,null,'failed migration left an uncommitted table');
    await c.query('DROP EVENT TRIGGER migp0_synthetic_fail');
    await c.query('DROP FUNCTION migp0_fail_after_three()');
    await c.query('DROP SEQUENCE migp0_ddl_failure_counter');
  });
  assert.deepEqual(await ledger('migp0_fail72'),old);
  assert.deepEqual(await fingerprint('migp0_fail72'),before);
  console.log('PASS MIG_P0_MID_MIGRATION_FAILURE_FULL_ROLLBACK');
  assert.equal(migrate('migp0_fail72').applied,15);
  assert.deepEqual(await fingerprint('migp0_fail72'),before);
  console.log('PASS MIG_P0_FAILURE_RECOVERY_FORWARD_RETRY');
  console.log('MIG_P0_DISPOSABLE_PG18_REHEARSAL_PASS unapproved_sql_enrolled=false live_write=false');
}catch(err){
  console.error('MIG_P0_DISPOSABLE_QA_FAILED '+String(err.message||'UNKNOWN').slice(0,220));
  process.exitCode=1;
}finally{
  if(started){
    try{
      assert.equal(docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]).toString().trim(),'mig-p0-disposable');
      docker(['stop',container]);
      console.log('MIG_P0_DISPOSABLE_PG18_CLEANED');
    }catch{console.error('MIG_P0_CLEANUP_UNVERIFIED '+container);process.exitCode=1;}
  }
}
