/**
 * A00 RI02+RI03+RI05+RI07+Dealer combined 055 full regression batches. Local PostgreSQL 18, task-owned
 * disposable DB + executor login; never opens production/shared business data.
 * Usage: node --import tsx scripts/qa-a00-ri-batch.mjs --list
 *        node --import tsx scripts/qa-a00-ri-batch.mjs native 0 6
 *        node --import tsx scripts/qa-a00-ri-batch.mjs browser 0 2
 *        node --import tsx scripts/qa-a00-ri-batch.mjs migrations
 * The caller must acquire a cross-agent heavy-PG18 QA slot before running.
 */
import {readdirSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
import pg from 'pg';
import {config} from '../src/config.js';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const ROOT=process.cwd();
const evidenceDir=join(ROOT,'docs/retail-intelligence-20261109/a00-ri57-batches');
const mode=process.argv[2]??'--list';
const offset=Number(process.argv[3]??0);
const count=Number(process.argv[4]??5);
const allFiles=(dir,regexp)=>readdirSync(join(ROOT,dir),{recursive:true,withFileTypes:true})
 .filter(x=>x.isFile()&&regexp.test(x.name))
 .map(x=>dir+'/'+(x.parentPath?x.parentPath.slice(join(ROOT,dir).length+1)+'/':'')+x.name)
 .map(x=>x.replaceAll('\\','/').replaceAll('//','/')).sort();
const native=allFiles('tests',/\.test\.(ts|mjs|js)$/);
const browser=allFiles('browser-tests',/\.spec\.(ts|js)$/);
const sourceSha=spawnSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).stdout.trim();
const discovery={sourceSha,
  files:{native:native.length,browser:browser.length},native,browser,
  migrations:MIGRATION_FILES.length,
  sha256Of031:createHash('sha256').update(readFileSync('sql/031_label_print_preferences.sql')).digest('hex'),
  sha256Of038:createHash('sha256').update(readFileSync('sql/038_physical_cash_refund_evidence.sql')).digest('hex'),
  sha256Of039:createHash('sha256').update(readFileSync('sql/039_supplier_paid_return_receivables.sql')).digest('hex')};
if(mode==='--list'){
  mkdirSync(evidenceDir,{recursive:true});
  writeFileSync(join(evidenceDir,'discovery.json'),JSON.stringify(discovery,null,2)+'\n');
  console.log(JSON.stringify({nativeFiles:native.length,browserSpecs:browser.length,
    manifestMigrations:MIGRATION_FILES.length,files:discovery.files},null,2));
  process.exit(0);
}
assert.ok(['native','browser','migrations'].includes(mode),'Expected native/browser/migrations');
assert.ok(Number.isInteger(offset)&&offset>=0);
assert.ok(Number.isInteger(count)&&count>0&&count<=10);
const fileSelection=mode==='native'?native.slice(offset,offset+count):
 mode==='browser'?browser.slice(offset,offset+count):[];
if(mode!=='migrations')assert.ok(fileSelection.length,'No discovered files in requested batch');
const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
if(config.production||process.env.NODE_ENV==='production'||
    owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
    owner.port!=='55492'||app.port!=='55492'||
    owner.pathname!=='/ozzyl_billing'||app.pathname!=='/ozzyl_billing'||
    owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app')
  throw Error('REFUSE: only approved 127.0.0.1:55492 local QA source');
assert.equal(MIGRATION_FILES.length,55,'G11 + CP86 059 immutable manifest must contain 55 files');
assert.equal(MIGRATION_FILES[48],'053_saas_provider_auth_risk_readiness.sql');
assert.equal(MIGRATION_FILES[34],'039_supplier_paid_return_receivables.sql');
assert.equal(MIGRATION_FILES[49],'054_marketing_consent_events.sql');
assert.equal(MIGRATION_FILES[50],'055_cogs_evidence_sidecar.sql');
assert.deepEqual(MIGRATION_FILES.slice(51),[
  '056_dealer_platform_acl_lockdown.sql',
  '057_dealer_platform_dedicated_role.sql',
  '058_dealer_verified_identity_lock.sql',
  '059_marketing_consent_authority_row_locks.sql'
]);
const tag=randomBytes(8).toString('hex');
const name='ozzyl_r08_qa_'+tag;
const login='ozzyl_posnext01_'+tag;
const password=randomBytes(32).toString('hex');
const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
const ownerQa=new URL(owner),appQa=new URL(app);
ownerQa.pathname='/'+name;appQa.pathname='/'+name;
const executorQa=new URL(appQa);executorQa.username=login;executorQa.password=password;
const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerQa.toString(),
  DATABASE_URL:appQa.toString(),DATABASE_APP_PASSWORD:config.appPassword,
  CASH_REFUND_DATABASE_URL:executorQa.toString(),ENABLE_LOCAL_SIGNUP:'true',
  OZZYL_INTEGRATION_QA:'1',ORDER_AGENT01_QA_PORT:'55492',
  A00_RI_NO_PRODUCTION:'1'};
