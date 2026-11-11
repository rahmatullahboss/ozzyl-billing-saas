/** Agent04 isolated localhost-only PostgreSQL 18 001-039 migration and API suite. */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import pg from 'pg';
import {config} from '../src/config.js';
const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
if(config.production||process.env.NODE_ENV==='production'||
  owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
  owner.port!=='55492'||app.port!=='55492'||
  owner.pathname!=='/ozzyl_billing'||app.pathname!=='/ozzyl_billing'||
  owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app')
  throw Error('REFUSE: only dedicated 127.0.0.1:55492 disposable QA root');
const tag=randomBytes(8).toString('hex'),dbName='ozzyl_r08_qa_'+tag,
  login='ozzyl_refund_qa_'+tag,password=randomBytes(32).toString('hex');
const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
const admin=new pg.Client({connectionString:adminUrl.toString()});
const ownerQA=new URL(owner),appQA=new URL(app);
ownerQA.pathname='/'+dbName;appQA.pathname='/'+dbName;
const executorQA=new URL(appQA);executorQA.username=login;executorQA.password=password;
const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerQA.toString(),
  DATABASE_URL:appQA.toString(),DATABASE_APP_PASSWORD:config.appPassword,
  CASH_REFUND_DATABASE_URL:executorQA.toString(),ENABLE_LOCAL_SIGNUP:'true',
  OZZYL_INTEGRATION_QA:'1',ORDER_AGENT01_QA_PORT:'55492'};
let created=false,loginCreated=false;
function run(command,args){
  const result=spawnSync(command,args,{cwd:process.cwd(),env,encoding:'utf8',
    timeout:100_000,maxBuffer:15*1024*1024});
  const logs=((result.stdout||'')+'\n'+(result.stderr||'')).split('\n');
  console.log(logs.slice(-550).join('\n').replace(/postgres(?:ql)?:\/\/[^\s]+/g,'[redacted connection]'));
  if(result.error||result.status!==0)throw Error('039 QA FAILURE '+command+' exit '+result.status+' '+(result.error?.message||''));
}
async function freePort(){
  return new Promise((resolve,reject)=>{
    const server=createServer();
    server.on('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const addr=server.address(),port=addr&&typeof addr==='object'?addr.port:null;
      server.close(error=>error?reject(error):resolve(port));
    });
  });
}
try{
  await admin.connect();
  await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
  run('npm',['run','db:migrate']);
  await admin.query(`CREATE ROLE "${login}" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD '${password}'`);
  loginCreated=true;
  await admin.query('GRANT ozzyl_cash_refund_executor TO "'+login+'"');
  run('npm',['run','db:migrate']);
  run('node',['--import','tsx','--test',
    'tests/supplier-paid-return-money.test.ts',
    'tests/supplier-paid-return-api.test.ts',
    'tests/supplier-return-credit.test.ts',
    'tests/supplier-purchase-api.test.ts',
    'tests/purchase-receiving-quantity.test.ts',
    'tests/purchase-pack-conversion.test.ts',
    'tests/cash-refund-payout-api.test.ts',
    'tests/cash-shift-api.test.ts']);
  console.log('POSNEXT04_039_PG18_REGRESSION_PASS');
  if(process.env.POSNEXT04_BROWSER==='1'){
    const apiPort=await freePort(),webPort=await freePort();
    if(apiPort===webPort)throw Error('QA browser ports collided');
    Object.assign(env,{API_PORT:String(apiPort),WEB_PORT:String(webPort),
      APP_ORIGIN:'http://127.0.0.1:'+webPort,
      OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort),
      OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort});
    // Run one independent browser contract per QA job when requested. Never
    // accept a free-form test path from the environment.
    const scope=process.env.POSNEXT04_BROWSER_SPEC??'all';
    const browserFiles=scope==='paid'?['browser-tests/supplier-paid-return.spec.ts']:
      scope==='purchases'?['browser-tests/supplier-purchases.spec.ts']:
      scope==='all'?['browser-tests/supplier-paid-return.spec.ts',
        'browser-tests/supplier-purchases.spec.ts']:null;
    if(!browserFiles)throw Error('Unsupported POSNEXT04_BROWSER_SPEC');
    run('node',['node_modules/@playwright/test/cli.js','test',
      ...browserFiles,
      '--output','test-results/posnext04-'+tag]);
    console.log('POSNEXT04_039_BROWSER_PASS');
  }
}catch(error){console.error(String(error));process.exitCode=1;}
finally{
  if(created){
    try{await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');
      console.log('POSNEXT04_039_QA_DATABASE_DROPPED');}
    catch(error){console.error('POSNEXT04_039_QA_DATABASE_CLEANUP_FAILED',String(error));process.exitCode=1;}
  }
  if(loginCreated){
    try{
      await admin.query('REVOKE ozzyl_cash_refund_executor FROM "'+login+'"');
      await admin.query('DROP ROLE "'+login+'"');
      console.log('POSNEXT04_039_QA_EXECUTOR_DROPPED');
    }catch(error){console.error('POSNEXT04_039_QA_ROLE_CLEANUP_FAILED',String(error));process.exitCode=1;}
  }
  await admin.end().catch(()=>{});
}
