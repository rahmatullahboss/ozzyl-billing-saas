/** G13 original authenticated Fastify API acceptance on full numbered V1-230 schema.
 * Runs existing test unchanged in meaning, only substitutes its legacy fixed localhost
 * QA port assertion in a temporary copy; never mutates the original test.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,copyFileSync,symlinkSync,realpathSync,rmSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:net';
import pg from 'pg';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.AGENT6_V1_G13_AUTH_230_QA,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL']){
 assert.ok(!process.env[k],'Refuse existing DB target '+k);
}
const tag=randomBytes(8).toString('hex');
const database='ozzyl_r08_qa_'+tag,container='agent6-v1-g13-'+tag.slice(0,10);
const work=mkdtempSync(join(tmpdir(),'ozzyl-agent6-v1-g13-'));
const stage=join(work,'stage'),runtime=join(work,'runtime');
let started=false,tmpTest,port,output='';
const invoke=(command,args,opts={})=>spawnSync(command,args,
 {encoding:'utf8',timeout:110000,maxBuffer:18*1024*1024,...opts});
const run=(command,args,opts={})=>{
 const r=invoke(command,args,opts);
 if(r.status!==0||r.error)throw Error(command+' FAILED: '+(r.stderr||r.stdout||r.error).slice(-12000));
 return r.stdout.trim();
};
async function localPort(){
 const s=createServer();await new Promise((ok,bad)=>{s.once('error',bad);s.listen(0,'127.0.0.1',ok)});
 const p=s.address().port;await new Promise(ok=>s.close(ok));return p;
}
try{
 mkdirSync(stage);
 run(process.execPath,['scripts/agent6-entire-v1-migration-package.mjs','--stage='+stage],{cwd:root});
 const m=JSON.parse(readFileSync(join(stage,'ordered-manifest.json')));
 assert.equal(m.registered.length+m.forward.length,230);
 mkdirSync(join(runtime,'src'),{recursive:true});
 mkdirSync(join(runtime,'sql'),{recursive:true});
 writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
 symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
 for(const f of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',f),join(runtime,'src',f));
 const names=[...m.registered.map(x=>x.filename),...m.forward.map(x=>x.proposedFilename)];
 for(const f of names)copyFileSync(join(stage,'sql',f),join(runtime,'sql',f));
 const baseline=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
 const ptn=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
 assert.equal((baseline.match(ptn)||[]).length,1);
 writeFileSync(join(runtime,'src/migration-manifest.ts'),
  baseline.replace(ptn,'export const MIGRATION_FILES='+JSON.stringify(names,null,1)+' as const;'));
 port=await localPort();
 run('docker',['run','--rm','-d','--pull=never','--name',container,
  '--label','ozzyl.qa=agent6-v1-230-g13',
  '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_HOST_AUTH_METHOD=trust',
  '-e','POSTGRES_DB='+database,'-p','127.0.0.1:'+port+':5432','postgres:18-alpine']);
 started=true;
 const owner='postgresql://ozzyl_owner@127.0.0.1:'+port+'/'+database;
 let ready=false;
 for(let i=0;i<90;i++){
  const c=new pg.Client({connectionString:owner,connectionTimeoutMillis:800});
  try{await c.connect();await c.end();ready=true;break}
  catch{await c.end().catch(()=>{});await new Promise(ok=>setTimeout(ok,150))}
 }
 assert.ok(ready);
 const applied=run(process.execPath,['--import','tsx','src/migrate.ts'],
  {cwd:runtime,env:{...process.env,NODE_ENV:'test',DATABASE_URL:owner,DATABASE_OWNER_URL:owner}});
 assert.match(applied,/"ledgerEntries":230/);
 const app='postgresql://ozzyl_app@127.0.0.1:'+port+'/'+database;
 const full=readFileSync(join(root,'tests/g13-reconciliation-api.test.ts'),'utf8');
 assert.equal(full.split("assert.equal(url.port,'55492');").length,2);
 const changed=full.replace("assert.equal(url.port,'55492');","assert.equal(url.port,'"+port+"');");
 tmpTest=join(root,'tests','.agent6-v1-g13-'+tag+'.test.ts');
 writeFileSync(tmpTest,changed);
 const env={...process.env,NODE_ENV:'test',DATABASE_URL:app,DATABASE_OWNER_URL:owner,
  OZZYL_INTEGRATION_QA:'1',OZZYL_G13_EVIDENCE_ENABLED:'1',
  VITE_G13_RECONCILIATION_ENABLED:'1',OZZYL_REFUND_PG_TESTS:'1',
  APP_ORIGIN:'http://127.0.0.1:59941',DATABASE_APP_PASSWORD:'test-only',
  CASH_REFUND_DATABASE_URL:'',AUTH_SESSION_DATABASE_URL:'',AUTH_CONTROL_DATABASE_URL:''};
 const test=invoke(process.execPath,['--import','tsx','--test',tmpTest],
  {cwd:root,env,timeout:110000});
 output=(test.stdout||'')+'\n'+(test.stderr||'');
 assert.equal(test.status,0,'G13 authenticated API test: '+output.slice(-10000));
 assert.match(output,/# pass 1/);
 const c=new pg.Client({connectionString:owner});
 await c.connect();
 try{
  assert.equal((await c.query('SELECT COUNT(*)::int n FROM schema_migrations')).rows[0].n,230);
 }finally{await c.end()}
 console.log('AGENT6_V1_230_AUTHENTICATED_G13_PASS '+JSON.stringify({
  databaseLedger:230,ownerCrossShopRoleAndReconciliation:true,
  sourcePaymentsRefundsUnchanged:true,statementProviderVerified:false,
  providersCalled:false,productionDatabaseMutated:false}));
}catch(e){console.error('AGENT6_V1_G13_AUTH_FAIL '+String(e).slice(0,13500));
 process.exitCode=1;
}finally{
 if(tmpTest)try{unlinkSync(tmpTest)}catch{}
 if(started){
  const x=invoke('docker',['rm','-f',container],{timeout:30000});
  console.log('AGENT6_V1_G13_DOCKER_CLEANUP '+(x.status===0?'PASS':'FAILED'));
  if(x.status!==0)process.exitCode=1;
 }
 rmSync(work,{recursive:true,force:true});
}
