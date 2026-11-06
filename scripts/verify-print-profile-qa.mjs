/**
 * Creates and uses only a dedicated local synthetic PostgreSQL QA database.
 * Never runs against production or the shared ozzyl_billing database.
 */
import pg from 'pg';
import {spawnSync} from 'node:child_process';
const {config}=await import('../src/config.ts');
const databaseName='ozzyl_billing_print_qa_20261106';
const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
if(process.env.NODE_ENV==='production'||owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
  owner.port!=='55492'||app.port!=='55492'||owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app')
  throw Error('Only isolated localhost PostgreSQL QA on port 55492 is allowed');
const db=new pg.Client({connectionString:config.ownerUrl});
await db.connect();
try{
 const exists=await db.query('SELECT 1 FROM pg_database WHERE datname=$1',[databaseName]);
 if(!exists.rowCount){
   await db.query('CREATE DATABASE '+databaseName);
   console.log('Created isolated QA database',databaseName);
 }else console.log('Reusing isolated QA database',databaseName);
}finally{await db.end();}
owner.pathname='/'+databaseName;
app.pathname='/'+databaseName;
const env={...process.env,DATABASE_URL:app.toString(),DATABASE_OWNER_URL:owner.toString(),
  ENABLE_LOCAL_SIGNUP:'true',NODE_ENV:'test'};
for(const args of [['run','qa:prepare'],['test']]){
 const result=spawnSync('npm',args,{cwd:process.cwd(),stdio:'inherit',env});
 if(result.status!==0)process.exit(result.status??1);
}
console.log('ISOLATED PRINT PROFILE QA PASSED',databaseName);
