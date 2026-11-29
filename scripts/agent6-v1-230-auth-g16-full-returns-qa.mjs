/** Real authenticated G16 sealed+loose full returns on full provisional V1-230. Disposable PG18 only. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,copyFileSync,symlinkSync,realpathSync,rmSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import pg from 'pg';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.AGENT6_G16_230_FULL_RETURN_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[k],'External target denied '+k);
const work=mkdtempSync(join(tmpdir(),'ozzyl-agent6-v1-g16-'));
const stage=join(work,'stage'),runtime=join(work,'runtime');
const token=randomBytes(5).toString('hex'),container='agent6-230-g16-'+token;
let started=false,fixtureName='';
const run=(bin,args,opts={})=>{
 const r=spawnSync(bin,args,{cwd:root,encoding:'utf8',timeout:110000,maxBuffer:16*1024*1024,...opts});
 if(r.error||r.status!==0)throw Error('LOCAL_QA_ERROR '+bin+' '+(r.stderr||r.stdout||r.error).slice(-12000));
 return r.stdout.trim();
};
const inspect=(bin,args,opts={})=>spawnSync(bin,args,{cwd:root,encoding:'utf8',
 timeout:8000,maxBuffer:5*1024*1024,...opts});
async function local55Port(){
 for(let i=0;i<100;i++){
  const server=createServer(),port=55000+Math.floor(Math.random()*1000);
  try{
   await new Promise((ok,bad)=>{server.once('error',bad);server.listen(port,'127.0.0.1',ok)});
   await new Promise(ok=>server.close(ok));return port;
  }catch{try{server.close()}catch{}}
 }
 throw Error('No free local 55xxx QA port');
}
const selected=[
 'new group metadata FORCE RLS, app no DML, definer restricted',
 'authentic sealed carton, four boxes, and loose GRN',
 'location selling-unit picker and exact UUID scan',
 'wrong factor, nested box, duplicate selection, direct serial and rollback',
 'mixed Carton + Box + loose checkout and same-key replay',
 'two simultaneous bills selecting same exact remaining Box commit only once',
 'whole pack reservation, idempotent replay and unpaid cancellation restore exact packs',
 'paid undelivered order cancellation releases complete original packs without restocking',
 'inspected intact paid full return after partial physical delivery releases remaining pack',
 'partial handover by whole historical Box, mixed-member attack rolls back, replay, then full',
 'mixed whole Box and loose serial full return is atomic with original return-linked serial events'
];
try{
 mkdirSync(stage);
 run(process.execPath,['scripts/agent6-entire-v1-migration-package.mjs','--stage='+stage]);
 const manifest=JSON.parse(readFileSync(join(stage,'ordered-manifest.json')));
 assert.equal(manifest.decision,'ADMISSION_HOLD');
 assert.equal(manifest.productionSqlAuthorized,false);
 assert.equal(manifest.registered.length,87);
 assert.equal(manifest.forward.length,143);
 const names=[...manifest.registered.map(x=>x.filename),...manifest.forward.map(x=>x.proposedFilename)];
 assert.equal(names.length,230);
 mkdirSync(join(runtime,'src'),{recursive:true});
 mkdirSync(join(runtime,'sql'),{recursive:true});
 writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
 symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
 for(const file of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',file),join(runtime,'src',file));
 for(const name of names)copyFileSync(join(stage,'sql',name),join(runtime,'sql',name));
 const sourceManifest=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
 const pattern=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
 assert.equal((sourceManifest.match(pattern)||[]).length,1);
 writeFileSync(join(runtime,'src/migration-manifest.ts'),
  sourceManifest.replace(pattern,'export const MIGRATION_FILES='+JSON.stringify(names,null,1)+' as const;'));
 const dbPort=await local55Port();
 run('docker',['run','--rm','-d','--pull=never','--name',container,
  '--label','ozzyl.qa=agent6-g16-230','-e','POSTGRES_HOST_AUTH_METHOD=trust',
  '-e','POSTGRES_DB=g16qa','-p','127.0.0.1:'+dbPort+':5432','postgres:18-alpine']);
 started=true;
 let ready=false;
 for(let i=0;i<120;i++){
  const r=inspect('docker',['logs','--tail','120',container]);
  const log=String(r.stdout??'')+'\n'+String(r.stderr??'');
  if(r.status===0&&log.includes('PostgreSQL init process complete; ready for start up.')&&
   log.split('database system is ready to accept connections').length>=3){ready=true;break}
  await new Promise(ok=>setTimeout(ok,150));
 }
 assert.ok(ready,'Final PostgreSQL18 post-init server not ready');
 const ownerUrl='postgresql://postgres@127.0.0.1:'+dbPort+'/g16qa';
 const pre=new pg.Client({connectionString:ownerUrl});
 await pre.connect();
 try{await pre.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS')}
 finally{await pre.end()}
 const env={...process.env,NODE_ENV:'test',DATABASE_URL:ownerUrl,DATABASE_OWNER_URL:ownerUrl};
 const out=run(process.execPath,['--import','tsx','src/migrate.ts'],{cwd:runtime,env});
 assert.match(out,/"ledgerEntries":230/);
 const c=new pg.Client({connectionString:ownerUrl});
 await c.connect();
 try{
  assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,230);
  for(const sql of [
   'CREATE ROLE g16_writer LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE',
   'GRANT ozzyl_g16_executor TO g16_writer WITH INHERIT TRUE',
   'GRANT USAGE ON SCHEMA public TO g16_writer',
   'CREATE ROLE g16_fin_refund_qa LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE',
   'GRANT ozzyl_cash_refund_executor TO g16_fin_refund_qa WITH INHERIT TRUE',
   'GRANT USAGE ON SCHEMA public TO g16_fin_refund_qa'
  ])await c.query(sql);
  if(process.env.AGENT6_G11_G16_RESTRICTED_FIX_QA==='YES'){
   const sql=readFileSync(join(root,'docs/coordination/tasks/AGENT6-G11-CLOSED-INVOICE-LEAST-PRIVILEGE-REVIEW-20261127.sql'),'utf8');
   await c.query('BEGIN');
   try{await c.query(sql);await c.query('COMMIT')}
   catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}
   const result=(await c.query("SELECT p.prosecdef AS definer,r.rolcanlogin AS login,r.rolbypassrls AS bypass FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid='public.g11_loyalty_closed_invoice_guard()'::regprocedure")).rows[0];
   assert.deepEqual(result,{definer:true,login:false,bypass:false});
   console.log('AGENT6_G11_G16_GUARD_LEAST_PRIVILEGE_QA_SIDECAR_APPLIED');
  }
   if(process.env.A00_PG247_SERIAL_COMPAT_QA==='YES'){
    assert.equal(process.env.A00_COMBINED_DISPOSABLE_QA,'YES');
    assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,232,
      'Post-236 Pharmacy compatibility QA only after exact proposed 232 SQL');
    const proposal=readFileSync(join(root,'sql/review/a00_pg247_pharmacy_original_return_after_refund_236_UNNUMBERED.sql'),'utf8');
    await c.query('BEGIN');
    try{await c.query(proposal);await c.query('COMMIT');}
    catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e;}
    console.log('A00_PG247_SERIAL_COMPAT_QA_PATCH_APPLIED_PASS');
     if(process.env.A00_PG248_SERIAL_TRUSTED_WRITER_QA==='YES'){
      assert.equal(process.env.A00_COMBINED_DISPOSABLE_QA,'YES');
      assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,232,
        'PG248 review-only correction must stage after exact proposed 232 SQL');
      var guardIdentitySql="SELECT p.proowner::regrole::text AS owner,p.proacl::text AS acl,p.proconfig::text AS config,p.prosecdef AS definer,(SELECT string_agg(t.tgname||':'||t.tgrelid::regclass::text||':'||t.tgenabled::text,',' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgfoid=p.oid AND NOT t.tgisinternal) AS triggers FROM pg_proc p WHERE p.oid='public.g16_serial_unit_custody_guard()'::regprocedure";
       const writerIdentitySql="SELECT p.proname,p.proowner::regrole::text AS owner,p.proacl::text AS acl,p.proconfig::text AS config,p.prosecdef AS definer,has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_execute FROM pg_proc p WHERE p.oid IN ('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure,'public.g16_apply_approved_warranty_nonstock_return(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,bigint,text)'::regprocedure) ORDER BY p.proname";
       const writersBefore=(await c.query(writerIdentitySql)).rows;
       assert.equal(writersBefore.length,2,'Both original approved writer functions must exist');
       for(const writer of writersBefore){
        assert.equal(writer.owner,'ozzyl_g16_bill_poster');
        assert.equal(writer.definer,true);
        assert.equal(writer.app_execute,true);
        assert.match(writer.config,/search_path=pg_catalog,\s*public/);
       }
       const appCanAssume=(await c.query("SELECT pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','MEMBER') AS member")).rows[0].member;
       assert.equal(appCanAssume,false,'The app login must not inherit the approved writer role');
       console.log('A00_PG248_APPROVED_WRITER_ROLE_ACL_PASS',JSON.stringify(writersBefore));
       const guardBeforeOriginal=(await c.query(guardIdentitySql)).rows[0];
       const pg248=readFileSync(join(root,'sql/review/a00_pg248_serial_partial_return_trusted_writer_UNNUMBERED.sql'),'utf8');
      await c.query('BEGIN');
      try{await c.query(pg248);await c.query('COMMIT');}
      catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e;}
      var guardIdentitySql="SELECT p.proowner::regrole::text AS owner,p.proacl::text AS acl,p.proconfig::text AS config,p.prosecdef AS definer,(SELECT string_agg(t.tgname||':'||t.tgrelid::regclass::text||':'||t.tgenabled::text,',' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgfoid=p.oid AND NOT t.tgisinternal) AS triggers FROM pg_proc p WHERE p.oid='public.g16_serial_unit_custody_guard()'::regprocedure";
       const guardBefore=(await c.query(guardIdentitySql)).rows[0];
       const guard=(await c.query("SELECT p.prosecdef AS definer,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid='public.g16_serial_unit_custody_guard()'::regprocedure")).rows[0];
       const guardAfter=(await c.query(guardIdentitySql)).rows[0];
       const writersAfter=(await c.query(writerIdentitySql)).rows;
      assert.deepEqual(guardBefore,guardBeforeOriginal,'PG248 staging must use the exact original trigger metadata');
       assert.deepEqual(guardAfter,guardBeforeOriginal,'PG248 must preserve exact trigger-function owner, ACL, search_path, SECURITY INVOKER and trigger bindings');
       assert.deepEqual(writersAfter,writersBefore,'PG248 must not change either approved application writer function');
       assert.equal(guardAfter.definer,false);
      assert.equal(guard.definer,false);
       assert.match(guardAfter.triggers,/g16_serial_unit_custody_guard:.*electronics_serial_units:/);
       assert.match(guard.definition,/A00_PG248_TRUSTED_PARTIAL_RETURN_CALL_REQUIRED/);
      assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,232);
      console.log('A00_PG248_SERIAL_TRUSTED_WRITER_QA_PATCH_APPLIED_PASS',JSON.stringify(guardAfter));
     }
   }
  }finally{await c.end()}
 const original=readFileSync(join(root,'scripts/agent-a-sealed-sales-pg18-qa.ts'),'utf8');
 const anchor="const pass=async(label:string,fn:()=>Promise<void>)=>{await fn();console.log('AGENT_A_SEALED_PASS',++passed,label);};";
 assert.equal(original.split(anchor).length,2,'Original authenticated fixture changed');
 const ledger="assert.equal(proof.rows[0].ledger,87);";
 assert.equal(original.split(ledger).length,2);
 const replacement=[
  'const selected=new Set('+JSON.stringify(selected)+');',
  'const pass=async(label:string,fn:()=>Promise<void>)=>{',
  ' if(!selected.has(label))return;',
  " await fn();console.log('AGENT_A_SEALED_PASS',++passed,label);",
  '};'
 ].join('\n');
 const adapted=original.replace(ledger,'assert.equal(proof.rows[0].ledger,230);')
  .replace(anchor,replacement);
 fixtureName='.agent6-230-sealed-'+token+'.ts';
 writeFileSync(join(root,'scripts',fixtureName),adapted);
 const result=spawnSync(process.execPath,['--import','tsx','scripts/'+fixtureName],{
  cwd:root,env:{...process.env,NODE_ENV:'test',G16_QA_PORT:String(dbPort)},
  encoding:'utf8',maxBuffer:18*1024*1024,timeout:110000});
 const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
 if(result.error||result.status!==0)throw Error('Authenticated G16 original full returns failed: '+output.slice(-18000));
  if(process.env.A00_PACK_EVENT_LINK_QA==='YES'){
   assert.match(output,/A00_PACK_EVENT_LINK_REAL_ORIGINAL_GRN_PASS/);
   if(selected.includes('tracked same-line mixed whole packs and remaining reservation cancellation'))
    assert.match(output,/A00_PACK_EVENT_LINK_REAL_NONSTOCK_OPEN_PASS/);
   console.log('A00_PACK_EVENT_LINK_ORIGINAL_AUTHENTICATED_PASS');
  }
  if(selected.includes('tracked same-line mixed whole packs and remaining reservation cancellation')){
   assert.match(output,/A00_APPROVED_ROLE_DEFERRED_MIXED_COMMIT_DENIED_PASS/);
   console.log('A00_APPROVED_ROLE_DEFERRED_MIXED_COMMIT_DENIED_PASS');
    assert.match(output,/A00_APP_CANNOT_ASSUME_APPROVED_WRITER_PASS/,
     'Original PG18 approved writer role and raw serial evidence ACL proof missing');
    console.log('A00_APP_CANNOT_ASSUME_APPROVED_WRITER_PASS');
   if(process.env.A00_FORGED_COMPLETE_APPROVED_PRINCIPAL_QA==='YES'){
     assert.match(output,/A00_APPROVED_ROLE_WRONG_SESSION_COMPLETE_FORGERY_REJECTED_PASS/,
      'Original signed complete-looking partition under wrong SQL session must fail at original evidence guard');
     console.log('A00_APPROVED_ROLE_WRONG_SESSION_COMPLETE_FORGERY_REJECTED_PASS');
      if(process.env.A00_FORGED_COMPLETE_APP_POSTER_QA==='YES'){
       assert.match(output,/A00_REAL_APP_SESSION_APPROVED_WRITER_IDENTITY_PASS/,
        'Actual app PostgreSQL login did not enter trusted SECURITY DEFINER writer');
       assert.match(output,/A00_REAL_APP_POSTER_SAME_XID_ALL_SIX_Q_EIGHT_EVENTS_STAGED_ROLLBACK_PASS/,
        'Actual app session did not stage complete six Serial evidence and eight events with original XID');
       assert.match(output,/A00_REAL_APP_POSTER_GUARD_DENIAL_PASS/,
        'Original custody/security rejection was not directly exercised by the real app session');
       console.log(output.split('\n').find(x=>x.includes('A00_REAL_APP_POSTER_GUARD_DENIAL_PASS')));
       assert.match(output,/A00_REAL_APP_POSTER_SAME_XID_FORGED_SERIAL_EVENTS_REJECTED_PASS/,
        'Actual app poster mixed same-XID signed forgery negative was skipped');
       console.log('A00_REAL_APP_POSTER_SAME_XID_FORGED_SERIAL_EVENTS_REJECTED_PASS');
        assert.match(output,/A00_REAL_APP_POSTER_FULL_SAME_XID_FORGED_GRAPH_REJECTED_PASS/,
         'Complete approved-writer same-XID stock, COGS, location and custody forgery was not rejected');
        console.log('A00_REAL_APP_POSTER_FULL_SAME_XID_FORGED_GRAPH_REJECTED_PASS');
      }
    }
    if(process.env.A00_G16_COMMIT_ACK_KILL_QA==='YES'){
     assert.match(output,/A00_G16_REAL_PROCESS_SIGKILL_PRECOMMIT_ROLLBACK_PASS/,
      'Real original PG18 precommit process death and rollback missing');
     console.log('A00_G16_REAL_PROCESS_SIGKILL_PRECOMMIT_ROLLBACK_PASS');
     assert.match(output,/A00_G16_REAL_PROCESS_SIGKILL_AFTER_COMMIT_ACK_PASS/,
      'Real Fastify child did not die after original PG18 COMMIT acknowledgment');
     console.log('A00_G16_REAL_PROCESS_SIGKILL_AFTER_COMMIT_ACK_PASS');
    }
    if(process.env.A00_NONSTOCK_RESTART_REPLAY_QA==='YES'){
    assert.match(output,/A00_NONSTOCK_RESTART_POSTCOMMIT_REPLAY_PASS/,
     'Original Fastify/PG18 postcommit restart replay check did not execute');
    console.log('A00_NONSTOCK_RESTART_POSTCOMMIT_REPLAY_PASS');
   }
  }
 const cases=output.split('\n').filter(x=>x.startsWith('AGENT_A_SEALED_PASS '));
 assert.equal(cases.length,selected.length);
 for(const label of selected)assert.ok(cases.some(x=>x.includes(label)),label);
 console.log('AGENT6_G16_FULL_230_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS '+JSON.stringify({
  fullNumberedSchema:230,originalAuthenticatedCases:cases.length,
  sealedFullReturn:true,mixedSealedLooseFullReturn:true,
  originalMoneyStockAndSerialEvents:true,productionDatabaseTouched:false,
  externalProviderActivated:false}));
}catch(e){
 console.error('AGENT6_G16_FULL_230_AUTHENTICATED_FAIL '+String(e).slice(0,19000));
 process.exitCode=1;
}finally{
 if(fixtureName)try{unlinkSync(join(root,'scripts',fixtureName))}catch{}
 if(started){
  const owned=inspect('docker',['inspect','--format','{{index .Config.Labels "ozzyl.qa"}}',container]);
  if(owned.status===0&&owned.stdout.trim()==='agent6-g16-230'){
   const r=inspect('docker',['rm','-f',container],{timeout:30000});
   console.log('AGENT6_G16_230_DISPOSABLE_CLEANUP '+(r.status===0?'PASS':'FAILED'));
  }
 }
 rmSync(work,{recursive:true,force:true});
}
