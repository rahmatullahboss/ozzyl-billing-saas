/** Isolated native PG18 test harness for the exact combined pharmacy candidate. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import pg from 'pg';

for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS']){
  if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
}
if(process.env.NODE_ENV==='production'||process.env.A00_PHARMACY_MANUFACTURER_DISPOSABLE_QA!=='YES')
  throw Error('DISPOSABLE_QA_REQUIRED');
const port='55885',name='ozzyl-a00-pharmacy-manufacturer-qa-'+randomUUID().slice(0,8);
const root=fileURLToPath(new URL('../',import.meta.url));
const env={...process.env,G16_QA_PORT:port,A00_COMBINED_DISPOSABLE_QA:'YES',A00_PHARMACY_MANUFACTURER_QA:'YES',A00_PHARMACY_WHOLE_LOT_TRANSFER_QA:'YES'};
let containerId;
try{
  containerId=execFileSync('docker',['run','--rm','-d','--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_DB=g16qa','-p','127.0.0.1:'+port+':5432','postgres:18'],{encoding:'utf8',timeout:30000}).trim();
  assert.match(containerId,/^[0-9a-f]{64}$/);
  let ready=false;
  for(let i=0;i<40;i++){
    const client=new pg.Client({connectionString:'postgres://postgres@127.0.0.1:'+port+'/g16qa',connectionTimeoutMillis:1000});
    try{await client.connect();const result=await client.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version,to_regclass('schema_migrations') AS existing");assert.equal(result.rows[0].db,'g16qa');assert.equal(Math.floor(result.rows[0].version/10000),18);assert.equal(result.rows[0].existing,null);ready=true;}
    catch(error){if(error instanceof assert.AssertionError)throw error;}
    finally{await client.end().catch(()=>{});}
    if(ready)break;await wait(300);
  }
  assert.ok(ready,'NEW_DISPOSABLE_DB_NOT_READY');
  for(const script of ['scripts/a00-combined-candidate-fresh-pg18-qa.ts','scripts/a00-g16-pharmacy-location-http-qa.ts','scripts/a00-combined78-catalog-pg18-qa.ts']){
    execFileSync(process.execPath,['--import','tsx',script],{cwd:root,env,stdio:'inherit',timeout:80000});
  }
  console.log('A00_PHARMACY_MANUFACTURER_NATIVE_QA_PASS');
}finally{
  if(containerId&&/^[0-9a-f]{64}$/.test(containerId)){
    execFileSync('docker',['rm','-f',containerId],{stdio:'inherit',timeout:15000});
  }
}
