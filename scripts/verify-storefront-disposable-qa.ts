/**
 * One-shot, strictly local, disposable PostgreSQL 18 storefront integration QA.
 *
 * Creates a dedicated database, runs the canonical migrator, executes buyer +
 * owner HTTP acceptance tests and ALWAYS drops only this newly created name.
 * Never touches the shared billing DB, production DB or a persistent QA DB.
 */
import {randomUUID,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.js';

const fresh=process.env.OZZYL_STOREFRONT_FRESH_CLUSTER==='YES';
const qaPort=fresh?'55998':'55492';
const ownerService=new URL(config.ownerUrl);
const appService=new URL(config.databaseUrl);
if(process.env.NODE_ENV==='production'||
  ownerService.protocol!=='postgres:'||
  ownerService.hostname!=='127.0.0.1'||ownerService.port!==qaPort||
  ownerService.username!=='ozzyl_owner'||
  appService.hostname!==ownerService.hostname||appService.port!==ownerService.port||
  appService.username!=='ozzyl_app'||
  !ownerService.password||!appService.password)
  throw Error('STOREFRONT_QA_LOCAL_ONLY_GUARD');
if(fresh){
  const proof=spawnSync('docker',['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}','ozzyl-storefront-publish-fresh-qa'],{encoding:'utf8'});
  const port=spawnSync('docker',['port','ozzyl-storefront-publish-fresh-qa','5432/tcp'],{encoding:'utf8'});
  if(proof.status!==0||proof.stdout.trim()!=='storefront-publication-disposable'||port.status!==0||port.stdout.trim()!=='127.0.0.1:55998')throw Error('STOREFRONT_FRESH_CLUSTER_IDENTITY');
}

const database='ozzyl_billing_storefront_'+randomUUID().replaceAll('-','').slice(0,24);
const adminUrl=new URL(ownerService);adminUrl.pathname='/postgres';
const isolatedOwner=new URL(ownerService);isolatedOwner.pathname='/'+database;
const isolatedApp=new URL(appService);isolatedApp.pathname='/'+database;
const admin=new pg.Client({connectionString:adminUrl.toString()});
const controlLogin='ozzyl_domain_qa_'+randomBytes(5).toString('hex');
const controlSecret=randomBytes(24).toString('hex');
const refundLogin='ozzyl_cash_refund_qa_'+randomBytes(5).toString('hex');
const refundSecret=randomBytes(24).toString('hex');
let created=false,controlLoginCreated=false,refundLoginCreated=false;
try{
  await admin.connect();
  await admin.query('CREATE DATABASE "'+database+'"');
  created=true;
  config.ownerUrl=isolatedOwner.toString();
  config.databaseUrl=isolatedApp.toString();
  const {migrate}=await import('../src/migrate.js');
  await migrate();
  // Verify the same 71-file schema is a strict no-op on a second local run.
  await migrate();
  // Real independent PG18 login, not the owner or generic app role. Both this
  // role and its temporary database are deleted after the child process exits.
  await admin.query(`CREATE ROLE "${controlLogin}" LOGIN INHERIT PASSWORD '${controlSecret}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`);
  controlLoginCreated=true;
  await admin.query('GRANT ozzyl_domain_control_writer TO "'+controlLogin+
    '" WITH INHERIT TRUE, SET FALSE');
  const isolatedControl=new URL(isolatedApp);
  isolatedControl.username=controlLogin;
  isolatedControl.password=controlSecret;
  let isolatedRefund:URL|null=null;
  if(fresh&&process.env.OZZYL_V11_CORE_CONNECTED_FRESH_QA==='YES'){
    // Existing NOLOGIN privilege group only. Random disposable LOGIN is neither
    // the app nor owner. Never publish or log its synthetic password.
    await admin.query(`CREATE ROLE "${refundLogin}" LOGIN INHERIT
      PASSWORD '${refundSecret}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`);
    refundLoginCreated=true;
    await admin.query('GRANT ozzyl_cash_refund_executor TO "'+refundLogin+
      '" WITH INHERIT TRUE, SET FALSE');
    isolatedRefund=new URL(isolatedApp);
    isolatedRefund.username=refundLogin;
    isolatedRefund.password=refundSecret;
  }
  const result=spawnSync(process.execPath,
    ['--import','tsx','--test','--test-concurrency=1',
      'tests/storefront-policy.test.ts',
      ...(!fresh?['tests/storefront.integration.test.ts']:[]),
      'tests/storefront-publication-controls.integration.test.ts',
      ...(process.env.OZZYL_BUSINESS_FOCUS_QA==='YES'?['tests/business-focus-pg.integration.test.ts']:[]),
      ...(fresh&&process.env.OZZYL_CAPABILITY_FRESH_QA==='YES'?
        ['tests/a00-commerce-shop-capability-pg.test.ts']:[]),
      ...(fresh&&process.env.OZZYL_V11_CORE_CONNECTED_FRESH_QA==='YES'?
        ['tests/cash-shift-api.test.ts','tests/cash-refund-payout-api.test.ts',
         'tests/supplier-purchase-api.test.ts',
         'tests/v11-current-financial-report-pg.integration.test.ts']:[])],
    {cwd:process.cwd(),env:{...process.env,
      DATABASE_URL:isolatedApp.toString(),DATABASE_OWNER_URL:isolatedOwner.toString(),
      DOMAIN_CONTROL_DATABASE_URL:isolatedControl.toString(),DOMAIN_CONTROL_LOCAL_QA:'YES',
      CASH_REFUND_DATABASE_URL:isolatedRefund?.toString()??'',
      NODE_ENV:'test',
      ...(fresh&&process.env.OZZYL_CAPABILITY_FRESH_QA==='YES'?{
        OZZYL_A00_CAPABILITY_PG_QA:'YES',OZZYL_CAPABILITY_USE_EXISTING_ISOLATED_DB:'YES'
      }:{}),
      ...(fresh&&process.env.OZZYL_V11_CORE_CONNECTED_FRESH_QA==='YES'?{
        OZZYL_INTEGRATION_QA:'1'
      }:{})},stdio:'inherit',timeout:100000});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error('STOREFRONT_INTEGRATION_FAIL: exit '+result.status);
  process.stdout.write('STOREFRONT_DISPOSABLE_PG_QA_PASS\n');
}finally{
  if(created)await admin.query('DROP DATABASE "'+database+'" WITH (FORCE)').catch(e=>{
    process.stderr.write('CLEANUP_FAILED_FOR_DISPOSABLE_STOREFRONT_DB: '+String(e)+'\n');
    process.exitCode=1;
  });
  if(refundLoginCreated)await admin.query('DROP ROLE "'+refundLogin+'"').catch(e=>{
    process.stderr.write('CLEANUP_FAILED_FOR_DISPOSABLE_REFUND_LOGIN: '+String(e)+'\\n');
    process.exitCode=1;
  });
  if(controlLoginCreated)await admin.query('DROP ROLE "'+controlLogin+'"').catch(e=>{
    process.stderr.write('CLEANUP_FAILED_FOR_DISPOSABLE_DOMAIN_LOGIN: '+String(e)+'\\n');
    process.exitCode=1;
  });
  await admin.end().catch(()=>undefined);
}
