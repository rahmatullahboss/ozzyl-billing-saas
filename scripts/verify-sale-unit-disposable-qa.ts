/** Disposable local PostgreSQL 18 multi-UOM integration QA; never touch production. */
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.js';
const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
if(process.env.NODE_ENV==='production'||ownerUrl.protocol!=='postgres:'||
  ownerUrl.hostname!=='127.0.0.1'||ownerUrl.port!=='55492'||
  ownerUrl.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app'||
  ownerUrl.hostname!==appUrl.hostname||ownerUrl.port!==appUrl.port||
  !ownerUrl.password||!appUrl.password)
  throw Error('MULTI_UOM_QA_DISPOSABLE_LOCAL_ONLY');
const name='ozzyl_multi_uom_qa_'+randomUUID().replaceAll('-','').slice(0,18);
const adminUrl=new URL(ownerUrl);adminUrl.pathname='/postgres';
const localOwner=new URL(ownerUrl);localOwner.pathname='/'+name;
const localApp=new URL(appUrl);localApp.pathname='/'+name;
const admin=new pg.Client({connectionString:adminUrl.toString()});
let created=false;
try{
  await admin.connect();
  await admin.query('CREATE DATABASE "'+name+'"');
  created=true;
  config.ownerUrl=localOwner.toString();config.databaseUrl=localApp.toString();
  const {migrate}=await import('../src/migrate.js');
  await migrate();
  await migrate();
  const r=spawnSync(process.execPath,
    ['--import','tsx','--test','tests/sale-unit-pg.test.ts'],
    {cwd:process.cwd(),env:{...process.env,
      DATABASE_OWNER_URL:localOwner.toString(),DATABASE_URL:localApp.toString(),
      NODE_ENV:'test',SALE_UNIT_PG_QA:'YES'},stdio:'inherit',timeout:100000});
  if(r.error)throw r.error;
  if(r.status!==0)throw Error('MULTI_UOM_PG_QA_FAILED '+r.status);
  console.log('MULTI_UOM_DISPOSABLE_PG18_PASS');
}finally{
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)')
    .catch(e=>{console.error('QA_DB_CLEANUP_FAILED',String(e));process.exitCode=1;});
  await admin.end().catch(()=>undefined);
}
