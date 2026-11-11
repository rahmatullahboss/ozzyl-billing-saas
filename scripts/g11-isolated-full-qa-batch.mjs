/**
 * G11 full native/browser regression. Every batch uses an independent,
 * ephemeral PostgreSQL 18 Docker cluster bound to random loopback port.
 * Never touches production PostgreSQL, production migrations, or real accounts.
 *
 * G11_QA_ISOLATED=YES G11_QA_EXPECTED_SHA=<git sha>
 * node --import tsx scripts/g11-isolated-full-qa-batch.mjs [list|native|browser] [offset] [count]
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {createServer} from 'node:net';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

assert.equal(process.env.G11_QA_ISOLATED,'YES','explicit isolated QA required');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS);
const expected=process.env.G11_QA_EXPECTED_SHA;
assert.match(expected??'',/^[0-9a-f]{40}$/);
function exec(program,args,{env=process.env,timeout=100000}={}){
  const run=spawnSync(program,args,{cwd:process.cwd(),env,encoding:'utf8',
    maxBuffer:12*1024*1024,timeout});
  // No raw DB password, test request, or source data in ordinary QA output.
  return {status:run.status,error:run.error?.code??null,
    stdout:run.stdout??'',stderr:run.stderr??''};
}
const sha=exec('git',['rev-parse','HEAD']);
assert.equal(sha.status,0);
assert.equal(sha.stdout.trim(),expected);
assert.equal(MIGRATION_FILES.length,55,'G11 056–058 plus canonical CP86 059 manifest');
assert.deepEqual(MIGRATION_FILES.slice(-2),[
  '058_dealer_verified_identity_lock.sql',
  '059_marketing_consent_authority_row_locks.sql']);

const select=(directory,regexp)=>readdirSync(directory,{recursive:true,withFileTypes:true})
  .filter(f=>f.isFile()&&regexp.test(f.name))
  .map(f=>directory+'/'+(f.parentPath?
    f.parentPath.slice(process.cwd().length+directory.length+2)+'/':'')+f.name)
  .map(f=>f.replaceAll('\\','/').replaceAll('//','/')).sort();
const native=select('tests',/\.test\.(ts|mjs|js)$/);
const browser=select('browser-tests',/\.spec\.(ts|js)$/);
const mode=process.argv[2]??'list';
const offset=Number(process.argv[3]??0),count=Number(process.argv[4]??5);
assert.ok(['list','native','browser'].includes(mode));
const report={sourceSha:expected,mode,offset,count,
  totalNative:native.length,totalBrowser:browser.length,manifest:55,
  productionDatabaseMutated:false};
if(mode==='list'){console.log(JSON.stringify({...report,status:'DISCOVERY',native,browser}));process.exit(0);}
assert.ok(Number.isInteger(offset)&&offset>=0&&Number.isInteger(count)&&
  count>=1&&count<=10);
const chosen=(mode==='native'?native:browser).slice(offset,offset+count);
assert.ok(chosen.length>0,'empty batch');
const tag=randomBytes(8).toString('hex');
const dbName='ozzyl_r08_qa_'+tag;
const nativeContainer='ozzyl-g11-node-'+tag;
const mailpitContainer='ozzyl-g11-mailpit-'+tag;
const container='ozzyl-g11-fullqa-'+tag;
const pw=randomBytes(24).toString('hex');
const appPw=randomBytes(24).toString('hex');
const execPw=randomBytes(24).toString('hex');
let started=false,client=null,clean=false,nativeStarted=false,mailpitStarted=false;
const startedAt=Date.now();
function safe(command,args){
  const a=exec(command,args,{timeout:35000});
  if(a.status!==0||a.error)throw Error('QA_CMD_FAIL:'+command+':'+
    args[0]+':'+String(a.error??a.status));
  return a.stdout.trim();
}
async function localPort(){
  const server=createServer();
  return await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const a=server.address();
      server.close(err=>err?reject(err):resolve(a.port));
    });
  });
}
let state='INIT',summary=null;
try{
  state='DOCKER_START';
  safe('docker',['run','--rm','-d','--pull=never','--name',container,
    '--label','ozzyl.qa=g11-fullqa',
    '--publish','127.0.0.1::55492',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '-e','POSTGRES_DB='+dbName,'-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_PASSWORD='+pw,'postgres:18-alpine','-c','port=55492']);
  started=true;
  assert.equal(safe('docker',['inspect','--format',
    '{{index .Config.Labels "ozzyl.qa"}}',container]),'g11-fullqa');
  const portText=safe('docker',['port',container,'55492/tcp']);
  const match=/127\.0\.0\.1:(\d+)/.exec(portText);
  assert.ok(match,'QA Docker must bind loopback only');
  const port=Number(match[1]);
  for(let i=0;i<65;i++){
    try{
      client=new pg.Client({host:'127.0.0.1',port,
        database:dbName,user:'ozzyl_owner',password:pw,
        connectionTimeoutMillis:1500});
      await client.connect();break;
    }catch{await client?.end().catch(()=>undefined);client=null;
      await new Promise(resolve=>setTimeout(resolve,125));}
  }
  assert.ok(client,'QA Docker PostgreSQL 18 did not start');
  const version=await client.query("SELECT current_setting('server_version_num')::int AS number");
  assert.ok(version.rows[0].number>=180000&&version.rows[0].number<190000);
  const base='postgres://';
  const owner=base+'ozzyl_owner:'+pw+'@127.0.0.1:'+port+'/'+dbName;
  const app=base+'ozzyl_app:'+appPw+'@127.0.0.1:'+port+'/'+dbName;
  const login='ozzyl_g11_cash_'+tag;
  const executor=base+login+':'+execPw+'@127.0.0.1:'+port+'/'+dbName;
  const apiPort=await localPort(),webPort=await localPort();
  const env={...process.env,
    NODE_ENV:'test',DATABASE_OWNER_URL:owner,
    DATABASE_URL:app,DATABASE_APP_PASSWORD:appPw,
    CASH_REFUND_DATABASE_URL:executor,
    DEALER_DATABASE_URL:'',DEALER_PLATFORM_ENABLED:'false',
    APP_ORIGIN:'http://127.0.0.1:'+webPort,
    API_PORT:String(apiPort),WEB_PORT:String(webPort),
    OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort),
    OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort,
    ENABLE_LOCAL_SIGNUP:'true',EMAIL_PROVIDER:'smtp',
    SMTP_URL:'smtp://127.0.0.1:55494',
    SMTP_FROM:'QA <qa@example.invalid>',
    OZZYL_INTEGRATION_QA:'1',A00_RI_NO_PRODUCTION:'1',
    ORDER_AGENT01_QA_PORT:String(port)};
  state='MIGRATE_55';
  const migration=exec(process.execPath,['--import','tsx','src/migrate.ts'],{env,timeout:75000});
  if(migration.status!==0||!migration.stdout.includes('"applied":55'))
    throw Error('MIGRATION_55_APPLY_FAILED:'+migration.status);
  await client.query('CREATE ROLE "'+login+
    '" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD \''
    +execPw+'\'');
  await client.query('GRANT ozzyl_cash_refund_executor TO "'+login+
    '" WITH INHERIT TRUE, SET FALSE');
  const replay=exec(process.execPath,['--import','tsx','src/migrate.ts'],{env,timeout:75000});
  if(replay.status!==0||!replay.stdout.includes('"skipped":55'))
    throw Error('MIGRATION_55_REPLAY_FAILED');
  state='TEST_'+mode;
  let result;
  if(mode==='native'){
    // Native tests historically enforce fixed 127.0.0.1:55492 + an ephemeral
    // ozzyl_r08_qa_<hex> DB. Preserve those guards WITHOUT exposing the host
    // PG cluster: execute Node in a separate disposable container sharing only
    // the ephemeral PostgreSQL Docker network namespace.
    const inNet=(url)=>{const x=new URL(url);x.port='55492';return x.toString();};
    const isolatedEnv={...env,DATABASE_URL:inNet(app),
      DATABASE_OWNER_URL:inNet(owner),
      CASH_REFUND_DATABASE_URL:inNet(executor),
      ORDER_AGENT01_QA_PORT:'55492'};
    const extra=[
      '--env','NODE_ENV=test','--env','DATABASE_URL='+isolatedEnv.DATABASE_URL,
      '--env','DATABASE_OWNER_URL='+isolatedEnv.DATABASE_OWNER_URL,
      '--env','DATABASE_APP_PASSWORD='+appPw,
      '--env','CASH_REFUND_DATABASE_URL='+isolatedEnv.CASH_REFUND_DATABASE_URL,
      '--env','OZZYL_INTEGRATION_QA=1','--env','A00_RI_NO_PRODUCTION=1',
      '--env','ORDER_AGENT01_QA_PORT=55492',
      '--env','ENABLE_LOCAL_SIGNUP=true','--env','EMAIL_PROVIDER=smtp',
      '--env','APP_ORIGIN=http://127.0.0.1:'+webPort,
      '--env','SMTP_URL=smtp://127.0.0.1:55494',
      '--env','SMTP_FROM=QA <qa@example.invalid>',
      '--env','G11_QA_ISOLATED=YES',
      '--env','DEALER_PLATFORM_ENABLED=false'];
    // Every native batch has an isolated SMTP + inbox in the SAME network
    // namespace, so Mailpit-dependent staff/stock tests cannot accidentally
    // read shared host QA mail.
    safe('docker',['run','--rm','-d','--pull=never',
      '--name',mailpitContainer,'--label','ozzyl.qa=g11-mailpit',
      '--network','container:'+container,
      '-e','MP_SMTP_BIND_ADDR=0.0.0.0:55494',
      '-e','MP_UI_BIND_ADDR=0.0.0.0:55493',
      'axllent/mailpit:v1.30.4']);
    mailpitStarted=true;
    assert.equal(safe('docker',['inspect','--format',
      '{{index .Config.Labels "ozzyl.qa"}}',mailpitContainer]),'g11-mailpit');
    nativeStarted=true;
    result=exec('docker',['run','--rm','--pull=never',
      '--name',nativeContainer,'--label','ozzyl.qa=g11-native',
      '--network','container:'+container,
      '--mount','type=bind,src='+process.cwd()+',dst='+process.cwd(),
      '--workdir',process.cwd(),
      '--user',String(process.getuid?.()??1000)+':'+String(process.getgid?.()??1000),
      ...extra,'node:22','node','--import','tsx','--test',
      '--test-concurrency=1','--test-reporter=tap',...chosen],
      {env:process.env,timeout:102000});
    const lines=[...result.stdout.matchAll(/^# (tests|pass|fail|skipped|cancelled) (\d+)$/gm)];
    summary=Object.fromEntries(lines.map(v=>[v[1],Number(v[2])]));
    report.failedNames=[...result.stdout.matchAll(/^not ok \d+ - (.+)$/gm)]
      .map(x=>x[1].slice(0,160));
    report.failureCategories=[...result.stdout.matchAll(/^\s*error: '([^'\\n]{0,100})'/gm)]
      .map(x=>x[1]).slice(0,12);
  }else{
    result=exec(process.execPath,['node_modules/@playwright/test/cli.js','test',
      ...chosen,'--workers=1','--output','test-results/g11-'+tag],
      {env,timeout:102000});
    const textOut=result.stdout+'\n'+result.stderr;
    const pass=[...textOut.matchAll(/(\d+) passed \(/g)].at(-1);
    const fail=[...textOut.matchAll(/(\d+) failed/g)].at(-1);
    const skipped=[...textOut.matchAll(/(\d+) skipped/g)].at(-1);
    summary={pass:pass?Number(pass[1]):0,fail:fail?Number(fail[1]):0,
      skipped:skipped?Number(skipped[1]):0};
  }
  if(result.status!==0||result.error)
    throw Error('BATCH_FAILED:'+String(result.status??result.error)+
      ': '+String(summary?.fail??'unknown')+' FAIL');
  assert.ok(summary?.pass>=0&&(summary.pass+summary.skipped)>0);
  assert.equal(summary.fail,0);
  state='PASS';
}catch(error){
  report.failureStage=state;
  report.reason=String(error.message??error).slice(0,180);
  process.exitCode=1;
}finally{
  if(client)await client.end().catch(()=>undefined);
  if(nativeStarted){
    // --rm handles success; after timeout, remove only our labeled QA Node container.
    const probe=exec('docker',['inspect','--format',
      '{{index .Config.Labels "ozzyl.qa"}}',nativeContainer]);
    if(probe.status===0){
      if(probe.stdout.trim()!=='g11-native'){
        report.cleanupHold=true;process.exitCode=1;
      }else{
        const removed=exec('docker',['rm','-f',nativeContainer]);
        if(removed.status!==0){report.cleanupHold=true;process.exitCode=1;}
      }
    }
  }
  if(mailpitStarted){
    const check=exec('docker',['inspect','--format',
      '{{index .Config.Labels "ozzyl.qa"}}',mailpitContainer]);
    if(check.status===0&&check.stdout.trim()==='g11-mailpit'){
      const remove=exec('docker',['rm','-f',mailpitContainer]);
      if(remove.status!==0){report.cleanupHold=true;process.exitCode=1;}
    }else if(check.status===0){report.cleanupHold=true;process.exitCode=1;}
  }
  if(started){
    try{
      if(safe('docker',['inspect','--format',
        '{{index .Config.Labels "ozzyl.qa"}}',container])!=='g11-fullqa')
        throw Error('UNRECOGNIZED_DOCKER_CONTAINER');
      safe('docker',['rm','-f',container]);clean=true;
    }catch{report.cleanupHold=true;process.exitCode=1;}
  }
}
Object.assign(report,{status:state,selected:chosen,
  summary,isolatedDockerRemoved:clean,elapsedMs:Date.now()-startedAt});
console.log(JSON.stringify(report));
