/** Private-media API integration QA in one newly created, isolated PostgreSQL DB.
 * Never uses a shared production/QA schema, and removes only its random database.
 */
import pg from 'pg';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const owner=process.env.DATABASE_OWNER_URL??'postgres://ozzyl_owner:ozzyl_local_owner_pw@127.0.0.1:55492/ozzyl_billing';
const app=process.env.DATABASE_URL??'postgres://ozzyl_app:ozzyl_local_app_pw@127.0.0.1:55492/ozzyl_billing';
const o=new URL(owner),a=new URL(app);
if(process.env.NODE_ENV==='production'||o.hostname!=='127.0.0.1'||a.hostname!=='127.0.0.1'||
  o.port!=='55492'||a.port!=='55492'||o.pathname!=='/ozzyl_billing'||a.pathname!=='/ozzyl_billing'||
  o.username!=='ozzyl_owner'||a.username!=='ozzyl_app')
  throw Error('R02 integration QA refuses non-dedicated original localhost database');
const db='ozzyl_r02_qa_'+randomBytes(8).toString('hex');
const adminUrl=new URL(o);adminUrl.pathname='/postgres';
const client=new pg.Client({connectionString:adminUrl.toString()});
await client.connect();let created=false;
try{
  await client.query('CREATE DATABASE "'+db+'" OWNER ozzyl_owner TEMPLATE template0');
  created=true;
  o.pathname='/'+db;a.pathname='/'+db;
  const result=spawnSync('npx',['tsx','--test','tests/retail-media.test.ts'],{
    cwd:process.cwd(),encoding:'utf8',timeout:60000,maxBuffer:12*1024*1024,
    env:{...process.env,NODE_ENV:'test',R02_QA_OWNER_URL:o.toString(),R02_QA_APP_URL:a.toString(),
      R02_QA_APP_PASSWORD:process.env.DATABASE_APP_PASSWORD??'ozzyl_local_app_pw'}});
  const out=result.stdout??'';
  console.log(JSON.stringify({status:result.status===0?'PASS':'FAIL',
    pass:Number(out.match(/# pass (\d+)/)?.[1]??0),
    fail:Number(out.match(/# fail (\d+)/)?.[1]??0),
    skipped:Number(out.match(/# skipped (\d+)/)?.[1]??0)}));
  if(result.status!==0){
    console.error('R02 isolated failure',out.slice(-2500),String(result.stderr??result.error??'').slice(-1300));
    process.exitCode=1;
  }
}finally{
  if(created)await client.query('DROP DATABASE "'+db+'" WITH (FORCE)');
  console.log(JSON.stringify({randomR02DatabaseRemoved:created}));
  await client.end();
}
