/**
 * A06 reproducible gate: one disposable localhost PostgreSQL and SERIAL test
 * files. Avoids concurrent DDL from unrelated suites sharing the same QA DB.
 * No production/shop/customer data can be reached through this entry point.
 */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readdirSync} from 'node:fs';
import {Client} from 'pg';
import {config} from '../src/config.js';

async function main(){
  const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
  if(config.production||process.env.NODE_ENV==='production'||
    app.hostname!=='127.0.0.1'||owner.hostname!=='127.0.0.1'||
    app.port!=='55492'||owner.port!=='55492'||
    app.username!=='ozzyl_app'||owner.username!=='ozzyl_owner'||
    app.pathname!=='/ozzyl_billing'||owner.pathname!=='/ozzyl_billing')
    throw Error('A06 REFUSE: only approved disposable local PostgreSQL base is allowed');
  const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
  const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
  const appUrl=new URL(app);appUrl.pathname='/'+name;
  const ownerUrl=new URL(owner);ownerUrl.pathname='/'+name;
  const env={...process.env,NODE_ENV:'test',
    DATABASE_URL:appUrl.toString(),DATABASE_OWNER_URL:ownerUrl.toString(),
    DATABASE_APP_PASSWORD:config.appPassword,
    OZZYL_REFUND_PG_TESTS:'1',OZZYL_INTEGRATION_QA:'1',
    OZZYL_R09_INTEGRATION:'1',ORDER_AGENT01_QA_PORT:'55492'};
  const admin=new Client({connectionString:adminUrl.toString()});
  await admin.connect();
  let created=false;
  try{
    await admin.query('CREATE DATABASE "'+name+'"');created=true;
    const run=(command:string[])=>{
      const r=spawnSync(command[0],command.slice(1),{
        cwd:process.cwd(),env,stdio:'inherit',timeout:120000
      });
      if(r.error)throw r.error;
      if(r.status!==0)throw Error('A06 QA FAIL: '+command.join(' ')+' status '+r.status);
    };
    run(['npm','run','db:migrate']);
    run(['npm','run','db:migrate']);
    const tests=readdirSync('tests').filter(f=>f.endsWith('.test.ts'))
      .sort().map(f=>'tests/'+f);
    if(!tests.includes('tests/a06-report-reconciliation.test.ts'))
      throw Error('A06 mandatory report reconciliation test missing');
    run(['npx','tsx','--test','--test-concurrency=1',...tests]);
    run(['npx','tsx','scripts/verify-retail-restore.ts']);
    process.stdout.write('A06 SERIAL DISPOSABLE PG QA: PASS; tests='+tests.length+' files\n');
  }finally{
    if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
    await admin.end();
  }
}
await main();
