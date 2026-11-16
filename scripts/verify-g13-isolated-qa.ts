/**
 * G13 safe local PG18 acceptance runner: create/drop a disposable database.
 * NEVER touches the default development database, production or external providers.
 */
import {spawnSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {createServer} from 'node:net';
import {config} from '../src/config.js';

const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
if(config.production||process.env.NODE_ENV==='production'||
  app.hostname!=='127.0.0.1'||owner.hostname!=='127.0.0.1'||
  app.port!=='55492'||owner.port!=='55492'||
  app.pathname!=='/ozzyl_billing'||owner.pathname!=='/ozzyl_billing'||
  app.username!=='ozzyl_app'||owner.username!=='ozzyl_owner')
  throw Error('REFUSE: G13 QA requires approved disposable local PG18 only');
const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
const appUrl=new URL(app);appUrl.pathname='/'+name;
const ownerUrl=new URL(owner);ownerUrl.pathname='/'+name;
const env={...process.env,
  NODE_ENV:'test',DATABASE_URL:appUrl.toString(),DATABASE_OWNER_URL:ownerUrl.toString(),
  DATABASE_APP_PASSWORD:config.appPassword,OZZYL_INTEGRATION_QA:'1',
  OZZYL_REFUND_PG_TESTS:'1',OZZYL_R09_INTEGRATION:'1',ORDER_AGENT01_QA_PORT:'55492',
  OZZYL_G13_EVIDENCE_ENABLED:'1',VITE_G13_RECONCILIATION_ENABLED:'1'};
const admin=new pg.Client({connectionString:adminUrl.toString()});
await admin.connect();
let created=false;
try{
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  for(const args of [
    ['npm','run','db:migrate'],
    ['npm','run','db:migrate']
  ]){
    const result=spawnSync(args[0],args.slice(1),{
      cwd:process.cwd(),env,encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024
    });
    process.stdout.write(result.stdout||'');
    process.stderr.write(result.stderr||'');
    if(result.error||result.status!==0)
      throw result.error||Error('G13 isolated QA failed: '+args.join(' '));
  }

  // Candidate 074 is deliberately NOT in the canonical manifest. Apply it
  // only to this freshly created disposable PG18 DB after main migration replay.
  const proposedSql=readFileSync(new URL('../sql/074_g13_manual_settlement_reconciliation.sql',
    import.meta.url),'utf8');
  const candidate=new pg.Client({connectionString:ownerUrl.toString()});
  await candidate.connect();
  try{
    await candidate.query('BEGIN');
    await candidate.query(proposedSql);
    await candidate.query('COMMIT');
    const check=await candidate.query("SELECT to_regclass('public.g13_match_events') IS NOT NULL AS ok");
    if(!check.rows[0]?.ok)throw Error('G13 074 candidate missing');
    process.stdout.write('G13 disposable-only provisional 074 SQL PASS checksum='+
      createHash('sha256').update(proposedSql).digest('hex')+'\\n');
  }catch(e){await candidate.query('ROLLBACK').catch(()=>{});throw e;}
  finally{await candidate.end();}
  const focused=spawnSync('node',['--import','tsx','--test',
    'tests/g13-reconciliation-api.test.ts','tests/g13-reconciliation.test.ts'],{
    cwd:process.cwd(),env,encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024
  });
  process.stdout.write(focused.stdout||'');
  process.stderr.write(focused.stderr||'');
  if(focused.error||focused.status!==0)
    throw focused.error||Error('G13 focused QA failed');

  if(process.env.OZZYL_G13_CROSS_FINANCE_QA==='1'){
    const args=['--import','tsx','--test','--test-concurrency=1',
      'tests/cash-shift-api.test.ts',
      'tests/cash-shift-reconciliation.test.ts',
      'tests/supplier-paid-return-api.test.ts',
      'tests/supplier-paid-return-money.test.ts',
      'tests/supplier-paid-return-allocation.test.ts',
      'tests/report-cashflow.test.ts',
      'tests/finance-integrity.test.ts'];
    const regression=spawnSync('node',args,{cwd:process.cwd(),env,
      encoding:'utf8',timeout:110000,maxBuffer:16*1024*1024});
    process.stdout.write(regression.stdout||'');process.stderr.write(regression.stderr||'');
    if(regression.error||regression.status!==0)
      throw regression.error||Error('G13 related F4/F5, G03 and supplier AP QA failed');
  }
  if(process.env.OZZYL_G13_BROWSER_QA==='1'){
    async function availablePort():Promise<number>{
      const server=createServer();
      return new Promise((resolve,reject)=>{
        server.once('error',reject);
        server.listen(0,'127.0.0.1',()=>{
          const address=server.address();
          if(!address||typeof address==='string')return reject(Error('Unable to reserve port'));
          server.close(()=>resolve(address.port));
        });
      });
    }
    const apiPort=await availablePort(),webPort=await availablePort();
    if(apiPort===webPort)throw Error('QA ports collide');
    const browserEnv={...env,API_PORT:String(apiPort),WEB_PORT:String(webPort),
      APP_ORIGIN:'http://127.0.0.1:'+webPort};
    const args=['playwright','test','browser-tests/g13-reconciliation.spec.ts'];
    const browser=spawnSync('npx',args,{cwd:process.cwd(),
      env:browserEnv,encoding:'utf8',timeout:100000,maxBuffer:8*1024*1024});
    process.stdout.write(browser.stdout||'');process.stderr.write(browser.stderr||'');
    if(browser.error||browser.status!==0)
      throw browser.error||Error('G13 Chrome browser QA failed');
  }
  process.stdout.write('G13 PG18 ISOLATED QA PASS; no production or provider writes\\n');
}finally{
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  await admin.end();
}
