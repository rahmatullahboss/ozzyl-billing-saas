// Safely run stock-agent verification against a dedicated LOCAL synthetic PostgreSQL database.
// This prevents another agent's recurring 001 migration (which revokes table privileges)
// from temporarily removing our migration-006 grants in a shared QA database.
import {spawn} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.ts';

const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
if(config.production||!['127.0.0.1','localhost'].includes(owner.hostname)||owner.port!=='55492'||
   !['127.0.0.1','localhost'].includes(app.hostname)||app.port!=='55492'){
  throw new Error('Stock QA launcher requires the dedicated loopback :55492 PostgreSQL only');
}
const database='ozzyl_billing_stock_agent_qa';
const client=new pg.Client({connectionString:config.ownerUrl});
await client.connect();
try{
  const result=await client.query('SELECT 1 FROM pg_database WHERE datname=$1',[database]);
  if(!result.rowCount)await client.query('CREATE DATABASE '+database);
}finally{await client.end();}
owner.pathname='/'+database;app.pathname='/'+database;
const env={...process.env,DATABASE_OWNER_URL:owner.toString(),DATABASE_URL:app.toString(),NODE_ENV:'test',
  OZZYL_RESTORE_SOURCE_DB:database,
  API_PORT:'35888',WEB_PORT:'35175',APP_ORIGIN:'http://127.0.0.1:35175'};
const run=(args)=>new Promise((resolve,reject)=>{
  const child=spawn('npm',['run',...args],{env,stdio:'inherit'});
  child.on('error',reject);
  child.on('exit',(code,signal)=>code===0?resolve():reject(new Error('npm '+args.join(' ')+' exited '+(signal||code))));
});
await run(['db:migrate']);
await run([process.argv[2]??'verify:release-local',...process.argv.slice(3)]);
