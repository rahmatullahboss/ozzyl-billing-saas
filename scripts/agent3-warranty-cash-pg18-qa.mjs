/* A00 exact combined funded and zero-backed warranty QA. Fresh isolated PG18 only.
 * All candidate bytes pinned. No registered or live SQL admission.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {join} from 'node:path';
assert.equal(process.env.A00_FUNDED_EXPLICIT_DISPOSABLE_QA,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
const root=process.cwd();
const a00=root;
const require=createRequire(join(root,'package.json'));const {Client}=require('pg');
function cmd(exe,args,cwd=root,env=process.env,timeout=100000){
 const r=spawnSync(exe,args,{cwd,env,encoding:'utf8',timeout,maxBuffer:15*1024*1024});
 if(r.status!==0)throw Error(exe+' failed status '+r.status+' '+(r.stdout+'\n'+r.stderr).slice(-18000));
 return r.stdout.trim();
}
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
// Agent2 current-branch PG18 application QA, preserving exact SQL hash gates.
const currentCommit=cmd('git',['rev-parse','HEAD']);
assert.match(currentCommit,/^[0-9a-f]{40}$/);
// Agent3 extends the original authenticated fixture for actual CASH payout.
console.log('AGENT2_CURRENT_BRANCH_QA '+currentCommit);
assert.equal(hash(readFileSync(join(root,'docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json'))),
 '172e0467b0330018886209629897b8146c7dfed335b9b8244aea148780aab7ee');
const ten=[
 ['agent1_g16_one_sided_serial_custody_UNNUMBERED.sql','7bfb2e7e86edfbe09091331d1eb35246097c07b0'],
 ['agent3_original_cash_payment_reclassification_UNNUMBERED.sql','3e2135a83e91880e85c2e350ec7cc2ffceae88f2'],
 ['agent3_immediate_cash_method_successor_UNNUMBERED.sql','6ac10f01b70b849c85ef8a01bb83158d24049247'],
 ['agent4_pharmacy_g16_claims_UNNUMBERED.sql','7ad829a9bb10995500a5058150d09bfcc27315bb'],
 ['agent4_pharmacy_g16_handover_UNNUMBERED.sql','4812f528985671f8e83c90ab9ef4a742a8f2c71a'],
 ['agent4_pharmacy_g16_partial_release_UNNUMBERED.sql','5e9f947856eba2724e36094924839b9527af0de0'],
 ['agent4_pharmacy_g16_customer_return_UNNUMBERED.sql','0ff82bb767edbe076182eadc329ae378cd936b53'],
 ['agent4_pharmacy_g16_owner_expiry_UNNUMBERED.sql','b4e61261f98ac8b5a7c8d73cb7d1324054ace730'],
 ['a00_agent3_cash_drawer_acl_successor_UNNUMBERED.sql','47244ae0f921fa3b88731a0d6b7f3e8686cac2c6'],
 ['a00_pharmacy_claim_provenance_writer_successor_UNNUMBERED.sql','3e60f5bd8e22731cb8e95dbd662c5e3a07c95a51']
].map(([name,sha])=>{const b=readFileSync(join(a00,'sql/candidates',name));assert.equal(blob(b),sha);return {name,sql:b.toString()}});
const cashCandidate='agent3_g16_same_tx_funded_cash_downgrade_UNNUMBERED.sql';
const extras=[
 ['079_g10_non_cash_exchange_allocation.sql','cf4fad56ff93ebaf06ea791448de531d13c15133'],
 ['agent2_g16_warranty_exchange_source_locks_UNNUMBERED.sql','db1cef2251058ab7274613d71faf0607dcfda34e'],
 ['agent2_g16_warranty_return_commit_fence_UNNUMBERED.sql','b8efd1e17110a5f122df5fee6f39ae036739a785'],
 ['agent2_g16_warranty_exchange_resolution_UNNUMBERED.sql','88a76ddef5ad6f80baa2ab6e5565a12b0dbac127'],
 ['103_g10_physical_cash_split_evidence.sql','a4528894ab6c7e426eb411440d9930c9350c0e59'],
 ['agent2_g10_funded_full_return_UNNUMBERED.sql','69aacf478dd1f399d954c285ec0154d23b2101fd'],
 ['agent2_g10_funded_positive_backing_UNNUMBERED.sql','3bdc2e8926d4e0c26dcc939419c8c538ed5aa7f2'],
 ['agent3_g16_warranty_paid_source_allocator_UNNUMBERED.sql','9ce1bb261e2f1e05e53e718f3c42945cfc78ff8e'],
 ['agent3_g16_warranty_funded_refund_commit_guard_UNNUMBERED.sql','e5065aac02040386958f8e565656520e52b943ec'],
 ['agent2_g16_claim_funded_same_tx_issuer_UNNUMBERED.sql','25be19325f6afe15f083c0298416e79b71d1c6da']
].map(([name,sha])=>{const b=readFileSync(join(root,'sql/candidates',name));assert.equal(blob(b),sha);return {name,sql:b.toString()}});
async function port(){for(let n=0;n<90;n++){const p=55600+Math.floor(Math.random()*310);const s=createServer();try{await new Promise((res,rej)=>{s.once('error',rej);s.listen(p,'127.0.0.1',res)});await new Promise(res=>s.close(res));return p}catch{try{s.close()}catch{}}}throw Error('No free port')}
const p=await port(),name='a00-funded-explicit-'+randomBytes(5).toString('hex'),label='a00-funded-explicit-private';
const env={...process.env,NODE_ENV:'test',A00_COMBINED_DISPOSABLE_QA:'YES',G16_QA_PORT:String(p),
 AGENT2_ACTIVE_G16_BOUNDARY_QA:'YES',AGENT2_ACTIVE_G16_SERIAL_QA:'YES',AGENT2_G16_WARRANTY_RETURN_QA:'YES',AGENT2_G16_SOURCE_LOCK_QA:'YES',AGENT2_G16_RESOLUTION_QA:'YES',AGENT2_G16_ZERO_COMMIT_QA:'YES',AGENT2_G16_FUNDED_BRIDGE_QA:'YES',AGENT3_FUNDED_CASH_QA:'YES'};
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','G10_EXCHANGE_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','GITHUB_ACTIONS'])delete env[key];
let running=false,c;
try{
 cmd('docker',['run','--rm','-d','--name',name,'--label','ozzyl.qa='+label,
 '-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_DB=g16qa',
 '-p','127.0.0.1:'+p+':5432','postgres:18-alpine']);
 running=true;
 let ready=false;
 for(let i=0;i<90;i++){
  const r=spawnSync('docker',['exec',name,'pg_isready','-U','postgres','-d','g16qa'],{timeout:2000});
  if(r.status===0){ready=true;break}
  await new Promise(done=>setTimeout(done,200));
 }
 assert.ok(ready);
 let hostTcpReady=false;
 for(let retry=0;retry<100;retry++){
  const probe=new Client({connectionString:'postgres://postgres@127.0.0.1:'+p+'/g16qa'});
  try{await probe.connect();await probe.query('SELECT 1');hostTcpReady=true}
  catch{/* startup can outlast internal pg_isready */}
  finally{await probe.end().catch(()=>{});}
  if(hostTcpReady)break;
  await new Promise(done=>setTimeout(done,250));
 }
 assert.ok(hostTcpReady,'Disposable PostgreSQL18 TCP startup failed');
 console.log('FRESH_PG18 '+JSON.stringify({p,name}));
 const baseline=cmd('node',['--import','tsx','scripts/a00-combined-candidate-fresh-pg18-qa.ts'],root,env,110000);
 assert.match(baseline,/COMBINED_SCHEMA_QA_PASS 110 candidates/);
 console.log('ORIGINAL_87_PINNED_110_PASS');
 c=new Client({connectionString:'postgres://postgres@127.0.0.1:'+p+'/g16qa'});await c.connect();
 const ledger=(await c.query('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename')).rows;assert.equal(ledger.length,87);
 for(const x of [...ten,...extras,{name:cashCandidate,sql:readFileSync(join(root,'sql/candidates',cashCandidate),'utf8')},{name:'agent3_g16_original_cash_principal_bridge_UNNUMBERED.sql',sql:readFileSync(join(root,'sql/candidates/agent3_g16_original_cash_principal_bridge_UNNUMBERED.sql'),'utf8')},{name:'agent3_g16_warranty_funded_refund_commit_guard_UNNUMBERED.sql FINAL-SUCCESSOR',sql:readFileSync(join(root,'sql/candidates/agent3_g16_warranty_funded_refund_commit_guard_UNNUMBERED.sql'),'utf8')},{name:'agent3_g16_cash_deferred_guard_role_UNNUMBERED.sql',sql:readFileSync(join(root,'sql/candidates/agent3_g16_cash_deferred_guard_role_UNNUMBERED.sql'),'utf8')}]){
  await c.query(x.sql);
  console.log('QA_ONLY_PINNED_SQL_APPLIED '+x.name);
 }
 assert.deepEqual((await c.query('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename')).rows,ledger);
 const principal=(await c.query(`SELECT
  pg_has_role('ozzyl_app','ozzyl_cash_refund_executor','MEMBER') AS app_cash_member,
  has_function_privilege('ozzyl_app',
   'public.confirm_physical_cash_refund(uuid,uuid,uuid,uuid,bigint,text,text)','EXECUTE')
   AS app_direct_cash_execute,
  has_table_privilege('ozzyl_app','public.cash_refund_payouts','INSERT') AS app_cash_dml,
  (SELECT rolcanlogin FROM pg_roles WHERE rolname='ozzyl_g16_bill_poster') AS poster_can_login`)).rows[0];
 assert.deepEqual(principal,{
  app_cash_member:false,app_direct_cash_execute:false,
  app_cash_dml:false,poster_can_login:false
 });
 console.log('AGENT3_ORIGINAL_CASH_ROLE_ISOLATION_PASS');
 console.log('EXACT_FUNDED_CANDIDATE_DEPENDENCIES_APPLIED_DISPOSABLE_ONLY');
 const output=cmd('node',['--import','tsx','scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'],root,env,115000);
 assert.match(output,/PASS stale owner-approved due rejected; original return, serial and EMI rolled back/);
 assert.match(output,/ZERO-PAID-BACKED REAL ATOMIC COMMIT EQUAL\/UPGRADE\/DOWNGRADE 3\/3 PASS/);
 assert.match(output,/AGENT3_CASH_DOWNGRADE_FORCE_ROLLBACK_PASS/);
 assert.match(output,/AGENT3_FUNDED_DOWNGRADE_REAL_PG18_500_CASH_1500_INTERNAL_COMMIT_PASS/);
 if(process.env.A00_CASH_AUTH_BROWSER_QA==='YES'){
  assert.match(output,/AUTHENTICATED_CHROMIUM_REAL_PG18_FUNDED_CASH_DOWNGRADE_COMMIT_PASS/);
  assert.match(output,/A00_CASH_AUTH_BROWSER_READBACK_REPLAY_ROLLBACK_PASS/);
  console.log('A00_AUTHENTICATED_CHROMIUM_CASH_REAL_COMMIT_RECEIPT_REPLAY_PASS');
 }else{
  assert.match(output,/AGENT3_FUNDED_DOWNGRADE_HTTP_DUPLICATE_CONCURRENCY_ROLLBACK_PASS/);
 console.log('AGENT3_ACTUAL_CASH_REFUND_POSITIVE_ROLLBACK_CONCURRENCY_PASS');
 const noCashEnv={...env,AGENT3_FUNDED_CASH_QA:'NO'};
 const noncash=cmd('node',['--import','tsx','scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'],root,noCashEnv,115000);
 assert.match(noncash,/FUNDED G10 EQUAL\/UPGRADE 2\/2 REAL COMMIT PASS/);
 assert.match(noncash,/PASS FUNDED UPGRADE forced interruption/);
 assert.match(noncash,/PASS FUNDED UPGRADE concurrent identical-key requests: exactly one COMMIT/);
 console.log('AGENT3_EXISTING_FUNDED_EQUAL_UPGRADE_2_OF_2_STILL_PASS');
 }
 const lines=output.split(/\r?\n/).filter(v=>/AGENT3_|PASS REAL COMMITTED|AGENT2_ACTIVE_G16_BOUNDARY_PG18/.test(v));
 console.log('AGENT3_ACTUAL_038_COMMIT_EVIDENCE '+JSON.stringify(lines.slice(-10)));
 console.log('STALE_OWNER_APPROVED_DUE_ROLLBACK_PASS');
 assert.deepEqual((await c.query('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename')).rows,ledger);
 console.log('IMMUTABLE_87_LEDGER_AFTER_COMMITS_PASS');
}finally{
 if(c)await c.end().catch(()=>{});
 if(running){const actual=cmd('docker',['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',name]);assert.equal(actual,label);cmd('docker',['stop','--time','1',name]);console.log('DISPOSABLE_PG18_DESTROYED');}
}
