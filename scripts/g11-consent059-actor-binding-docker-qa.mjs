/**
 * Read-only external safety envelope for the isolated CP86 059 actor-forgery
 * negative control. Child writes only to a randomly named disposable PG18 DB;
 * the injected consent event is ROLLED BACK. No real session, payment or mail.
 *
 * G11_CONSENT_REDTEAM_LOCAL=YES G11_EXPECTED_SHA=<sha>
 * node --import tsx scripts/g11-consent059-actor-binding-docker-qa.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';

assert.equal(process.env.G11_CONSENT_REDTEAM_LOCAL,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS);
assert.match(process.env.G11_EXPECTED_SHA??'',/^[a-f0-9]{40}$/);
function exec(file,args,{timeout=105000}={}){
  const result=spawnSync(file,args,{
    cwd:process.cwd(),encoding:'utf8',timeout,maxBuffer:6*1024*1024
  });
  return {
    exit:result.status,error:result.error?.code??null,
    stdout:result.stdout??'',stderr:result.stderr??''
  };
}
assert.equal(exec('git',['rev-parse','HEAD']).stdout.trim(),
  process.env.G11_EXPECTED_SHA);
const tag=randomBytes(7).toString('hex');
const pgName='ozzyl-g11-059-pg-'+tag;
const nodeName='ozzyl-g11-059-node-'+tag;
const pass=randomBytes(24).toString('hex');
const appPass=randomBytes(24).toString('hex');
let started=false,port=null,client=null,clean=false;
const report={sourceSha:process.env.G11_EXPECTED_SHA,
  productionDatabaseMutated:false,syntheticConsentRolledBack:true};
function safe(program,args,timeout=45000){
  const r=exec(program,args,{timeout});
  if(r.exit!==0||r.error)throw Error('QA_PROCESS_'+program+'_'+args[0]+
    '_FAILED_'+(r.error??r.exit));
  return r.stdout.trim();
}
let stage='start';
try{
  stage='create_disposable_pg';
  safe('docker',['run','--rm','-d','--pull=never','--name',pgName,
    '--label','ozzyl.qa=g11-consent-059',
    '--publish','127.0.0.1::55492',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '-e','POSTGRES_DB=ozzyl_billing','-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_PASSWORD='+pass,'postgres:18-alpine','-c','port=55492']);
  started=true;
  assert.equal(safe('docker',['inspect','--format',
    '{{index .Config.Labels "ozzyl.qa"}}',pgName]),'g11-consent-059');
  const p=safe('docker',['port',pgName,'55492/tcp']);
  const m=/127\.0\.0\.1:(\d+)/.exec(p);
  assert.ok(m,'PostgreSQL Docker port not loopback-only');
  port=Number(m[1]);
  stage='wait_for_pg18';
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
  assert.ok(client,'PostgreSQL18 unavailable');
  const version=await client.query(
    "SELECT current_setting('server_version_num')::int AS n");
  assert.ok(version.rows[0].n>=180000&&version.rows[0].n<190000);
  await client.query(
    "CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '"+appPass+"'");
  stage='run_059_negative_control';
  const db='postgres://';
  const env=[
    ['NODE_ENV','test'],
    ['G11_CONSENT_REDTEAM_LOCAL','YES'],
    ['DATABASE_OWNER_URL',db+'ozzyl_owner:'+pass+'@127.0.0.1:55492/ozzyl_billing'],
    ['DATABASE_URL',db+'ozzyl_app:'+appPass+'@127.0.0.1:55492/ozzyl_billing'],
    ['DATABASE_APP_PASSWORD',appPass],
    ['DEALER_PLATFORM_ENABLED','false'],
    ['APP_ORIGIN','http://127.0.0.1:5175'],
    ['EMAIL_PROVIDER','smtp'],
    ['SMTP_URL','smtp://127.0.0.1:55494'],
    ['SMTP_FROM','Local G11 QA <qa@example.invalid>']
  ];
  const child=exec('docker',['run','--rm','--pull=never',
    '--name',nodeName,'--label','ozzyl.qa=g11-consent-node',
    '--network','container:'+pgName,
    '--mount','type=bind,src='+process.cwd()+',dst='+process.cwd(),
    '--workdir',process.cwd(),
    '--user',String(process.getuid?.()??1000)+':'+String(process.getgid?.()??1000),
    ...env.flatMap(([key,value])=>['--env',key+'='+value]),
    'node:22','node','--import','tsx',
    'scripts/verify-a00-g11-cp86-canonical-consent-059-pg18.mjs'],
    {timeout:105000});
  const evidence=(child.stdout??'').split('\n').map(line=>{
    try{return JSON.parse(line);}catch{return null;}
  }).filter(Boolean).find(x=>x.status?.includes('ACTOR_BINDING'));
  if(!evidence)
    throw Error('CHILD_NEGATIVE_TEST_RESULT_MISSING_'+child.exit);
  assert.equal(child.stdout.includes('QA_CONSENT_DATABASE_DROPPED'),true,
    'Synthetic 059 DB was not removed by child');
  if(evidence.status==='A00_CP86_CONSENT_059_ACTOR_BINDING_HOLD'&&
     evidence.forgedOwnerConsentAcceptedWithoutSession===true&&
     evidence.crossShopConsentAcceptedWithoutSession===true&&
     evidence.crossShopProbeTransactionRolledBack===true&&child.exit===2){
    Object.assign(report,{status:'G11_059_SQL_ROLE_ACTOR_FORGERY_REPRODUCED_HOLD',
      actorAuthenticated:false,syntheticWriteAccepted:true,
      crossShopForgeryAccepted:true,databaseDropped:true,
      other059TestsPassed:true});
    process.exitCode=2;
  }else if(evidence.status==='A00_CP86_CONSENT_059_ACTOR_BINDING_PASS'&&
           evidence.forgedOwnerConsentAcceptedWithoutSession===false&&child.exit===0){
    Object.assign(report,{status:'G11_059_SQL_ROLE_ACTOR_BINDING_DENIED_PASS',
      actorAuthenticated:false,syntheticWriteAccepted:false,
      databaseDropped:true});
  }else throw Error('UNEXPECTED_CHILD_SECURITY_RESULT_'+evidence.status);
}catch(error){
  report.status='G11_059_QA_INFRASTRUCTURE_HOLD';
  report.stage=stage;
  report.reason=String(error?.message??error).slice(0,190);
  process.exitCode=1;
}finally{
  if(client)await client.end().catch(()=>undefined);
  if(started){
    const child=exec('docker',['inspect','--format',
      '{{index .Config.Labels "ozzyl.qa"}}',nodeName]);
    if(child.exit===0&&child.stdout.trim()==='g11-consent-node')
      exec('docker',['rm','-f',nodeName]);
    try{
      if(safe('docker',['inspect','--format',
        '{{index .Config.Labels "ozzyl.qa"}}',pgName])!=='g11-consent-059')
        throw Error('Unexpected container');
      safe('docker',['rm','-f',pgName]);clean=true;
    }catch{report.cleanupHold=true;process.exitCode=1;}
  }
}
report.disposableDockerRemoved=clean;
console.log(JSON.stringify(report));
