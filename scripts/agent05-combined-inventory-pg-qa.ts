/** Agent05 G07 + G08 combined additive candidate on disposable PostgreSQL18 only. */
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {Client} from 'pg';
import {config} from '../src/config.js';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
const dedicated=process.env.AGENT05_DISPOSABLE_PG18==='YES';
const qaPort=dedicated?'55498':'55492';
if(dedicated){
  // The newer, role-isolated 259-migration chain cannot be replayed into the
  // shared 55492 cluster: private NOLOGIN roles are PostgreSQL-cluster global.
  // Accept ONLY our named, ephemeral QA container, never a random loopback DB.
  const name='ozzyl-ops07-g07g08-pg18-qa';
  const inspect=spawnSync('docker',['inspect','--format',
    '{{.Config.Image}}|{{index .Config.Labels "com.ozzyl.disposable-qa"}}|{{json .HostConfig.PortBindings}}',
    name],{encoding:'utf8',timeout:10_000});
  const facts=(inspect.stdout??'').trim().split('|');
  if(inspect.status!==0||facts.length!==3||facts[0]!=='postgres:18-alpine'||
    facts[1]!=='ops07-g07g08'||
    !facts[2].includes('"HostIp":"127.0.0.1","HostPort":"55498"'))
    throw Error('G07+G08 isolated QA requires exact disposable Docker identity/localhost port');
}
const local=(url:URL,role:string)=>url.hostname==='127.0.0.1'&&url.port===qaPort&&
  url.username===role&&url.pathname==='/ozzyl_billing';
if(config.production||process.env.NODE_ENV==='production'||
  !local(app,'ozzyl_app')||!local(owner,'ozzyl_owner'))
  throw Error('G07+G08 QA refuses non-disposable localhost PG18');
const dbName='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const uri=(u:URL,db:string)=>{const x=new URL(u);x.pathname='/'+db;return x.toString();};
const admin=new Client({connectionString:uri(owner,'postgres')});
const db=new Client({connectionString:uri(owner,dbName)});
const env={...process.env,NODE_ENV:'test',DATABASE_URL:uri(app,dbName),
  DATABASE_OWNER_URL:uri(owner,dbName),DATABASE_APP_PASSWORD:config.appPassword,
  ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
  OZZYL_INTEGRATION_QA:'1',OZZYL_G07_PILOT_SHOPS:'*',
  OZZYL_G08_PILOT_SHOPS:'*',
  AGENT05_COMBINED_PG:'1',AGENT05_COUNT_PG:'1',AGENT05_VARIANT_PG:'1'};
function run(cmd:string,args:string[],timeout=95_000){
  const p=spawnSync(cmd,args,{cwd:process.cwd(),env,encoding:'utf8',
    timeout,maxBuffer:12*1024*1024});
  const logs=(p.stdout??'')+'\n'+(p.stderr??'');
  console.log('[Agent05 combined] '+cmd+' '+args.join(' ')+'\n'+logs.slice(-5000));
  if(p.error||p.status!==0)throw Error('Combined PG18 QA failed '+String(p.error??p.status));
}
await admin.connect();let created=false,connected=false;
try{
  await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
  run('npm',['run','db:migrate'],45_000);
  run('npm',['run','db:migrate'],45_000);
  await db.connect();connected=true;
  const version=(await db.query('SHOW server_version')).rows[0].server_version as string;
  if(!version.startsWith('18.'))throw Error('PG18 required');
  if(MIGRATION_FILES[63]!=='068_g07_cycle_count.sql'||
    MIGRATION_FILES[64]!=='069_g08_product_variants.sql'||
    MIGRATION_FILES[65]!=='080_product_manufacturer_barcode_aliases.sql'||
    MIGRATION_FILES[66]!=='081_retail_smart_pack_groups.sql')
    throw Error('A00_G07_G08_MIGRATION_SEQUENCE_MISSING');
  const installed=await db.query(
    "SELECT filename FROM schema_migrations WHERE filename IN ('068_g07_cycle_count.sql','069_g08_product_variants.sql') ORDER BY filename");
  if(installed.rows.map(r=>r.filename).join(',')!==
    '068_g07_cycle_count.sql,069_g08_product_variants.sql')
    throw Error('A00_G07_G08_MIGRATIONS_NOT_INSTALLED');
  const ledger=(await db.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n as number;
  if(ledger!==MIGRATION_FILES.length)throw Error('Combined candidates changed canonical ledger: '+ledger+' vs '+MIGRATION_FILES.length);
  for(const name of ['tests/stock-cycle-api.test.ts','tests/product-variant-api.test.ts',
    'tests/agent05-combined-cycle-variant-pg.test.ts',
    'tests/agent05-g07-g08-receiving-race-pg.test.ts',
    'tests/inventory-pilot-shop-access-pg.test.ts']){
    run('node',['--import','tsx','--test',name],90_000);
  }
  console.log('[Agent05 combined] PASS '+version+'; both feature flags enabled in disposable database only, canonical ledger '+ledger);
}finally{
  if(connected)await db.end();
  if(created)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');
  await admin.end();
}
