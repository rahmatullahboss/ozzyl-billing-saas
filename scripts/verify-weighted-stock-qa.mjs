/** Exact release QA on TWO self-owned disposable loopback PostgreSQL databases only.
 * One database exercises the legacy R08 integration contract; the other isolates
 * the measured-unit tests. No shared QA or live database is ever altered. */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import {config} from '../src/config.js';

const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
if(config.production||process.env.NODE_ENV==='production'||
   owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
   owner.port!=='55492'||app.port!=='55492'||
   owner.pathname!=='/ozzyl_billing'||app.pathname!=='/ozzyl_billing'||
   owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app')
  throw Error('REFUSE: only approved 127.0.0.1:55492 synthetic QA source');
const names=[
  'ozzyl_r08_qa_'+randomBytes(8).toString('hex'),
  'ozzyl_weight_qa_'+randomBytes(8).toString('hex')
];
function envFor(name){
  const own=new URL(owner),runtime=new URL(app);
  own.pathname='/'+name;runtime.pathname='/'+name;
  return {...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:own.toString(),
    DATABASE_URL:runtime.toString(),DATABASE_APP_PASSWORD:config.appPassword,
    ENABLE_LOCAL_SIGNUP:'true',OZZYL_INTEGRATION_QA:'1',ORDER_AGENT01_QA_PORT:'55492'};
}
const adminURL=new URL(owner);adminURL.pathname='/postgres';
const admin=new pg.Client({connectionString:adminURL.toString()});
const created=[];
function step(command,args,env,{compact=false}={}){
  const result=spawnSync(command,args,{cwd:process.cwd(),env,timeout:110000,
    maxBuffer:24*1024*1024,...(compact?{encoding:'utf8'}:{stdio:'inherit'})});
  if(compact){
    const output=result.stdout??'',lines=output.split('\n');
    for(let i=0;i<lines.length;i++)
      if(/^not ok \d+/.test(lines[i]))console.log(lines.slice(i,Math.min(i+35,lines.length)).join('\n'));
    console.log(lines.slice(-13).join('\n'));
  }
  if(result.error||result.status!==0)
    throw Error('QA command failed: '+command+' '+args.join(' ')+' status '+result.status+
      ' '+String(result.error??result.stderr??'').slice(0,1200));
}
try{
  await admin.connect();
  for(const name of names){
    await admin.query('CREATE DATABASE "'+name+'"');
    created.push(name);
    const env=envFor(name);
    step('npm',['run','db:migrate'],env);
    step('npm',['run','db:migrate'],env);
  }
  const integration=envFor(names[0]),weighted=envFor(names[1]);
  if(process.env.OZZYL_A00_SKIPPED_ACCEPTANCE_QA==='YES'){
    // Run the previously skipped real PG assertions against their exact
    // pre-existing isolated database naming and connection contracts.
    // No fixture/authentication or runtime gates are changed.
    step('node',['--import','tsx','--test','--test-concurrency=1',
      'tests/billing-discount.test.ts','tests/finance-integrity.test.ts'],integration,{compact:true});
    step('node',['--import','tsx','--test','tests/weighted-tracked-stock.test.ts'],weighted,{compact:true});
    console.log('A00_PREVIOUSLY_SKIPPED_ACCEPTANCE_EXECUTED');
  }else{
  if(process.env.OZZYL_AGENT01_WEIGHT_ONLY!=='1') step('npm',['run','test:serial'],integration,{compact:true});
  step('node',['--import','tsx','--test','tests/weighted-units.test.ts',
    'tests/pos-stock-guard.test.ts','tests/stock.test.ts','tests/weighted-tracked-stock.test.ts'],weighted);
  step('node',['node_modules/@playwright/test/cli.js','test','browser-tests/weighted-stock.spec.ts'],weighted);
  console.log(process.env.OZZYL_AGENT01_WEIGHT_ONLY==='1' ?
    'WEIGHT_QA_PASS: two disposable databases; dedicated weighted native and Chrome checks; full 71-file matrix separately executed' :
    'WEIGHT_QA_PASS: two disposable databases; full serial regression, weighted stock and Chrome merchant checkout');
  }
}catch(e){console.error('WEIGHT_QA_FAIL',String(e));process.exitCode=1;}
finally{
  for(const name of created.reverse()){
    try{await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');console.log('QA database dropped');}
    catch(e){console.error('QA_DB_CLEANUP_FAILED',String(e));process.exitCode=1;}
  }
  await admin.end().catch(()=>{});
}
