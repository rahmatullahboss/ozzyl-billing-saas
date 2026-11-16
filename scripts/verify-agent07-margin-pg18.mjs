import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.js';

/**
 * Isolated Agent 07 PG18 integration runner. Refuses non-local/production DBs.
 * Uses the existing migration ledger unchanged; never touches a live shop.
 */
const owner=new URL(config.ownerUrl),runtime=new URL(config.databaseUrl);
if(config.production||process.env.NODE_ENV==='production'||
   owner.hostname!=='127.0.0.1'||runtime.hostname!=='127.0.0.1'||
   owner.port!=='55492'||runtime.port!=='55492'||
   owner.username!=='ozzyl_owner'||runtime.username!=='ozzyl_app'||
   owner.pathname!=='/ozzyl_billing'||runtime.pathname!=='/ozzyl_billing')
  throw Error('AGENT07_REFUSE_NON_DISPOSABLE_POSTGRES');

const name='ozzyl_agent07_margin_'+randomBytes(8).toString('hex');
const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
const qaOwner=new URL(owner),qaApp=new URL(runtime);
qaOwner.pathname=qaApp.pathname='/'+name;
const env={...process.env,NODE_ENV:'test',
  DATABASE_OWNER_URL:qaOwner.toString(),DATABASE_URL:qaApp.toString(),
  DATABASE_APP_PASSWORD:config.appPassword,AGENT07_G14_REAL_PG:'1'};
const admin=new pg.Client({connectionString:adminUrl.toString()});
let created=false;
function command(label,executable,args){
  const task=spawnSync(executable,args,{env,cwd:process.cwd(),timeout:90000,
    encoding:'utf8',maxBuffer:12*1024*1024});
  const output=(task.stdout??'')+'\n'+(task.stderr??'');
  console.log(JSON.stringify({label,exitCode:task.status,summary:output.split('\n')
    .filter(line=>/MIGRATION_PASS|# tests |# pass |# fail |# skipped |not ok |AGENT07_REAL_PG18_|RI06_DISPOSABLE_PG18_1200_PLUS_LIMIT/.test(line))
    .slice(-20),error:task.status!==0?output.slice(-2800):undefined}));
  if(task.error||task.status!==0)throw Error(label+'_FAILED');
  if(label==='REAL_PG18'&&(!/# pass 1\b/.test(output)||
     !/# skipped 0\b/.test(output)||
     !output.includes('AGENT07_REAL_PG18_OWNER_CASHIER_TWO_SHOP_COGS_MARGIN_PASS')))
    throw Error('AGENT07_REAL_PG18_EVIDENCE_MISSING');
}
try{
  await admin.connect();
  const version=await admin.query("SELECT current_setting('server_version_num')::int AS n");
  if(version.rows[0].n<180000||version.rows[0].n>=190000)
    throw Error('REQUIRE_POSTGRES_18');
  await admin.query('CREATE DATABASE "'+name+'"');
  created=true;
  command('FRESH_MIGRATION','npm',['run','db:migrate']);
  command('REPLAY_MIGRATION','npm',['run','db:migrate']);
  command('REAL_PG18','node',['--import','tsx','--test',
    'tests/agent07-verified-margin-pg.test.ts']);
  console.log('AGENT07_DISPOSABLE_PG18_ALL_PASS');
}catch(error){
  console.error('AGENT07_DISPOSABLE_PG18_FAIL',String(error));
  process.exitCode=1;
}finally{
  if(created)try{
    await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
    console.log('AGENT07_DISPOSABLE_PG18_DROPPED');
  }catch(error){
    console.error('AGENT07_DISPOSABLE_PG18_CLEANUP_FAIL',String(error));
    process.exitCode=1;
  }
  await admin.end().catch(()=>undefined);
}
