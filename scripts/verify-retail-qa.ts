/**
 * Local-only, isolated Retail+Expense release QA. Does not alter the default
 * development DB, production data, or other agents' disposable databases.
 * Each run creates a random throwaway PostgreSQL database and drops it in
 * finally, including on test failures.
 */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {Client} from 'pg';
import {config} from '../src/config.js';

async function freeLocalPort():Promise<number>{
  const server=createServer();
  return new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const address=server.address();
      if(!address||typeof address==='string'){server.close();reject(Error('No local port'));return;}
      server.close(()=>resolve(address.port));
    });
  });
}

async function main(){
  const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
  if(config.production || process.env.NODE_ENV==='production'
    || app.hostname!=='127.0.0.1' || owner.hostname!=='127.0.0.1'
    || app.port!=='55492' || owner.port!=='55492'
    || app.username!=='ozzyl_app' || owner.username!=='ozzyl_owner'
    || app.pathname!=='/ozzyl_billing' || owner.pathname!=='/ozzyl_billing')
    throw new Error('REFUSE: local isolated QA requires approved localhost PostgreSQL config');
  const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
  const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
  const appUrl=new URL(app);appUrl.pathname='/'+name;
  const ownerUrl=new URL(owner);ownerUrl.pathname='/'+name;
  const env={...process.env,
    NODE_ENV:'test',DATABASE_URL:appUrl.toString(),DATABASE_OWNER_URL:ownerUrl.toString(),
    DATABASE_APP_PASSWORD:config.appPassword,
    OZZYL_REFUND_PG_TESTS:'1',OZZYL_INTEGRATION_QA:'1',OZZYL_R09_INTEGRATION:'1'
  };
  const admin=new Client({connectionString:adminUrl.toString()});
  await admin.connect();
  let created=false;
  try{
    await admin.query('CREATE DATABASE "'+name+'"');
    created=true;
    for(const command of [['npm','run','db:migrate'],['npm','run','db:migrate'],['npm','test'],['npx','tsx','scripts/verify-retail-restore.ts']] as const){
      const result=spawnSync(command[0],[...command.slice(1)],{
        env,cwd:process.cwd(),stdio:'inherit',timeout:90000
      });
      if(result.error)throw result.error;
      if(result.status!==0)throw Error('QA failed: '+command.join(' ')+' (status '+result.status+')');
    }
    if(process.env.OZZYL_RETAIL_BROWSER_QA==='1'){
      const apiPort=await freeLocalPort(),webPort=await freeLocalPort();
      if(apiPort===webPort)throw Error('QA ports must be distinct');
      const browserEnv={...env,API_PORT:String(apiPort),WEB_PORT:String(webPort),
        APP_ORIGIN:'http://127.0.0.1:'+String(webPort)};
      const args=['playwright','test','browser-tests/retail-refund-integration.spec.ts',
        'browser-tests/retail-pos-ux.spec.ts','browser-tests/billing.spec.ts',
        'browser-tests/expense-live-integration.spec.ts',
        'browser-tests/pos-thermal-polish.spec.ts',
        'browser-tests/catalog-print.spec.ts'];
      const result=spawnSync('npx',args,{
        env:browserEnv,cwd:process.cwd(),stdio:'inherit',timeout:95000
      });
      if(result.error)throw result.error;
      if(result.status!==0)throw Error('Integrated browser QA failed (status '+result.status+')');
    }
    process.stdout.write('ISOLATED RETAIL QA: PASS (migration twice, API and optional browser suites)\n');
  } finally{
    if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
    await admin.end();
  }
}
await main();
