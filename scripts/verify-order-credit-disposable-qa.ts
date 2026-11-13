/**
 * Isolated Order Credit regression on a brand-new canonical PG18 database.
 * Avoids the legacy persistent port 55502 with an incompatible migration 029.
 * No production credentials, old DB mutation or migration checksum rewriting.
 */
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.js';

const appService=new URL(config.databaseUrl),ownerService=new URL(config.ownerUrl);
if(process.env.NODE_ENV==='production'||ownerService.protocol!=='postgres:'||
  ownerService.hostname!=='127.0.0.1'||ownerService.port!=='55492'||
  ownerService.pathname!=='/ozzyl_billing'||ownerService.username!=='ozzyl_owner'||
  !ownerService.password||appService.protocol!=='postgres:'||
  appService.hostname!=='127.0.0.1'||appService.port!=='55492'||
  appService.pathname!=='/ozzyl_billing'||appService.username!=='ozzyl_app'||
  !appService.password)
  throw Error('ORDER_QA_LOCAL_DISPOSABLE_ONLY');

const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const adminUrl=new URL(ownerService);adminUrl.pathname='/postgres';
const qaOwner=new URL(ownerService);qaOwner.pathname='/'+name;
const qaApp=new URL(appService);qaApp.pathname='/'+name;
const admin=new pg.Client({connectionString:adminUrl.toString()});
let created=false;
try{
  await admin.connect();
  const who=await admin.query(
    "SELECT current_database() AS database,current_user AS actor,current_setting('server_version_num')::int AS version");
  if(who.rows[0].database!=='postgres'||who.rows[0].actor!=='ozzyl_owner'||
    who.rows[0].version<180000||who.rows[0].version>=190000)
    throw Error('ORDER_QA_PG18_OWNER_GUARD');
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  config.ownerUrl=qaOwner.toString();config.databaseUrl=qaApp.toString();
  await (await import('../src/migrate.js')).migrate();
  const env={...process.env,NODE_ENV:'test',OZZYL_INTEGRATION_QA:'1',
    ORDER_AGENT01_QA_PORT:'55492',
    DATABASE_OWNER_URL:qaOwner.toString(),DATABASE_URL:qaApp.toString(),
    AUTH_SESSION_DATABASE_URL:'',AUTH_CONTROL_DATABASE_URL:'',
    CONSENT_WRITER_DATABASE_URL:'',CASH_REFUND_DATABASE_URL:''};
  const run=spawnSync(process.execPath,
    ['--import','tsx','--test','tests/order-delivery-api.test.ts'],
    {cwd:process.cwd(),env,encoding:'utf8',timeout:90_000,maxBuffer:4*1024*1024});
  if(run.stdout)process.stdout.write(run.stdout.slice(-16_000));
  if(run.stderr)process.stderr.write(run.stderr.slice(-5_000));
  if(run.error||run.status!==0)throw Error('ORDER_CREDIT_DISPOSABLE_PG18_QA_FAILED');
  process.stdout.write('ORDER_CREDIT_DISPOSABLE_PG18_QA_PASS\n');
}finally{
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)').catch(error=>{
    process.stderr.write('ORDER_QA_CLEANUP_FAILED: '+String(error).slice(0,160)+'\n');
    process.exitCode=1;
  });
  await admin.end().catch(()=>undefined);
}
