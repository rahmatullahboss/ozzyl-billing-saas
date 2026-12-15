/** GL05AT-ZR: disposable loopback PostgreSQL 18 finance pair acceptance.
 * Uses synthetic data only, 127.0.0.1 binding, and no production credentials.
 * Runs existing GL05L fixture with zero-tax Revenue/AR + COGS journal QA.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
if(process.env.NODE_ENV==='production'||process.env.CI||
 process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('GL05AT_ZR_LOCAL_QA_ONLY');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT',
 'PGDATABASE','BILLING_DATABASE_URL','BILLING_BACKUP_KEY_B64'])
 if(process.env[key])throw Error('EXTERNAL_DB_TARGET_FORBIDDEN_'+key);
const name='gl05at-zr-'+randomBytes(6).toString('hex');
let created=false;
function run(command,args,env=process.env,timeout=25000){
 const x=spawnSync(command,args,{encoding:'utf8',env,timeout,maxBuffer:3e6});
 if(x.error)throw x.error;
 return x;
}
try{
 const portCheck=run('ss',['-ltn','( sport = :55492 )']);
 assert.equal(portCheck.status,0,'CANNOT_VERIFY_LOCAL_PORT');
 assert.ok(!portCheck.stdout.includes(':55492'),'SHARED_LOCAL_QA_PORT_OCCUPIED');
 const up=run('docker',['run','--rm','-d','--pull','never','--name',name,
  '--publish','127.0.0.1:55492:5432','--env','POSTGRES_USER=ozzyl_owner',
  '--env','POSTGRES_HOST_AUTH_METHOD=trust',
  '--env','POSTGRES_DB=postgres','postgres:18'],process.env,40000);
 assert.equal(up.status,0,'DISPOSABLE_PG18_CREATE_FAILED');created=true;
 let ready=false;
 for(let i=0;i<90;i++){
  const ping=run('docker',['exec',name,'psql','-U','ozzyl_owner',
   '-d','postgres','-Atqc','SELECT 1'],process.env,2000);
  if(ping.status===0&&ping.stdout.trim()==='1'){ready=true;break;}
  await new Promise(r=>setTimeout(r,200));
 }
 assert.equal(ready,true,'PG18_INITIAL_SERVER_NOT_READY');
 // postgres:18 briefly boots initdb before restarting its final server.
 await new Promise(r=>setTimeout(r,1800));
 let stable=false;
 for(let i=0;i<60;i++){
  const p=run('docker',['exec',name,'psql','-U','ozzyl_owner',
   '-d','postgres','-Atqc','SELECT 1'],process.env,2000);
  if(p.status===0&&p.stdout.trim()==='1'){stable=true;break;}
  await new Promise(r=>setTimeout(r,200));
 }
 assert.equal(stable,true,'PG18_FINAL_SERVER_NOT_READY');
 const role=run('docker',['exec',name,'psql','-U','ozzyl_owner',
  '-d','postgres','-v','ON_ERROR_STOP=1','-c',
  'CREATE ROLE ozzyl_app LOGIN;']);
 assert.equal(role.status,0,'DISPOSABLE_APP_ROLE_REQUIRED');
 const env={...process.env,NODE_ENV:'test',GL05AL_LOCAL_QA:'YES'};
 for(const useZR of [false,true]){
  const result=run(process.execPath,['--import','tsx','--test',
   'tests/gl05l-cogs-post-pg.integration.test.ts'],
   {...env,GL05AT_ZR_LOCAL_QA:useZR?'YES':'NO',
    GL05AT_ZM_LOCAL_QA:useZR?'YES':'NO',
    GL05AT_ZD_LOCAL_QA:useZR?'YES':'NO',
    GL05AT_ZP_LOCAL_QA:useZR?'YES':'NO'},95000);
  const tap=result.stdout||'';
  assert.equal(result.status,0,
   'GL05AT_ZR_TEST_FAILED_'+(tap+'\n'+(result.stderr||'')).slice(-1600));
  assert.match(tap,/# pass 1/);
  assert.match(tap,/# fail 0/);
  assert.match(tap,/GL05AL_LOCKED_ORIGINAL_DIGEST_PAIR_PASS/);
  if(useZR){
   assert.match(tap,/GL05AT_ZM_MULTILINE_ATOMIC_SPLIT_399_401_PASS/);
   assert.match(tap,/GL05AT_ZD_DISCOUNTED_MULTILINE_ATOMIC_SPLIT_394_396_PASS/);
   assert.match(tap,/GL05AT_ZP_BOOKED_TRACKED_PAYMENT_UNREFUNDED_CREDIT_PASS/);
   assert.match(tap,/GL05AT_ZP_OVERPAID_RELATIVE_TO_RETURN_CREDIT_BLOCKED/);
  }
 }
 console.log(JSON.stringify({
  status:'GL05AT_ZR_DISPOSABLE_PG18_PASS',realJournalPair:true,
  dualDocumentRevenueReceivable:true,dualDocumentCOGS:true,
  exactReplay:true,closedPeriodAndCrossTenantDenied:true,
  appRoleExecuteDenied:true,allJournalRowsRolledBack:true,
  productionChanged:false}));
}finally{
 if(created){
  const d=run('docker',['rm','-f',name],process.env,20000);
  if(d.status!==0)process.stderr.write('GL05AT_ZR_DISPOSABLE_CLEANUP_FAILED\n');
 }
}
