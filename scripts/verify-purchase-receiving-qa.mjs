/** Local-only G01 receiving acceptance. Creates and drops ONE owned PostgreSQL QA database. */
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
  throw Error('REFUSE: only approved 127.0.0.1:55492 QA source');
const tag=randomBytes(8).toString('hex');
const name='ozzyl_r08_qa_'+tag;
const login='ozzyl_refund_qa_'+tag;
const password=randomBytes(32).toString('hex');
const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
const admin=new pg.Client({connectionString:adminUrl.toString()});
const ownerQa=new URL(owner),appQa=new URL(app);
ownerQa.pathname='/'+name;appQa.pathname='/'+name;
const executorQa=new URL(appQa);executorQa.username=login;executorQa.password=password;
const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerQa.toString(),
  DATABASE_URL:appQa.toString(),DATABASE_APP_PASSWORD:config.appPassword,
  CASH_REFUND_DATABASE_URL:executorQa.toString(),
  ENABLE_LOCAL_SIGNUP:'true',OZZYL_INTEGRATION_QA:'1',ORDER_AGENT01_QA_PORT:'55492'};
let created=false,createdLogin=false;
function localPort(){
  return new Promise((resolve,reject)=>{
    const server=createServer();
    server.on('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const addr=server.address();const port=addr&&typeof addr==='object'?addr.port:null;
      server.close(err=>err?reject(err):resolve(port));
    });
  });
}
function run(command,args){
  const r=spawnSync(command,args,{cwd:process.cwd(),env,encoding:'utf8',timeout:90000,maxBuffer:12*1024*1024});
  const logs=(r.stdout||'')+'\n'+(r.stderr||'');
  const tail=logs.split('\n').slice(-650).join('\n');
  console.log(tail.replace(/postgres(?:ql)?:\/\/[^\s]+/g,'[redacted connection]'));
  if(r.error||r.status!==0)throw Error('QA_FAIL '+command+' status '+r.status+' '+(r.error?.message||''));
}
try{
  await admin.connect();
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  run('npm',['run','db:migrate']);
  // Global PG login is unique to this disposable run, never reuses app or owner credentials.
  // The migration-created NOLOGIN role holds only scoped refund/idempotency grants.
  await admin.query('CREATE ROLE "'+login+'" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD \''+password+'\'');
  createdLogin=true;
  await admin.query('GRANT ozzyl_cash_refund_executor TO "'+login+'"');
  run('npm',['run','db:migrate']);
  run('node',['--import','tsx','--test','tests/purchase-receiving-quantity.test.ts',
    'tests/purchase-pack-conversion.test.ts','tests/supplier-return-credit.test.ts',
    'tests/supplier-purchase-api.test.ts','tests/cash-shift-reconciliation.test.ts','tests/cash-shift-api.test.ts',
    'tests/cash-refund-payout-api.test.ts',
    'tests/retail-refund-api-integrated.test.ts','tests/retail-regression.test.ts',
    'tests/retail-security.test.ts','tests/report-cashflow.test.ts']);
  console.log('POS_G01_G03_QA_PASS: disposable PG migrations through 038 replayed; supplier receiving/return and cash shift/source evidence/tenant tests');
  if(process.env.POSNEXT03_BROWSER==='1'){
    const apiPort=await localPort(),webPort=await localPort();
    if(apiPort===webPort)throw Error('Browser QA ports collided');
    Object.assign(env,{API_PORT:String(apiPort),WEB_PORT:String(webPort),
      APP_ORIGIN:'http://127.0.0.1:'+webPort,
      OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort),
      OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort});
    run('node',['node_modules/@playwright/test/cli.js','test','browser-tests/cash-shift.spec.ts',
      '--output','test-results/posnext03-'+tag]);
    console.log('POSNEXT03_CASH_REFUND_BROWSER_PASS');
  }
}catch(e){console.error(String(e));process.exitCode=1;}
finally{
  if(created){
    try{await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');console.log('G01_QA_DB_DROPPED');}
    catch(e){console.error('G01_QA_DB_CLEANUP_FAILED',String(e));process.exitCode=1;}
  }
  if(createdLogin){
    try{
      await admin.query('REVOKE ozzyl_cash_refund_executor FROM "'+login+'"');
      await admin.query('DROP ROLE "'+login+'"');
      console.log('G03_DISPOSABLE_EXECUTOR_LOGIN_DROPPED');
    }catch(e){console.error('G03_EXECUTOR_LOGIN_CLEANUP_FAILED',String(e));process.exitCode=1;}
  }
  await admin.end().catch(()=>{});
}
