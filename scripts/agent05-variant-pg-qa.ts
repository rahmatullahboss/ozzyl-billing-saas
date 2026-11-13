/** G08 isolated PG18 test harness. Never production; unnumbered schema candidate only. */
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {Client} from 'pg';
import {config} from '../src/config.js';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
const safe=(u:URL,role:string)=>u.hostname==='127.0.0.1'&&u.port==='55492'
 &&u.username===role&&u.pathname==='/ozzyl_billing';
if(config.production||process.env.NODE_ENV==='production'||!safe(app,'ozzyl_app')||!safe(owner,'ozzyl_owner'))
  throw Error('G08 QA restricted to disposable localhost PostgreSQL 18');
const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const uri=(u:URL,db:string)=>{const n=new URL(u);n.pathname='/'+db;return n.toString();};
const admin=new Client({connectionString:uri(owner,'postgres')});
const db=new Client({connectionString:uri(owner,name)});
const env={...process.env,NODE_ENV:'test',DATABASE_URL:uri(app,name),
  DATABASE_OWNER_URL:uri(owner,name),DATABASE_APP_PASSWORD:config.appPassword,
  ENABLE_G08_PRODUCT_VARIANTS:'true',AGENT05_VARIANT_PG:'1'};
function run(cmd:string,args:string[],timeout=75_000){
  const p=spawnSync(cmd,args,{cwd:process.cwd(),env,encoding:'utf8',timeout,maxBuffer:10*1024*1024});
  const logs=(p.stdout??'')+'\n'+(p.stderr??'');
  console.log('[G08 PG18] '+cmd+' '+args.join(' ')+'\n'+logs.slice(-5500));
  if(p.error||p.status!==0)throw Error('G08 QA command failed '+String(p.error??p.status));
}
await admin.connect();
let created=false,connected=false;
try{
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  run('npm',['run','db:migrate']);
  run('npm',['run','db:migrate']);
  await db.connect();connected=true;
  const version=await db.query('SHOW server_version');
  if(!String(version.rows[0].server_version).startsWith('18.'))
    throw Error('PostgreSQL18 required');
  const sql=await readFile(new URL('../docs/agent05-candidates/g08_product_variants_unnumbered.sql',import.meta.url),'utf8');
  await db.query('BEGIN');
  try{await db.query(sql);await db.query('COMMIT');}
  catch(e){await db.query('ROLLBACK');throw e;}
  const row=await db.query("SELECT relrowsecurity AS rls,relforcerowsecurity AS forced FROM pg_class WHERE oid='catalog_product_variants'::regclass");
  if(!row.rows[0].rls||!row.rows[0].forced)throw Error('G08 FORCE RLS missing');
  const ledger=await db.query('SELECT count(*)::int AS entries FROM schema_migrations');
  if(ledger.rows[0].entries!==MIGRATION_FILES.length)throw Error('G08 test altered canonical migration history');
  run('node',['--import','tsx','--test','tests/product-variant-api.test.ts']);
  console.log('[G08 PG18] PASS: '+version.rows[0].server_version+
    '; immutable candidates only; '+ledger.rows[0].entries+' registered migrations unchanged');
}finally{
  if(connected)await db.end();
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  await admin.end();
}
