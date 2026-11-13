/**
 * Agent05 G07 review-only PG18 acceptance. Local disposable database and
 * unnumbered SQL; it cannot alter canonical migration manifest/ledger.
 */
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {Client} from 'pg';
import {config} from '../src/config.js';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
const safe=(u:URL,role:string)=>u.hostname==='127.0.0.1' && u.port==='55492'
  && u.username===role && u.pathname==='/ozzyl_billing';
if(config.production||process.env.NODE_ENV==='production'||
  !safe(app,'ozzyl_app')||!safe(owner,'ozzyl_owner'))
  throw Error('REFUSE: only dedicated disposable loopback PostgreSQL18 is allowed');
const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const uri=(from:URL,db:string)=>{const u=new URL(from);u.pathname='/'+db;return u.toString();};
const admin=new Client({connectionString:uri(owner,'postgres')});
const db=new Client({connectionString:uri(owner,name)});
const env={...process.env,NODE_ENV:'test',DATABASE_URL:uri(app,name),
  DATABASE_OWNER_URL:uri(owner,name),DATABASE_APP_PASSWORD:config.appPassword,
  AGENT05_COUNT_PG:'1',ENABLE_G07_CYCLE_COUNT:'true'};
function run(command:string,parts:string[],timeout=60_000){
  const r=spawnSync(command,parts,{cwd:process.cwd(),env,encoding:'utf8',
    timeout,maxBuffer:12*1024*1024});
  const output=(r.stdout??'')+'\n'+(r.stderr??'');
  process.stdout.write('[Agent05 Cycle QA] '+[command,...parts].join(' ')+'\n'+output.slice(-4500)+'\n');
  if(r.error||r.status!==0)throw Error('G07 local PG failed: '+String(r.error??r.status));
}
await admin.connect();let created=false,dbConnected=false;
try{
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  run('npm',['run','db:migrate']);
  run('npm',['run','db:migrate']);
  await db.connect();dbConnected=true;
  const version=await db.query('SHOW server_version');
  if(!String(version.rows[0].server_version).startsWith('18.'))
    throw Error('Expected actual PostgreSQL18');
  const sql=await readFile(new URL('../docs/agent05-candidates/g07_cycle_count_unnumbered.sql',import.meta.url),'utf8');
  await db.query('BEGIN');
  try{await db.query(sql);await db.query('COMMIT');}
  catch(error){await db.query('ROLLBACK');throw error;}
  const schema=await db.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='inventory_cycle_counts'::regclass");
  if(!schema.rows[0].relrowsecurity||!schema.rows[0].relforcerowsecurity)
    throw Error('G07 FORCE RLS is not installed');
  const ledger=await db.query("SELECT count(*)::int AS n FROM schema_migrations");
  if(ledger.rows[0].n!==MIGRATION_FILES.length)throw Error('G07 must not register an extra migration');
  console.log('[Agent05 Cycle QA] PostgreSQL '+version.rows[0].server_version+
    ', registered canonical migrations '+ledger.rows[0].n+', unnumbered candidate outside manifest');
  run('node',['--import','tsx','--test','tests/stock-cycle-api.test.ts'],90_000);
  console.log('[Agent05 Cycle QA] PASS: isolated PostgreSQL18, 2 shops, RLS, RBAC, idempotency, ABA, approval/reject');
}finally{
  if(dbConnected)await db.end();
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  await admin.end();
}
