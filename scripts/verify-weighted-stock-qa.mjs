/** Only fresh disposable localhost PostgreSQL. Never touches shared or production data. */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import {config} from '../src/config.js';
const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
if(config.production||process.env.NODE_ENV==='production'||
owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
owner.port!=='55492'||app.port!=='55492'||
owner.pathname!=='/ozzyl_billing'||app.pathname!=='/ozzyl_billing'||
owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app')
 throw Error('REFUSE: only dedicated localhost disposable QA supported');
const db='ozzyl_weight_qa_'+randomBytes(8).toString('hex');
const adminURL=new URL(owner);adminURL.pathname='/postgres';
const ownerDB=new URL(owner);ownerDB.pathname='/'+db;
const appDB=new URL(app);appDB.pathname='/'+db;
const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerDB.toString(),
 DATABASE_URL:appDB.toString(),DATABASE_APP_PASSWORD:config.appPassword,
 ENABLE_LOCAL_SIGNUP:'true',OZZYL_INTEGRATION_QA:'1'};
const admin=new pg.Client({connectionString:adminURL.toString()});
let created=false;
function step(command,args){
 const r=spawnSync(command,args,{cwd:process.cwd(),env,stdio:'inherit',timeout:110000});
 if(r.error||r.status!==0)throw Error('QA command failed: '+command+' '+args.join(' ')+' status '+r.status);
}
try{
 await admin.connect();
 await admin.query('CREATE DATABASE "'+db+'"');
 created=true;
 step('npm',['run','db:migrate']);
 step('npm',['run','db:migrate']);
 step('node',['--import','tsx','--test','tests/weighted-units.test.ts','tests/pos-stock-guard.test.ts','tests/stock.test.ts','tests/weighted-tracked-stock.test.ts']);
 step('node',['node_modules/@playwright/test/cli.js','test','browser-tests/weighted-stock.spec.ts']);
 console.log('WEIGHT_QA_PASS local disposable PostgreSQL; schema repeat migration, exact quantity, API stock, void, replay, browser checkout');
}catch(e){console.error('WEIGHT_QA_FAIL',String(e));process.exitCode=1;}
finally{
 if(created){
  try{await admin.query('DROP DATABASE "'+db+'" WITH (FORCE)');console.log('disposable database dropped');}
  catch(e){console.error('QA_DB_CLEANUP_FAILED',String(e));process.exitCode=1;}
 }
 await admin.end().catch(()=>{});
}
