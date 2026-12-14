/** GL05AH: all finance fixtures in a temporary loopback PG18; no live credentials. */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||
 process.env.CODESPACES)throw Error('GL05AH_LOCAL_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE',
 'BILLING_BACKUP_KEY_B64'])if(process.env[k])throw Error('EXTERNAL_TARGET_FORBIDDEN_'+k);
const dbName='gl05ah-'+randomBytes(5).toString('hex'),
 rootPass=randomBytes(24).toString('hex'),ownerPass=randomBytes(24).toString('hex'),
 appPass=randomBytes(24).toString('hex');
let started=false;
const run=(args,timeout=30000)=>execFileSync('docker',args,{encoding:'utf8',timeout,
 stdio:['ignore','pipe','pipe'],maxBuffer:2e6}).trim();
try{
 run(['run','--rm','-d','--pull=never','--name',dbName,
  '-p','127.0.0.1:55492:5432','-e','POSTGRES_USER=postgres','-e','POSTGRES_DB=postgres',
  '-e','POSTGRES_PASSWORD='+rootPass,'postgres:18']);started=true;
 let ready=false;
 for(let i=0;i<90;i++){
  const r=spawnSync('docker',['exec',dbName,'pg_isready','-h','127.0.0.1','-U','postgres','-d','postgres'],
   {encoding:'utf8',timeout:2500});
  if(r.status===0){ready=true;break;}
  await sleep(200);
 }
 assert.equal(ready,true,'PG18_TEST_CONTAINER_UNAVAILABLE');
 const sql="CREATE ROLE ozzyl_owner LOGIN CREATEDB NOSUPERUSER NOBYPASSRLS PASSWORD '"+
 ownerPass+"'; CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '"+appPass+"'";
 run(['exec',dbName,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-c',sql]);
 const env={...process.env,NODE_ENV:'test',
  DATABASE_OWNER_URL:'postgres://ozzyl_owner:'+ownerPass+'@127.0.0.1:55492/postgres',
  DATABASE_URL:'postgres://ozzyl_app:'+appPass+'@127.0.0.1:55492/postgres',
  DATABASE_APP_PASSWORD:appPass,GL05AH_LOCAL_QA:'YES'};
 const r=spawnSync(process.execPath,['--import','tsx','--test',
  'tests/gl05l-cogs-post-pg.integration.test.ts'],{env,encoding:'utf8',
   stdio:['ignore','pipe','pipe'],timeout:115000,maxBuffer:8e6});
 if(r.stdout)process.stdout.write(r.stdout);
 if(r.stderr)process.stderr.write(r.stderr.slice(-5000));
 if(r.error||r.status!==0)throw Error('GL05AH_RESTRICTED_CANDIDATE_PG18_QA_FAILED');
 assert.ok(r.stdout?.includes('1..1')&&r.stdout.includes('pass 1')&&!r.stdout.includes('skip 1'),
  'GL05AH_TEST_WAS_SKIPPED_OR_NOT_PASSED');
 console.log(JSON.stringify({status:'GL05AH_RESTRICTED_TRACKED_PAIR_PG18_PASS',
  canonicalSql340Readback:true,replayAndConcurrency:true,rollbackAndTenancy:true,
  actualProductionRowsChanged:false}));
}finally{if(started)try{run(['rm','-f',dbName],15000)}catch{}}
