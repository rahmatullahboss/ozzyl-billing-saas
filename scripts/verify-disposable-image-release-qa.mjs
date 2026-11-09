/**
 * Safe isolated PostgreSQL migration/test acceptance for Billing.
 * Creates a brand-new QA-only database on 127.0.0.1:55492, runs migrations
 * and suites there, then drops ONLY that random newly-created database.
 * Does not alter the shared QA database or any live deployment.
 */
import pg from 'pg';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
const owner=process.env.DATABASE_OWNER_URL ?? 'postgres://ozzyl_owner:ozzyl_local_owner_pw@127.0.0.1:55492/ozzyl_billing';
const app=process.env.DATABASE_URL ?? 'postgres://ozzyl_app:ozzyl_local_app_pw@127.0.0.1:55492/ozzyl_billing';
const ownerUrl=new URL(owner),appUrl=new URL(app);
const expectLocal=url=>url.hostname==='127.0.0.1'&&url.port==='55492'&&url.pathname==='/ozzyl_billing';
if(process.env.NODE_ENV==='production'||!expectLocal(ownerUrl)||!expectLocal(appUrl)||
  ownerUrl.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app')
  throw Error('Refusing non-dedicated original QA database');
const db='ozzyl_billing_mediaqa_'+randomBytes(8).toString('hex');
async function freePort(){
  return new Promise((resolve,reject)=>{
    const server=createServer();
    server.on('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const address=server.address();
      const port=typeof address==='object'&&address?address.port:null;
      server.close(err=>err?reject(err):resolve(port));
    });
  });
}
const adminUrl=new URL(owner);
adminUrl.pathname='/postgres';
const administrator=new pg.Client({connectionString:adminUrl.toString()});
const separateUrl=new URL(adminUrl);separateUrl.port='55502';
const separateAdministrator=new pg.Client({connectionString:separateUrl.toString()});
await administrator.connect();
let created=false,separateCreated=false,successful=false;
try {
  await administrator.query('CREATE DATABASE "'+db+'" OWNER ozzyl_owner TEMPLATE template0');
  created=true;
  await separateAdministrator.connect();
  await separateAdministrator.query('CREATE DATABASE "'+db+'" OWNER ozzyl_owner TEMPLATE template0');
  separateCreated=true;
  const o=new URL(owner),a=new URL(app);
  o.pathname='/'+db;a.pathname='/'+db;
  const env={...process.env,
    NODE_ENV:'test',
    DATABASE_OWNER_URL:o.toString(),
    DATABASE_URL:a.toString(),
    DATABASE_APP_PASSWORD:process.env.DATABASE_APP_PASSWORD??'ozzyl_local_app_pw'};
  const batchFlag=process.argv.find(value=>value.startsWith('--browser-batch='));
  const batch=batchFlag?Number(batchFlag.slice('--browser-batch='.length)):null;
  if(batchFlag&&(!Number.isInteger(batch)||batch<1||batch>100))throw Error('Invalid browser batch');
  const browserStep=batch
    ? ['node',['scripts/verify-browser.mjs']]
    : ['node',['node_modules/@playwright/test/cli.js','test','browser-tests/product-image-webp-ui.spec.ts']];
  const steps=process.argv.includes('--browser-only')||batch!==null
    ? [['npm',['run','qa:prepare']],browserStep]
    : [['npm',['run','qa:prepare']],['npm',['test']],['npm',['run','typecheck']],['npm',['run','build']]];
  for(const [program,args] of steps) {
    let stepEnv=env;
    if(program==='node'){
      const apiPort=await freePort();
      let webPort=await freePort();
      if(apiPort===webPort)webPort=await freePort();
      stepEnv={...env,API_PORT:String(apiPort),WEB_PORT:String(webPort),APP_ORIGIN:'http://127.0.0.1:'+webPort,
        ...(batch===null?{}:{OZZYL_E2E_START_BATCH:String(batch),OZZYL_E2E_END_BATCH:String(batch)})};
    }
    const r=spawnSync(program,args,{cwd:process.cwd(),env:stepEnv,encoding:'utf8',timeout:100000,maxBuffer:20*1024*1024});
    const output=r.stdout??'';
    const totals={pass:Number(output.match(/# pass (\d+)/)?.[1]??0),fail:Number(output.match(/# fail (\d+)/)?.[1]??0),skip:Number(output.match(/# skipped (\d+)/)?.[1]??0)};
    console.log(JSON.stringify({suite:args.join(' '),exitCode:r.status,totals,
      failures:[...output.matchAll(/not ok \d+[\s\S]{0,2200}/g)].slice(0,6).map(x=>x[0])}));
    if(r.status!==0 || r.error){
      console.error('Isolated QA failed:',String(r.error??r.stderr??'').slice(-1100),output.slice(-2700));
      process.exitCode=1;
      break;
    }
  }
  successful=process.exitCode!==1;
} finally {
  try {
    if(separateCreated)await separateAdministrator.query('DROP DATABASE "'+db+'" WITH (FORCE)');
  } finally {
    await separateAdministrator.end().catch(()=>undefined);
    if(created)await administrator.query('DROP DATABASE "'+db+'" WITH (FORCE)');
    console.log(JSON.stringify({disposableDatabasesRemoved:created&&separateCreated,onlyOwnRandomDatabases:true,successful}));
    await administrator.end();
  }
}
