/**
 * Local-only, isolated Retail+Expense release QA. Does not alter the default
 * development DB, production data, or other agents' disposable databases.
 * Each run creates a random throwaway PostgreSQL database and drops it in
 * finally, including on test failures.
 */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readdirSync} from 'node:fs';
import {createServer} from 'node:net';
import {hostname} from 'node:os';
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
  const configuredName=decodeURIComponent(app.pathname.slice(1));
  const useCurrentDb=process.env.OZZYL_LOCAL_CI==='1'&&
    process.env.OZZYL_LOCAL_CI_HOST==='pcare'&&Boolean(process.env.OZZYL_LOCAL_CI_RUN_ID)&&
    process.platform==='linux'&&hostname()==='pcare'&&
    /^ozzyl_r08_qa_[a-f0-9]{16}$/.test(configuredName);
  if(config.production || process.env.NODE_ENV!=='test'
    || app.hostname!=='127.0.0.1' || owner.hostname!=='127.0.0.1'
    || app.port!=='55492' || owner.port!=='55492'
    || app.username!=='ozzyl_app' || owner.username!=='ozzyl_owner'
    || owner.pathname!==app.pathname
    || !(configuredName==='ozzyl_billing'||useCurrentDb))
    throw new Error('REFUSE: local isolated QA requires approved localhost PostgreSQL config');
  const tag=randomBytes(8).toString('hex');
  const name=useCurrentDb?configuredName:'ozzyl_r08_qa_'+tag;
  const login='ozzyl_refund_qa_'+tag;
  const password=randomBytes(32).toString('hex');
  // Distinct restricted identities for real signup/session tests in this disposable DB.
  // Never grant the ordinary app credential identity/session write privileges.
  const authControlLogin='ozzyl_authcontrol_qa_'+tag;
  const authSessionLogin='ozzyl_authsession_qa_'+tag;
  const authControlPassword=randomBytes(32).toString('hex');
  const authSessionPassword=randomBytes(32).toString('hex');
  const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
  const appUrl=new URL(app);appUrl.pathname='/'+name;
  const ownerUrl=new URL(owner);ownerUrl.pathname='/'+name;
  const executorUrl=new URL(appUrl);executorUrl.username=login;executorUrl.password=password;
  const authControlUrl=new URL(appUrl);
  authControlUrl.username=authControlLogin;
  authControlUrl.password=authControlPassword;
  const authSessionUrl=new URL(appUrl);
  authSessionUrl.username=authSessionLogin;
  authSessionUrl.password=authSessionPassword;
  const env={...process.env,
    NODE_ENV:'test',DATABASE_URL:appUrl.toString(),DATABASE_OWNER_URL:ownerUrl.toString(),
    DATABASE_APP_PASSWORD:config.appPassword,CASH_REFUND_DATABASE_URL:executorUrl.toString(),
    AUTH_CONTROL_DATABASE_URL:authControlUrl.toString(),
    AUTH_SESSION_DATABASE_URL:authSessionUrl.toString(),
    OZZYL_REFUND_PG_TESTS:'1',OZZYL_INTEGRATION_QA:'1',OZZYL_R09_INTEGRATION:'1',
    ORDER_AGENT01_QA_PORT:'55492'
  };
  const admin=new Client({connectionString:adminUrl.toString()});
  await admin.connect();
  let created=false,createdLogin=false;
  let createdControlLogin=false,createdSessionLogin=false;
  try{
    if(!useCurrentDb){
      await admin.query('CREATE DATABASE "'+name+'"');
      created=true;
      process.stdout.write('LOCAL QA disposable database '+name+' created (owner/app role only until migration)\n');
    }else{
      process.stdout.write('LOCAL CI reusing owner-created disposable database '+name+'; outer runner owns database cleanup\n');
    }
    // Focused product/UX browser smoke uses dedicated catalog DB assertions.
    // General and tracked release modes still run the complete backend suite.
    const browserMode=process.env.OZZYL_RETAIL_BROWSER_QA??'';
    const focusedUiQa=['product','ux','barcode','barcode-api','i18n','browser','ble','scan','quick-save','pharmacy-lookup','cash-refund','catalog-import','browser-only'].includes(browserMode);
    if(process.env.OZZYL_RETAIL_BROWSER_QA==='browser')
      process.stdout.write('FOCUSED BROWSER QA: complete native tests must be certified separately; running catalog/restore checks only\n');
    // Optional complete native QA sharding: exactly six disjoint test-file subsets,
    // each running on its own isolated PostgreSQL database under the same RLS guards.
    // Default runner behavior is unchanged. The six shards cover every *.test.ts.
    const shardText=process.env.OZZYL_RETAIL_NATIVE_QA_SHARD;
    let shardFiles:string[]|null=null;
    if(shardText!==undefined){
      const parsed=/^([1-6])\/6$/.exec(shardText);
      if(!parsed||(process.env.OZZYL_RETAIL_BROWSER_QA && (process.env.OZZYL_RETAIL_BROWSER_QA!=='1'||!process.env.OZZYL_RETAIL_BATCH)))
        throw Error('OZZYL_RETAIL_NATIVE_QA_SHARD requires 1/6..6/6; optional browser mode must be a single OZZYL_RETAIL_BROWSER_QA=1 batch');
      const files=readdirSync('tests').filter(file=>file.endsWith('.test.ts')).sort();
      shardFiles=files.filter((_,i)=>i%6===Number(parsed[1])-1).map(file=>'tests/'+file);
      // Long shards 4/6, 5/6 and 6/6 can be certified in two disjoint disposable passes.
      // The lexically sorted test-file list is partitioned at the same
      // deterministic midpoint in both runs; never drop a test path.
      const part=process.env.OZZYL_RETAIL_NATIVE_QA_PART;
      if(part!==undefined){
        if(!['4/6','5/6','6/6'].includes(shardText)||(part!=='A'&&part!=='B'))
          throw Error('NATIVE_QA_PART_ONLY_SHARD_4_5_OR_6_A_OR_B');
        const all=shardFiles.length;
        const midpoint=Math.ceil(all/2);
        shardFiles=part==='A'?shardFiles.slice(0,midpoint):shardFiles.slice(midpoint);
        process.stdout.write('NATIVE QA '+shardText+'/'+part+
          ' disposable partition '+shardFiles.length+'/'+all+' files\n');
      }
      // Agent5 focused R10 opt-ins use the actual sorted 6/6-B partition.
      // Keep the original isolation, roles, migration and restore gates intact.
      if(process.env.OZZYL_RETAIL_NATIVE_QA_FOCUS!==undefined){
        if(process.env.OZZYL_RETAIL_NATIVE_QA_FOCUS!=='R10'||
           shardText!=='6/6'||part!=='B'||
           !(shardFiles.includes('tests/retail-regression.test.ts')||
             (process.env.OZZYL_LOCAL_R10_FOCUS==='YES'&&process.env.OZZYL_LOCAL_CI==='1'&&
              process.env.OZZYL_LOCAL_CI_HOST==='pcare'&&hostname()==='pcare'&&
              Boolean(process.env.OZZYL_LOCAL_CI_RUN_ID)&&files.includes('retail-regression.test.ts'))))
          throw Error('R10_FOCUS_REQUIRES_NATIVE_6B_PARTITION');
        shardFiles=['tests/retail-regression.test.ts'];
      }
      if(!shardFiles.length)throw Error('Native QA shard contains no test files');
      process.stdout.write('NATIVE QA SHARD '+shardText+' — '+shardFiles.length+'/'+files.length+' test files; isolated DB\n');
    }
    const commands:readonly (readonly string[])[]=shardFiles ? [
      ['npm','run','db:migrate'],['npm','run','db:migrate'],
      ['node','--import','tsx','--test','--test-concurrency=1',...shardFiles],
      ['npx','tsx','scripts/verify-retail-restore.ts']
    ] : browserMode==='browser-only' ? [
      ['npm','run','qa:prepare'],['npm','run','db:migrate'],['npm','run','db:migrate']
    ] : focusedUiQa ? [
      ['npm','run','db:migrate'],['npm','run','db:migrate'],
      ['npx','tsx','--test',...(process.env.OZZYL_RETAIL_BROWSER_QA==='quick-save'?['tests/quick-sale-catalog-api.test.ts']:process.env.OZZYL_RETAIL_BROWSER_QA==='pharmacy-lookup'?['tests/pharmacy-lookup-pg.test.ts']:process.env.OZZYL_RETAIL_BROWSER_QA==='barcode-api'?['tests/stock.test.ts']:['tests/retail-catalog.test.ts'])],
      ['npx','tsx','scripts/verify-retail-restore.ts']
    ] : [['npm','run','qa:prepare'],['npm','run','db:migrate'],['npm','run','test:serial'],['npx','tsx','scripts/verify-retail-restore.ts']];
    // Agent 5 cash-refund focus already has independent combined PG18 restore
    // evidence; the legacy restore runner insists on the old Compose container.
    const runnableCommands=process.env.OZZYL_RETAIL_BROWSER_QA==='cash-refund'
      ? commands.filter(c=>c[2]!=='scripts/verify-retail-restore.ts') : commands;
    for(const [index,command] of runnableCommands.entries()){
      const result=spawnSync(command[0],[...command.slice(1)],{
        env,cwd:process.cwd(),stdio:'inherit',timeout:900000
      });
      if(result.error)throw result.error;
      if(result.status!==0)throw Error('QA failed: '+command.join(' ')+' (status '+result.status+')');
      // Migration 038 defines NOLOGIN executor role. Create a random short-lived
      // restricted LOGIN only after migration and grant *only* that role; never
      // turn the ordinary application user into a payout executor.
      if(index===0){
        await admin.query('CREATE ROLE "'+login+'" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD $1'.replace('$1',"'"+password+"'"));
        createdLogin=true;
        await admin.query('GRANT ozzyl_cash_refund_executor TO "'+login+'"');
        // 061/062 create restricted NOLOGIN groups after the first canonical
        // migration. Each QA LOGIN has exactly one privileged membership.
        // No owner credentials are injected into the HTTP test process.
        await admin.query('CREATE ROLE "'+authControlLogin+
          '" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD \''+
          authControlPassword+'\'');
        createdControlLogin=true;
        await admin.query('GRANT ozzyl_auth_control_writer TO "'+authControlLogin+
          '" WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
        await admin.query('CREATE ROLE "'+authSessionLogin+
          '" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD \''+
          authSessionPassword+'\'');
        createdSessionLogin=true;
        await admin.query('GRANT ozzyl_auth_session_writer TO "'+authSessionLogin+
          '" WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
      }
    }
    if(['1','tracked','product','ux','barcode','i18n','browser','ble','scan','cash-refund','catalog-import','all','browser-only'].includes(browserMode)){
      const apiPort=await freeLocalPort(),webPort=await freeLocalPort();
      if(apiPort===webPort)throw Error('QA ports must be distinct');
      const browserEnv={...env,API_PORT:String(apiPort),WEB_PORT:String(webPort),
        APP_ORIGIN:'http://127.0.0.1:'+String(webPort),
        OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+String(webPort)};
      if(browserMode==='all'||browserMode==='browser-only'){
        // Full isolated 72-batch suite must run inside this process so the
        // short-lived, least-privilege auth/session writer URLs remain available
        // to every authenticated browser server. The outer Local CI owns DB cleanup.
        const fullBrowserEnv={...browserEnv};
        if(browserMode==='all'){
          // Full-release CI must never inherit a prior targeted batch range.
          fullBrowserEnv.OZZYL_E2E_START_BATCH='1';
          fullBrowserEnv.OZZYL_E2E_END_BATCH='72';
          fullBrowserEnv.OZZYL_E2E_REQUIRE_FULL='1';
        }else{
          // Standalone browser-only QA may target one explicit batch for diagnosis.
          delete fullBrowserEnv.OZZYL_E2E_REQUIRE_FULL;
        }
        const result=spawnSync(process.execPath,['scripts/verify-browser.mjs'],{
          env:fullBrowserEnv,cwd:process.cwd(),stdio:'inherit',timeout:7_200_000
        });
        if(result.error)throw result.error;
        if(result.status!==0)throw Error('Full isolated browser QA failed (status '+result.status+')');
      }else{
        // Keep production's strict six-signups-per-IP rate limit unchanged.
        // Each Playwright command starts a fresh isolated Fastify server, so a
        // sequential all-in-one synthetic signup batch cannot hit the limit.
        const browserBatches=process.env.OZZYL_RETAIL_BROWSER_QA==='cash-refund' ? [
          // Agent 5: real authenticated Owner/Cashier/foreign-tenant cash payout
          // against a short-lived PG18 and restricted executor login.
          ['browser-tests/cash-shift.spec.ts']
        ] : process.env.OZZYL_RETAIL_BROWSER_QA==='scan' ? [
          // Actual POS scanner → cart/quantity browser QA under a disposable
          // Owner session. This must never reopen public signup in Auth064.
          ['browser-tests/scan-listener.spec.ts']
        ] : process.env.OZZYL_RETAIL_BROWSER_QA==='ble' ? [
          // Auth064 contains public signup writes. Exercise the *real* BLE controller
          // with a synthetic receipt instead of bypassing the fail-closed auth gate.
          ['browser-tests/ble-singleflight-public-harness.spec.ts']
        ] : process.env.OZZYL_RETAIL_BROWSER_QA==='i18n' ? [
          ['browser-tests/billing.spec.ts','--grep','mobile viewport keeps cashier billing usable'],
          ['browser-tests/i18n.spec.ts']
        ] : process.env.OZZYL_RETAIL_BROWSER_QA==='barcode' ? [
          ['browser-tests/scan-listener.spec.ts','browser-tests/barcode-roundtrip.spec.ts','browser-tests/stock-labels.spec.ts']
        ] : process.env.OZZYL_RETAIL_BROWSER_QA==='catalog-import' ? [
          ['browser-tests/catalog-import.spec.ts']
        ] : process.env.OZZYL_RETAIL_BROWSER_QA==='product' ? [
          ['browser-tests/catalog-import.spec.ts','browser-tests/catalog-print.spec.ts']
        ] : process.env.OZZYL_RETAIL_BROWSER_QA==='ux' ? [
          ['browser-tests/retail-ux-cost-staff-delivery.spec.ts'],
          ['browser-tests/retail-refund-integration.spec.ts'],
          ['browser-tests/customers.spec.ts','browser-tests/catalog-print.spec.ts']
        ] : process.env.OZZYL_RETAIL_BROWSER_QA==='tracked' ? [
          ['browser-tests/tracked-orders-flow.spec.ts','browser-tests/tracked-orders-print-default.spec.ts','browser-tests/tracked-orders-qa.spec.ts'],
          ['browser-tests/tracked-orders-role-qa.spec.ts','browser-tests/customers.spec.ts']
        ] : [
          // Isolate high-cost browser flows so an old test does not consume the whole
          // 95s Playwright budget or exhaust the six-signups-per-IP rate limit.
          ['browser-tests/retail-pos-ux.spec.ts','browser-tests/billing.spec.ts'],
          ['browser-tests/expense-live-integration.spec.ts','browser-tests/pos-thermal-polish.spec.ts'],
          ['browser-tests/catalog-print.spec.ts','browser-tests/dashboard-settings-layout.spec.ts'],
          ['browser-tests/retail-refund-integration.spec.ts','browser-tests/subscription-notice.spec.ts'],
          ['browser-tests/discount-print.spec.ts','browser-tests/invoice-studio.spec.ts'],
          ['browser-tests/bluetooth-printer.spec.ts']
        ];
        const selectedBatch=process.env.OZZYL_RETAIL_BATCH;
        const chosenBatches=selectedBatch ? (()=>{
          const number=Number(selectedBatch);
          if(!['1','browser'].includes(browserMode)||!Number.isInteger(number)||number<1||number>browserBatches.length)
            throw Error('OZZYL_RETAIL_BATCH requires 1-based batch in OZZYL_RETAIL_BROWSER_QA=1 or browser mode');
          return [browserBatches[number-1]];
        })() : browserBatches;
        for(const files of chosenBatches){
          const result=spawnSync('npx',['playwright','test',...files],{
            env:browserEnv,cwd:process.cwd(),stdio:'inherit',timeout:95000
          });
          if(result.error)throw result.error;
          if(result.status!==0)throw Error('Integrated browser QA failed (status '+result.status+')');
        }
      }
    }
    process.stdout.write('ISOLATED RETAIL QA: PASS (migration twice, API and optional browser suites)\n');
  } finally{
    try{
      if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
    } finally {
      try{
        if(createdSessionLogin)await admin.query('DROP ROLE "'+authSessionLogin+'"');
      }finally{
        try{
          if(createdControlLogin)await admin.query('DROP ROLE "'+authControlLogin+'"');
        }finally{
          try{
            if(createdLogin){
              await admin.query('REVOKE ozzyl_cash_refund_executor FROM "'+login+'"');
              await admin.query('DROP ROLE "'+login+'"');
            }
          }finally{
            await admin.end();
          }
        }
      }
    }
  }
}
await main();
