/**
 * Run the ORIGINAL R04 authenticated Analytics/RLS regression on an isolated,
 * disposable, localhost-only PostgreSQL 18 Docker fixture. No customer DB,
 * network QA runner, remote CI, credential export, or Production mutation.
 *
 * NODE_ENV=test A00_R04_LOCAL_PG18=YES \
 *   node scripts/a00-r04-analytics-local-pg18-qa.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:net';

assert.equal(process.env.NODE_ENV,'test','Local R04 requires NODE_ENV=test');
assert.equal(process.env.A00_R04_LOCAL_PG18,'YES','Explicit local R04 opt-in required');
assert.ok(!process.env.GITHUB_ACTIONS,'Remote GitHub Actions QA forbidden');

const name='ozzyl-a00-r04-'+randomBytes(6).toString('hex');
const port=55492;
const label='a00-r04-original-analytics';
let started=false,clean=false;
let originalPassed=false;
function call(bin,args,timeout=25000,env=process.env){
 const r=spawnSync(bin,args,{encoding:'utf8',env,timeout,maxBuffer:4*1024*1024});
 return {exit:r.status,error:r.error?.code??null,
  stdout:r.stdout??'',stderr:r.stderr??''};
}
function required(bin,args,timeout=25000){
 const r=call(bin,args,timeout);
 if(r.exit!==0||r.error)
  throw Error('R04_'+bin+'_'+args[0]+'_FAILED_'+(r.error??r.exit)+
   '_'+r.stderr.slice(0,140));
 return r.stdout.trim();
}
async function assertPortFree(){
 await new Promise((resolve,reject)=>{
  const s=createServer();
  s.once('error',reject);
  s.listen(port,'127.0.0.1',()=>s.close(resolve));
 });
}
try{
 await assertPortFree();
 assert.match(required('docker',['image','inspect','--format',
  '{{.Id}}','postgres:18']),/^sha256:/);
 const sha=required('git',['rev-parse','HEAD']);
 assert.match(sha,/^[a-f0-9]{40}$/);
 if(process.env.A00_R04_EXPECTED_SHA)
  assert.equal(sha,process.env.A00_R04_EXPECTED_SHA);
 required('docker',['run','--rm','-d','--pull=never','--name',name,
  '--label','ozzyl.qa='+label,
  '--publish','127.0.0.1:55492:5432',
  '--tmpfs','/var/lib/postgresql:rw,size=1536m',
  '-e','POSTGRES_DB=postgres',
  '-e','POSTGRES_USER=ozzyl_owner',
  '-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18']);
 started=true;
 assert.equal(required('docker',['inspect','--format',
  '{{index .Config.Labels "ozzyl.qa"}}',name]),label);
 assert.equal(required('docker',['port',name,'5432/tcp']),
  '127.0.0.1:55492');
 let ready=false;
 for(let i=0;i<90;i++){
  const r=call('docker',['exec',name,'pg_isready',
   '-U','ozzyl_owner','-d','postgres'],2000);
  if(r.exit===0){ready=true;break;}
  await new Promise(resolve=>setTimeout(resolve,150));
 }
 assert.ok(ready,'Disposable PostgreSQL 18 was not ready');
 // pg_isready can briefly succeed against the image's initial bootstrap
 // server, which then shuts down before the final PostgreSQL process starts.
 let finalStart=false;
 for(let i=0;i<100;i++){
  const logs=call('docker',['logs','--tail','140',name],3000);
  const output=logs.stdout+'\n'+logs.stderr;
  if(logs.exit===0&&output.includes('PostgreSQL init process complete; ready for start up.')&&
   output.split('database system is ready to accept connections').length>=3){
   finalStart=true;break;
  }
  await new Promise(resolve=>setTimeout(resolve,150));
 }
 assert.ok(finalStart,'PostgreSQL 18 final startup after init was not observed');
 required('docker',['exec',name,'psql','-U','ozzyl_owner',
  '-d','postgres','-c','CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS']);
 const env={...process.env,
  NODE_ENV:'test',
  DATABASE_OWNER_URL:'postgres://ozzyl_owner@127.0.0.1:55492/postgres',
  DATABASE_URL:'postgres://ozzyl_app@127.0.0.1:55492/postgres',
  APP_ORIGIN:'http://127.0.0.1:5175',
  EMAIL_PROVIDER:'smtp',
  SMTP_URL:'smtp://127.0.0.1:55494',
  SMTP_FROM:'Local R04 QA <qa@example.invalid>'};
 const test=call('node',['--import','tsx','--test',
  '--test-concurrency=1','tests/retail-analytics.test.ts'],90000,env);
 console.log(test.stdout.slice(-13000));
 if(test.exit!==0||test.error)
  throw Error('ORIGINAL_R04_TEST_FAILED_'+(test.error??test.exit)+
   '_'+test.stderr.slice(-700));
 originalPassed=true;
 console.log('A00_R04_ORIGINAL_ANALYTICS_LOCAL_PG18_PASS '+sha);
}catch(error){
 console.error('A00_R04_LOCAL_PG18_HOLD '+String(error?.message??error).slice(0,280));
 process.exitCode=1;
}finally{
 if(started){
  try{
   assert.equal(required('docker',['inspect','--format',
    '{{index .Config.Labels "ozzyl.qa"}}',name]),label);
   required('docker',['rm','-f',name]);
   clean=true;
  }catch(error){
   console.error('A00_R04_QA_CLEANUP_FAILED '+String(error?.message??error));
   process.exitCode=1;
  }
 }
 console.log(JSON.stringify({originalPassed,disposableContainerRemoved:clean,
  productionChanged:false,remoteCi:false}));
}
