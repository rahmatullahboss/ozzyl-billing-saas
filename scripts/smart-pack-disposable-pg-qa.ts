/** Smart Pack isolated, self-cleaning PG18 route and RLS acceptance.
 * Never connects to production/shared merchant data. Does not run in CI.
 */
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {Client} from 'pg';
import {config} from '../src/config.js';

const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
const allowed=(url:URL,role:string)=>url.hostname==='127.0.0.1'&&url.port==='55492'&&
  url.username===role&&url.pathname==='/ozzyl_billing';
if(config.production||process.env.NODE_ENV==='production'||
  !allowed(app,'ozzyl_app')||!allowed(owner,'ozzyl_owner'))
  throw Error('REFUSED: Smart Pack PG QA requires dedicated 127.0.0.1:55492 owner and app baseline');

const database='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const db=(url:URL,name:string)=>{const copy=new URL(url);copy.pathname='/'+name;return copy.toString();};
const admin=new Client({connectionString:db(owner,'postgres')});
const env={...process.env,NODE_ENV:'test',DATABASE_URL:db(app,database),
  DATABASE_OWNER_URL:db(owner,database),DATABASE_APP_PASSWORD:config.appPassword,
  OZZYL_SMART_PACK_ENABLED:'true',OZZYL_SMART_PACK_PG_QA:'1',
  OZZYL_INTEGRATION_QA:'1'};
function run(args:string[],timeout=110000){
  const result=spawnSync(args[0],args.slice(1),{
    env,cwd:process.cwd(),encoding:'utf8',timeout,maxBuffer:16*1024*1024
  });
  const output=(result.stdout??'')+'\n'+(result.stderr??'');
  process.stdout.write('[Smart Pack PG18] '+args.join(' ')+'\n'+output.slice(-9000)+'\n');
  if(result.error||result.status!==0)throw Error('Smart Pack PG QA failed: '+String(result.error??result.status));
}
await admin.connect();
let created=false;
try{
  await admin.query('CREATE DATABASE "'+database+'"');
  created=true;
  run(['npm','run','db:migrate'],90000);
  // The canonical runner now installs numbered 081; replay must be a no-op.
  run(['npm','run','db:migrate'],90000);
  const schemaOwner=new Client({connectionString:db(owner,database)});
  try{
    await schemaOwner.connect();
    const policies=await schemaOwner.query(
      "SELECT tablename,relrowsecurity,relforcerowsecurity FROM pg_tables t JOIN pg_class c ON c.relname=t.tablename "+
      "WHERE t.schemaname='public' AND t.tablename IN ('retail_scan_groups','retail_scan_group_items')"
    );
    if(policies.rowCount!==2||policies.rows.some(p=>!p.relrowsecurity||!p.relforcerowsecurity))
      throw Error('Registered Smart Pack 081 missing FORCE RLS');
    const installed=await schemaOwner.query(
      "SELECT filename FROM schema_migrations WHERE filename='081_retail_smart_pack_groups.sql'"
    );
    if(installed.rowCount!==1)throw Error('Smart Pack 081 not recorded in checksum ledger');
  }finally{await schemaOwner.end();}
  run(['node','--import','tsx','--test','tests/smart-pack-api-pg.test.ts'],90000);
  process.stdout.write('[Smart Pack PG18] PASS; isolated database '+database+'; discarded after run\n');
}finally{
  if(created)await admin.query('DROP DATABASE "'+database+'" WITH (FORCE)');
  await admin.end();
}