const admin=new pg.Client({connectionString:adminUrl.toString()});
let created=false,createdLogin=false,raw='',commandText='',status=null,execError=null,summary=null;
const started=new Date().toISOString();
const sanitize=s=>String(s).replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi,'[REDACTED_DB_URL]')
 .replaceAll(password,'[REDACTED_EXECUTOR_SECRET]');
function run(command,args,timeout=85000){
  commandText=command+' '+args.join(' ');
  const r=spawnSync(command,args,{cwd:ROOT,env,encoding:'utf8',timeout,maxBuffer:24*1024*1024});
  const logs=sanitize((r.stdout||'')+'\n'+(r.stderr||''));
  raw+=('\n$ '+commandText+'\n'+logs);
  if(r.error||r.status!==0)throw Error('Command failed ('+r.status+'): '+commandText+' '+(r.error?.message||''));
  return logs;
}
async function localPort(){
  return new Promise((resolve,reject)=>{
    const s=createServer();s.on('error',reject);
    s.listen(0,'127.0.0.1',()=>{
      const a=s.address();s.close(err=>err?reject(err):resolve(a.port));
    });
  });
}
async function verifyLedger(){
  const c=new pg.Client({connectionString:ownerQa.toString()});
  await c.connect();
  try{
    const v=await c.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
    assert.equal(v.rows.length,55);
    for(const filename of MIGRATION_FILES){
      const got=v.rows.find(x=>x.filename===filename);
      assert.ok(got,'Missing ledger entry: '+filename);
      const sha=createHash('sha256').update(readFileSync(join('sql',filename))).digest('hex');
      assert.equal(got.checksum,sha,'Changed migration checksum: '+filename);
    }
    const rights=await c.query("SELECT "+
      "has_function_privilege('ozzyl_app','confirm_physical_cash_refund(uuid,uuid,uuid,uuid,bigint,text,text)','EXECUTE') AS app_payout,"+
      "has_function_privilege('ozzyl_app','assert_cash_refund_owner(uuid,uuid)','EXECUTE') AS app_helper,"+
      "pg_has_role('ozzyl_app','ozzyl_cash_refund_executor','MEMBER') AS app_executor,"+
      "has_function_privilege('ozzyl_cash_refund_executor','confirm_physical_cash_refund(uuid,uuid,uuid,uuid,bigint,text,text)','EXECUTE') AS executor_payout");
    assert.deepEqual(rights.rows[0],{app_payout:false,app_helper:false,app_executor:false,executor_payout:true});
    const rls=await c.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='public.cash_refund_payouts'::regclass");
    assert.equal(rls.rows[0].relrowsecurity,true);
    assert.equal(rls.rows[0].relforcerowsecurity,true);
    const role=await c.query("SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname='ozzyl_cash_refund_executor'");
    assert.deepEqual(role.rows[0],{rolcanlogin:false,rolsuper:false,rolbypassrls:false,rolcreaterole:false});
    raw+='\nLEDGER_55_CHECKSUM_PASS 031_CANONICAL_PASS 038_GRANTED_ONLY_EXECUTOR FORCE_RLS_PASS';
  }finally{await c.end();}
}
try{
  await admin.connect();
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  const first=run('npm',['run','db:migrate']);
  assert.match(first,/"applied":55/);
  assert.match(first,/"skipped":0/);
  await admin.query('CREATE ROLE "'+login+'" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD \''+password+'\'');
  createdLogin=true;
  await admin.query('GRANT ozzyl_cash_refund_executor TO "'+login+'"');
  const second=run('npm',['run','db:migrate']);
  assert.match(second,/"applied":0/);
  assert.match(second,/"skipped":55/);
  await verifyLedger();

  if(mode==='native'){
    const out=run('node',['--import','tsx','--test','--test-concurrency=1','--test-reporter=tap',...fileSelection]);
    const lines=[...out.matchAll(/^# (tests|pass|fail|skipped|cancelled) (\d+)$/gm)];
    summary=Object.fromEntries(lines.map(x=>[x[1],Number(x[2])]));
    assert.ok(summary.tests>0,'No native tests counted');
  }else if(mode==='browser'){
    const apiPort=await localPort(),webPort=await localPort();
    assert.notEqual(apiPort,webPort);
    Object.assign(env,{API_PORT:String(apiPort),WEB_PORT:String(webPort),
      APP_ORIGIN:'http://127.0.0.1:'+webPort,
      OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort),
      OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort});
    const out=run('node',['node_modules/@playwright/test/cli.js','test',...fileSelection,
      '--workers=1','--output','test-results/a00-ri-'+tag],85000);
    const pass=[...out.matchAll(/(\d+) passed \(/g)].at(-1);
    const fail=[...out.matchAll(/(\d+) failed/g)].at(-1);
    const skip=[...out.matchAll(/(\d+) skipped/g)].at(-1);
    summary={pass:pass?Number(pass[1]):0,fail:fail?Number(fail[1]):0,skipped:skip?Number(skip[1]):0};
    assert.ok(summary.pass+summary.fail+summary.skipped>0,'No browser cases counted');
  }else summary={migrationsApplied:55,replaySkipped:55,checksumEntries:55};
  status='PASS';
}catch(e){
  status='FAIL';execError=sanitize(e?.stack??String(e));
  process.exitCode=1;
}finally{
  if(created){
    try{await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');raw+='\nA00_RI_TASK_DB_DROPPED';}
    catch(e){raw+='\nA00_039_DB_CLEANUP_FAILED '+sanitize(e);process.exitCode=1;status='FAIL';}
  }
  if(createdLogin){
    try{
      await admin.query('REVOKE ozzyl_cash_refund_executor FROM "'+login+'"');
      await admin.query('DROP ROLE "'+login+'"');
      raw+='\nA00_RI_TASK_EXECUTOR_DROPPED';
    }catch(e){raw+='\nA00_039_LOGIN_CLEANUP_FAILED '+sanitize(e);process.exitCode=1;status='FAIL';}
  }
  await admin.end().catch(()=>{});
  mkdirSync(evidenceDir,{recursive:true});
  const id=mode+(mode==='migrations'?'':'-'+offset+'-'+count);
  const logFile='docs/retail-intelligence-20261109/a00-ri57-batches/'+id+'.log';
  const jsonFile='docs/retail-intelligence-20261109/a00-ri57-batches/'+id+'.json';
  writeFileSync(logFile,raw.slice(0,2_000_000)+(raw.length>2_000_000?'\nLOG_TRUNCATED\n':''));
  const evidence={sourceSha:discovery.sourceSha,mode,offset,count,discovered:discovery.files,
    selectedFiles:fileSelection,started,completed:new Date().toISOString(),status,
    command:commandText,summary,error:execError,logFile,cleanup:{
      disposableDatabaseDropped:raw.includes('A00_RI_TASK_DB_DROPPED'),
      executorLoginDropped:raw.includes('A00_RI_TASK_EXECUTOR_DROPPED')},
    stdoutBytes:raw.length};
  writeFileSync(jsonFile,JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence,null,2));
}
