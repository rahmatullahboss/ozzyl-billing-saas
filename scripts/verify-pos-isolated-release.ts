/**
 * Isolated POS source-QA stages against disposable local PostgreSQL.
 * NOT a substitute for the complete production DB+media offsite backup/recovery gate.
 * Never changes the shared development database or any production environment.
 *
 * Examples:
 *  POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts
 *  npx tsx scripts/verify-retail-qa.ts   // separate complete backend suite
 *  POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=1 OZZYL_E2E_END_BATCH=1 npx tsx scripts/verify-pos-isolated-release.ts
 *  POS_RELEASE_STAGE=benchmark npx tsx scripts/verify-pos-isolated-release.ts
 */
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {Client} from 'pg';
import {config} from '../src/config.js';

const baseApp=new URL(config.databaseUrl),baseOwner=new URL(config.ownerUrl);
if(config.production||process.env.NODE_ENV==='production'
 ||baseApp.hostname!=='127.0.0.1'||baseOwner.hostname!=='127.0.0.1'
 ||baseApp.port!=='55492'||baseOwner.port!=='55492'
 ||baseApp.username!=='ozzyl_app'||baseOwner.username!=='ozzyl_owner'
 ||baseApp.pathname!=='/ozzyl_billing'||baseOwner.pathname!=='/ozzyl_billing')
  throw Error('REFUSE: this tool is for the dedicated 127.0.0.1:55492 local QA only');

const stage=process.env.POS_RELEASE_STAGE??'core';
if(!['core','browser','benchmark'].includes(stage))throw Error('POS_RELEASE_STAGE must be core, browser or benchmark');
if(stage==='browser'){
  const a=Number(process.env.OZZYL_E2E_START_BATCH),b=Number(process.env.OZZYL_E2E_END_BATCH);
  if(!Number.isInteger(a)||!Number.isInteger(b)||a<1||b<a||b>40||b-a>1)
    throw Error('Browser stage must specify one or two consecutive existing E2E batches');
}

// Reuse the established disposable-DB naming gate required by refund and tax tests.
const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const root=new URL(baseOwner);root.pathname='/postgres';
const app=new URL(baseApp);app.pathname='/'+name;
const owner=new URL(baseOwner);owner.pathname='/'+name;
const env={...process.env,NODE_ENV:'test',DATABASE_URL:app.toString(),DATABASE_OWNER_URL:owner.toString(),
  DATABASE_APP_PASSWORD:config.appPassword,
  ORDER_AGENT01_QA_PORT:'55492',OZZYL_REFUND_PG_TESTS:'1',
  OZZYL_INTEGRATION_QA:'1',OZZYL_R09_INTEGRATION:'1'};
const admin=new Client({connectionString:root.toString()});
await admin.connect();
let created=false;
try{
  await admin.query('CREATE DATABASE "'+name+'"');
  created=true;
  const commands:readonly string[][]=stage==='core'?
    // The integrated full backend suite is certified separately by verify-retail-qa.ts.
    // This stage isolates preflight + POS guards + operations + compile/build only.
    [['npm','run','qa:prepare'],['npm','run','typecheck'],
      ['node','--import','tsx','--test','tests/pos-stock-guard.test.ts'],
      ['npm','run','test:ops'],['npm','run','build']]:
    stage==='benchmark'?
    [['npm','run','qa:prepare'],['npx','tsx','scripts/bench-pos-catalog-search-local.ts']]:
    [['npm','run','qa:prepare'],['npm','run','test:e2e']];
  for(const args of commands){
    process.stdout.write('[POS isolated QA] '+args.join(' ')+'\n');
    const result=spawnSync(args[0],args.slice(1),{
      cwd:process.cwd(),env,encoding:'utf8',maxBuffer:32*1024*1024,timeout:110_000
    });
    const output=(result.stdout??'')+'\n'+(result.stderr??'');
    if(result.error||result.status!==0){
      const lines=output.split('\n');
      const focus=lines.flatMap((line,i)=>/not ok|error:|failed|FAIL|permission|timeout|exception/i.test(line)
        ? lines.slice(Math.max(0,i-2),Math.min(lines.length,i+10)):[]);
      process.stderr.write('[POS isolated QA failure evidence]\n'+
        (focus.length?focus.join('\n').slice(-14000):output.slice(-14000))+'\n');
      if(result.error)throw result.error;
      throw Error('Isolated release QA FAILED ('+result.status+'): '+args.join(' '));
    }
    const summary=output.split('\n').filter(line=>/^(# pass |# fail |# skipped |# tests |✓ built|LOCAL QA|MIGRATION_PASS|Completed \d+ browser|ISOLATED|LOCAL_SYNTHETIC_CATALOG_BENCHMARK)/.test(line));
    process.stdout.write(summary.slice(-16).join('\n')+'\n');
  }
  process.stdout.write('[POS isolated QA] PASS stage='+stage+'; temporary database='+name+'\n');
}finally{
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  await admin.end();
}
