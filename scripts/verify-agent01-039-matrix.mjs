/** Agent01 QA: dynamic PostgreSQL 18 full matrix; task-owned disposable resources only.
 * OZZYL_A01_KIND=native|browser|core OZZYL_A01_START=N OZZYL_A01_END=N
 * node --import tsx scripts/verify-agent01-039-matrix.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readdirSync,mkdirSync,writeFileSync,existsSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import pg from 'pg';
import {config} from '../src/config.js';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const kind=process.env.OZZYL_A01_KIND||'native';
assert.ok(['native','browser','core'].includes(kind));
assert.equal(config.production,false);
assert.notEqual(process.env.NODE_ENV,'production');
const sourceOwner=new URL(config.ownerUrl),sourceApp=new URL(config.databaseUrl);
for(const u of [sourceOwner,sourceApp]){
  assert.equal(u.hostname,'127.0.0.1');
  assert.equal(u.port,'55492');
  assert.equal(u.pathname,'/ozzyl_billing');
}
assert.equal(sourceOwner.username,'ozzyl_owner');
assert.equal(sourceApp.username,'ozzyl_app');
const natives=readdirSync('tests').filter(x=>x.endsWith('.test.ts')).sort().map(x=>'tests/'+x);
const browsers=readdirSync('browser-tests').filter(x=>x.endsWith('.spec.ts')).sort().map(x=>'browser-tests/'+x);
assert.ok(natives.length>0&&browsers.length>0);
const files=kind==='browser'?browsers:natives,groups=[];
for(let i=0;i<files.length;i+=2)groups.push(files.slice(i,i+2));
const first=kind==='core'?1:Number(process.env.OZZYL_A01_START??1);
const last=kind==='core'?1:Number(process.env.OZZYL_A01_END??first);
assert.ok(Number.isInteger(first)&&Number.isInteger(last)&&first>=1&&last>=first&&last<=groups.length&&last-first<=1);
console.log(JSON.stringify({gate:'DISCOVERY',kind,nativeFiles:natives.length,browserFiles:browsers.length,
  nativeBatches:Math.ceil(natives.length/2),browserBatches:Math.ceil(browsers.length/2),
  selected:kind==='core'?[]:groups.slice(first-1,last)}));

const tag=randomBytes(8).toString('hex'),db='ozzyl_r08_qa_'+tag;
const login='ozzyl_agent01_039_'+tag,pw=randomBytes(32).toString('hex');
const maintenance=new URL(sourceOwner);maintenance.pathname='/postgres';
const owner=new URL(sourceOwner);owner.pathname='/'+db;
const app=new URL(sourceApp);app.pathname='/'+db;
const payout=new URL(app);payout.username=login;payout.password=pw;
const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:owner.toString(),
 DATABASE_URL:app.toString(),CASH_REFUND_DATABASE_URL:payout.toString(),
 DATABASE_APP_PASSWORD:config.appPassword,ENABLE_LOCAL_SIGNUP:'true',
 OZZYL_INTEGRATION_QA:'1',OZZYL_REFUND_PG_TESTS:'1',OZZYL_R09_INTEGRATION:'1',
 ORDER_AGENT01_QA_PORT:'55492'};
// Coordinator reruns may specify their own folder; never overwrite Agent01 evidence.
const evidence=process.env.OZZYL_QA_EVIDENCE_DIR??'/data/pos/agent01-039-qa-evidence';
mkdirSync(evidence,{recursive:true});
const admin=new pg.Client({connectionString:maintenance.toString()});
let created=false,role=false;
function redact(value){
  return String(value).replace(/postgres(?:ql)?:\/\/[^\s"']+/ig,'[REDACTED_DB_URL]').replaceAll(pw,'[REDACTED]');
}
function execute(label,program,args,overrides={}){
 const result=spawnSync(program,args,{cwd:process.cwd(),encoding:'utf8',
  env:{...env,...overrides},timeout:115000,maxBuffer:32*1024*1024});
 const output=redact((result.stdout||'')+'\n'+(result.stderr||''));
 const log=join(evidence,'039-'+kind+'-'+first+'-'+last+'-'+label+'.log');
 writeFileSync(log,output);
 if(result.error||result.status!==0){
   if(kind==='browser'&&existsSync('test-results')){
     const dest=join(evidence,'failed-browser-'+tag);
     cpSync('test-results',dest,{recursive:true,force:true});
     console.error('FAILURE_ARTIFACTS='+dest);
   }
   console.error('FAILED '+label+' status='+result.status+' LOG='+log+'\n'+output.slice(-18000));
   throw Error('QA command failed: '+label+' '+String(result.error||result.status));
 }
 return {output,log};
}
function tap(s){
 const n=k=>Number((s.match(new RegExp('^# '+k+' (\\d+)\\s*$','m'))||[])[1]??NaN);
 const v={tests:n('tests'),pass:n('pass'),fail:n('fail'),skipped:n('skipped'),todo:n('todo')};
 if(Object.values(v).some(x=>!Number.isInteger(x))||v.pass+v.fail+v.skipped+v.todo!==v.tests||v.fail)
   throw Error('Invalid TAP summary '+JSON.stringify(v));
 return v;
}
async function port(){
 return await new Promise((ok,no)=>{
   const s=createServer();s.once('error',no);
   s.listen(0,'127.0.0.1',()=>{
     const addr=s.address();s.close(err=>err?no(err):ok(addr.port));
   });
 });
}
try{
 await admin.connect();
 const version=await admin.query("SELECT current_setting('server_version_num')::int version,current_database() name,current_user actor");
 assert.ok(version.rows[0].version>=180000&&version.rows[0].version<190000);
 assert.equal(version.rows[0].name,'postgres');
 assert.equal(version.rows[0].actor,'ozzyl_owner');
 await admin.query('CREATE DATABASE "'+db+'"');created=true;
 const firstMigration=execute('migrate-apply','npm',['run','db:migrate']).output;
  const migrationCount=MIGRATION_FILES.length;
  assert.match(firstMigration,new RegExp('"applied":'+migrationCount+',"skipped":0,"ledgerEntries":'+migrationCount));
 await admin.query('CREATE ROLE "'+login+'" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD '+"'"+pw+"'");
 role=true;
 await admin.query('GRANT ozzyl_cash_refund_executor TO "'+login+'"');
 const replay=execute('migrate-replay','npm',['run','db:migrate']).output;
  assert.match(replay,new RegExp('"applied":0,"skipped":'+migrationCount+',"ledgerEntries":'+migrationCount));
 console.log(JSON.stringify({gate:'PG18_MIGRATE_MANIFEST',applied:MIGRATION_FILES.length,replayedNoop:MIGRATION_FILES.length,status:'PASS'}));
 if(kind==='core'){
   for(const [label,exe,args] of [
     ['typecheck','npm',['run','typecheck']],['build','npm',['run','build']],
     ['ops','npm',['run','test:ops']],
     ['stock','node',['--import','tsx','--test','tests/pos-stock-guard.test.ts']]
   ]){
     const o=execute(label,exe,args).output;
     console.log(JSON.stringify({gate:label,status:'PASS',...(['ops','stock'].includes(label)?tap(o):{})}));
   }
 }else{
   for(let i=first;i<=last;i++){
     const selected=groups[i-1];let result;
     if(kind==='native'){
       result=execute('batch-'+i,'node',['--import','tsx','--test','--test-concurrency=1',...selected]);
       console.log(JSON.stringify({gate:'NATIVE',batch:i,files:selected,...tap(result.output),status:'PASS',log:result.log}));
     }else{
       const apiPort=await port(),webPort=await port();
       assert.notEqual(apiPort,webPort);
       const overrides={API_PORT:String(apiPort),WEB_PORT:String(webPort),
         APP_ORIGIN:'http://127.0.0.1:'+webPort,OZZYL_QA_API_PORT:String(apiPort),
         OZZYL_QA_WEB_PORT:String(webPort),OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort};
       const outputDir=join('test-results','agent01-039-'+tag+'-'+i);
       result=execute('batch-'+i,'node',['node_modules/@playwright/test/cli.js',
         'test',...selected,'--output',outputDir],overrides);
       const pass=Number((result.output.match(/^\s*(\d+) passed(?:\s|$)/m)||[])[1]??NaN);
       const skipped=Number((result.output.match(/^\s*(\d+) skipped(?:\s|$)/m)||[])[1]??0);
       if(!Number.isInteger(pass))throw Error('Playwright summary missing');
       console.log(JSON.stringify({gate:'BROWSER',batch:i,files:selected,
         casesPassed:pass,casesSkipped:skipped,status:'PASS',log:result.log}));
     }
   }
 }
}finally{
 if(created){
  try{await admin.query('DROP DATABASE "'+db+'" WITH (FORCE)');
    console.log(JSON.stringify({gate:'DROP_QA_DB',status:'PASS'}));}
  catch(e){console.error('DROP_QA_DB_FAIL '+String(e));process.exitCode=1;}
 }
 if(role){
  try{await admin.query('REVOKE ozzyl_cash_refund_executor FROM "'+login+'"');
    await admin.query('DROP ROLE "'+login+'"');
    console.log(JSON.stringify({gate:'DROP_QA_EXECUTOR',status:'PASS'}));}
  catch(e){console.error('DROP_QA_ROLE_FAIL '+String(e));process.exitCode=1;}
 }
 await admin.end().catch(()=>{});
}
