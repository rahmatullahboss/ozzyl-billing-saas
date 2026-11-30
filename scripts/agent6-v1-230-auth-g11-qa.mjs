/** Actual authenticated G11 Fastify tests against COMPLETE numbered 230 schema.
 * Own random localhost PostgreSQL18 + Mailpit. No provider delivery or live DB.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,copyFileSync,symlinkSync,realpathSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:net';
import pg from 'pg';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.AGENT6_V1_AUTH_230_QA,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[k],'Existing DB target refused: '+k);
const tag=randomBytes(5).toString('hex');
const postgresName='agent6-v1-auth-pg-'+tag,mailName='agent6-v1-auth-mail-'+tag;
const work=mkdtempSync(join(tmpdir(),'ozzyl-agent6-v1-auth-'));
const stage=join(work,'stage'),runtime=join(work,'runtime');
const started=[];
let dbPort,mailHttp,mailSmtp,apiPort;
const run=(bin,args,opts={})=>{
 const x=spawnSync(bin,args,{encoding:'utf8',timeout:110000,maxBuffer:24*1024*1024,...opts});
 if(x.status!==0||x.error)throw Error('RUN_FAILED '+bin+': '+(x.stderr||x.stdout||x.error).slice(-14000));
 return x.stdout.trim();
};
const once=(bin,args,opts={})=>spawnSync(bin,args,{encoding:'utf8',timeout:45000,...opts});
async function freePort(){
 const s=createServer();
 await new Promise((ok,bad)=>{s.once('error',bad);s.listen(0,'127.0.0.1',ok)});
 const p=s.address().port;await new Promise(ok=>s.close(ok));return p;
}
async function connect(url){
 for(let i=0;i<90;i++){
  const c=new pg.Client({connectionString:url,connectionTimeoutMillis:1000});
  try{await c.connect();return c}
  catch(e){await c.end().catch(()=>{});if(i===89)throw e;await new Promise(r=>setTimeout(r,150))}
 }
 throw Error('No PG18 connection');
}
try{
 mkdirSync(stage);
 run(process.execPath,['scripts/agent6-entire-v1-migration-package.mjs','--stage='+stage],{cwd:root});
 const manifest=JSON.parse(readFileSync(join(stage,'ordered-manifest.json')));
 assert.equal(manifest.registered.length+manifest.forward.length,230);
 const names=[...manifest.registered.map(x=>x.filename),...manifest.forward.map(x=>x.proposedFilename)];
 mkdirSync(join(runtime,'src'),{recursive:true});
 mkdirSync(join(runtime,'sql'),{recursive:true});
 writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
 symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
 for(const n of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',n),join(runtime,'src',n));
 for(const n of names)copyFileSync(join(stage,'sql',n),join(runtime,'sql',n));
 const source=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
 const pattern=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
 assert.equal((source.match(pattern)||[]).length,1);
 writeFileSync(join(runtime,'src/migration-manifest.ts'),source.replace(pattern,
  'export const MIGRATION_FILES='+JSON.stringify(names,null,1)+' as const;'));
 dbPort=await freePort();mailHttp=await freePort();mailSmtp=await freePort();apiPort=await freePort();
 assert.equal(new Set([dbPort,mailHttp,mailSmtp,apiPort]).size,4);
 run('docker',['run','-d','--rm','--pull=never','--name',postgresName,
  '--label','ozzyl.qa=agent6-v1-230-auth','-e','POSTGRES_USER=ozzyl_owner',
  '-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_DB=ozzyl_09l_realhttp_qa',
  '-p','127.0.0.1:'+dbPort+':5432','postgres:18-alpine']);
 started.push(postgresName);
 run('docker',['run','-d','--rm','--pull=never','--name',mailName,
  '--label','ozzyl.qa=agent6-v1-230-auth',
  '-p','127.0.0.1:'+mailHttp+':8025','-p','127.0.0.1:'+mailSmtp+':1025',
  '-e','MP_MAX_MESSAGES=500','axllent/mailpit:v1.30.4']);
 started.push(mailName);
 const owner='postgresql://ozzyl_owner@127.0.0.1:'+dbPort+'/ozzyl_09l_realhttp_qa';
 const c=await connect(owner);
 try{
  const version=Number((await c.query('SHOW server_version_num')).rows[0].server_version_num);
  assert.ok(version>=180000&&version<190000);
 }finally{await c.end()}
 const env={...process.env,NODE_ENV:'test',DATABASE_URL:owner,DATABASE_OWNER_URL:owner};
 const applied=run(process.execPath,['--import','tsx','src/migrate.ts'],{cwd:runtime,env});
 assert.match(applied,/"ledgerEntries":230/);
 const admin=await connect(owner);
 try{
  assert.equal((await admin.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,230);
  for(const [login,group] of [
    ['ozzyl_09l_control','ozzyl_auth_control_writer'],
    ['ozzyl_09l_session','ozzyl_auth_session_writer']
  ]){
    await admin.query('CREATE ROLE '+login+' LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION');
    await admin.query('GRANT '+group+' TO '+login+' WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  }
  await admin.query('CREATE ROLE ozzyl_coupon_09l_qa LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION');
  await admin.query('GRANT ozzyl_app TO ozzyl_coupon_09l_qa WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  await admin.query('GRANT ozzyl_coupon_writer TO ozzyl_coupon_09l_qa WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  const r=(await admin.query("SELECT has_table_privilege('ozzyl_app','sessions','INSERT') app_insert,"+
   "has_table_privilege('ozzyl_app','sessions','DELETE') app_delete,"+
   "has_table_privilege('ozzyl_app','g11_coupon_offer_scopes','SELECT') generic_scope")).rows[0];
  assert.equal(r.app_insert,false);
  assert.equal(r.app_delete,false);
  assert.equal(r.generic_scope,false);
   if(process.env.AGENT6_G11_G16_RESTRICTED_FIX_QA==='YES'){
    const sql=readFileSync(join(root,'docs/coordination/tasks/AGENT6-G11-CLOSED-INVOICE-LEAST-PRIVILEGE-REVIEW-20261127.sql'),'utf8');
    await admin.query('BEGIN');
    try{await admin.query(sql);await admin.query('COMMIT')}
    catch(e){await admin.query('ROLLBACK').catch(()=>{});throw e}
    const contract=(await admin.query("SELECT prosecdef,proowner::regrole::text AS role FROM pg_proc WHERE oid='public.g11_loyalty_closed_invoice_guard()'::regprocedure")).rows[0];
    assert.deepEqual(contract,{prosecdef:true,role:'ozzyl_g11_invoice_close_guard'});
    console.log('AGENT6_G11_230_RESTRICTED_GUARD_QA_SIDECAR_APPLIED');
   }
 }finally{await admin.end()}
 const harnessEnv={...process.env,NODE_ENV:'test',
  G11_AGENT09L_REAL_HTTP_QA:'YES',
  AGENT5_G11_QA_PG_PORT:String(dbPort),
  AGENT5_G11_QA_HTTP_PORT:String(apiPort),
  AGENT5_G11_QA_SMTP_PORT:String(mailSmtp),
  OZZYL_QA_MAILPIT_HTTP_PORT:String(mailHttp)};
 const output=run(process.execPath,['--import','tsx','scripts/qa-agent09l-real-http-pg18.ts'],{cwd:root,env:harnessEnv});
 const passes=output.split(/\r?\n/).filter(x=>/"status":"PASS"/.test(x));
 assert.equal(passes.length,27,'Actual authenticated G11 case count');
 assert.match(output,/AGENT09L_REAL_HTTP_PG18_FULL_PASS/);
 assert.match(output,/"tests":27/);
 console.log('AGENT6_V1_230_AUTHENTICATED_FASTIFY_G11_PASS '+JSON.stringify({
  sqlLedger:230,actualAuthenticatedCases:passes.length,
  canonicalInvoicesPaymentsStock:true,forcedRlsAndCouponRole:true,
  externalSmsProvidersUsed:false,productionTouched:false}));
}catch(e){
 console.error('AGENT6_V1_230_AUTH_FAIL '+String(e).slice(0,15000));
 process.exitCode=1;
}finally{
 for(const name of started.reverse()){
  const x=once('docker',['rm','-f',name]);
  console.log('AGENT6_V1_AUTH_CLEANUP '+name+' '+(x.status===0?'PASS':'FAILED'));
 }
 rmSync(work,{recursive:true,force:true});
}
