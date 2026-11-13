/**
 * Regression gate for the legacy Customer API on a fresh canonical PostgreSQL 18
 * schema, rather than on the persistent/shared local DB (which can be stale).
 * This command never runs against production and drops only its own new database.
 */
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.js';

const ownerService=new URL(config.ownerUrl),appService=new URL(config.databaseUrl);
if(process.env.NODE_ENV==='production'||
  ownerService.protocol!=='postgres:'||
  ownerService.hostname!=='127.0.0.1'||ownerService.port!=='55492'||
  ownerService.username!=='ozzyl_owner'||!ownerService.password||
  appService.protocol!=='postgres:'||
  appService.hostname!==ownerService.hostname||appService.port!==ownerService.port||
  appService.username!=='ozzyl_app'||!appService.password||
  ownerService.pathname!=='/ozzyl_billing'||appService.pathname!=='/ozzyl_billing')
  throw Error('CUSTOMER_QA_DISPOSABLE_LOCAL_ONLY');

const name='ozzyl_billing_customerqa_'+randomUUID().replaceAll('-','').slice(0,22);
const adminUrl=new URL(ownerService);adminUrl.pathname='/postgres';
const ownerUrl=new URL(ownerService);ownerUrl.pathname='/'+name;
const appUrl=new URL(appService);appUrl.pathname='/'+name;
const admin=new pg.Client({connectionString:adminUrl.toString()});
let created=false;
try{
  await admin.connect();
  const db=await admin.query('SELECT current_database() AS name, current_setting(\'server_version_num\')::int AS version, current_user AS role');
  if(db.rows[0].name!=='postgres'||db.rows[0].role!=='ozzyl_owner'||
    db.rows[0].version<180000||db.rows[0].version>=190000)
    throw Error('CUSTOMER_QA_PG18_OWNER_GUARD');
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  config.ownerUrl=ownerUrl.toString();
  config.databaseUrl=appUrl.toString();
  const {migrate}=await import('../src/migrate.js');
  await migrate();
  const env={...process.env,NODE_ENV:'test',DATABASE_URL:appUrl.toString(),
    DATABASE_OWNER_URL:ownerUrl.toString(),
    AUTH_CONTROL_DATABASE_URL:'',AUTH_SESSION_DATABASE_URL:'',
    CONSENT_WRITER_DATABASE_URL:'',CASH_REFUND_DATABASE_URL:''};
  const result=spawnSync(process.execPath,
    ['--import','tsx','--test','tests/customer-api.test.ts'],
    {cwd:process.cwd(),env,encoding:'utf8',timeout:90_000,maxBuffer:1024*1024});
  if(result.stdout)process.stdout.write(result.stdout.slice(-15_000));
  if(result.stderr)process.stderr.write(result.stderr.slice(-5_000));
  if(result.error||result.status!==0)
    throw Error('CUSTOMER_DISPOSABLE_PG18_REGRESSION_FAILED');
  process.stdout.write('CUSTOMER_DISPOSABLE_PG18_REGRESSION_PASS\n');
}finally{
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)').catch(error=>{
    process.stderr.write('CUSTOMER_QA_CLEANUP_FAILED: '+String(error).slice(0,150)+'\n');
    process.exitCode=1;
  });
  await admin.end().catch(()=>undefined);
}
