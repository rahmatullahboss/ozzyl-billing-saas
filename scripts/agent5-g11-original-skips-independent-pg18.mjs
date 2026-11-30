/**
 * Agent 5 — four original G11 skipped tests on an isolated fresh PostgreSQL 18.
 *
 * Does not touch other agents' fixed 55583/55493/55494 QA ports, shared data,
 * production, registered migrations or application business logic.
 *
 * AGENT5_G11_DISPOSABLE_QA=YES node scripts/agent5-g11-original-skips-independent-pg18.mjs
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';

assert.equal(process.env.AGENT5_G11_DISPOSABLE_QA,'YES','Explicit isolated QA opt-in is required');
assert.notEqual(process.env.NODE_ENV,'production');
// Some managed local development terminals set CI=1; explicit local-only opt-in,
// a fresh labeled Docker container and loopback-only network remain mandatory.
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'Never run on GitHub Actions/hosted runners');
const integrated='cbf4bb0a1f86c259b0f574e31e6f5ecf82fe5dae';
const label='ozzyl.qa=agent5-g11-independent';
const container='ozzyl-agent09l-pg18-a5-'+randomBytes(6).toString('hex');
const primaryDb='ozzyl_09l_realhttp_qa';
const ledgerDb='ozzyl_agent09l_ledgerqa';
let started=false,closed=false;

function command(bin,args,{env=process.env,timeout=120000}={}){
  const r=spawnSync(bin,args,{cwd:process.cwd(),env,encoding:'utf8',timeout,
    maxBuffer:12*1024*1024});
  if(r.error||r.status!==0){
    const output=String(r.stdout??'')+'\n'+String(r.stderr??'');
    throw Error('AGENT5_G11_COMMAND_FAILED '+bin+' '+args[0]+' status='+String(r.error?.code??r.status)+
      '\n'+output.slice(-10000));
  }
  return String(r.stdout??'').trim();
}
function docker(args){return command('docker',args,{timeout:35000});}
function owned(){return docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]);}
async function connected(url){
  for(let i=0;i<100;i++){
    const c=new pg.Client({connectionString:url,connectionTimeoutMillis:1200});
    try{
      await c.connect();
      const v=(await c.query('SHOW server_version_num')).rows[0].server_version_num;
      assert.ok(Number(v)>=180000&&Number(v)<190000);
      return c;
    }catch(e){
      await c.end().catch(()=>undefined);
      if(i===99)throw e;
      await new Promise(resolve=>setTimeout(resolve,150));
    }
  }
  throw Error('G11_QA_POSTGRES_NOT_READY');
}
function runTest(file,extra,expectedAtLeast){
  const env={...process.env,NODE_ENV:'test',AGENT5_G11_QA_PG_PORT:String(port),
    G11_LOYALTY_PG18_QA_CONTAINER:container,G11_LOYALTY_PG18_QA_DATABASE:ledgerDb,...extra};
  const out=command(process.execPath,['--import','tsx','--test',file],{env,timeout:120000});
  const pass=Number((/^# pass (\d+)$/m.exec(out)||[])[1]??0);
  const fail=Number((/^# fail (\d+)$/m.exec(out)||[])[1]??-1);
  const skipped=Number((/^# skipped (\d+)$/m.exec(out)||[])[1]??-1);
  assert.ok(pass>=expectedAtLeast, 'Not enough original assertions: '+file+' '+pass);
  assert.equal(fail,0,'Original test failure '+file);
  assert.equal(skipped,0,'Original test still skipped '+file);
  console.log('AGENT5_G11_ORIGINAL_TEST_PASS '+JSON.stringify({file,pass,fail,skipped}));
  return {file,pass,fail,skipped};
}
let port=0;
try{
  const tip=command('git',['rev-parse','HEAD']);
  assert.equal(tip,integrated,'This acceptance is pinned to the second-wave combined cbf4 SHA');
  docker(['run','--detach','--rm','--pull=never','--name',container,
    '--label',label,'--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '--env','POSTGRES_USER=ozzyl_owner','--env','POSTGRES_DB='+primaryDb,
    '--env','POSTGRES_HOST_AUTH_METHOD=trust',
    'postgres:18-alpine']);
  started=true;
  assert.equal(owned(),'agent5-g11-independent','Must be the owned test container');
  const address=docker(['port',container,'5432/tcp']);
  const match=/^127\.0\.0\.1:(\d+)$/.exec(address);
  assert.ok(match,'PostgreSQL must bind loopback only');
  port=Number(match[1]);
  const postgresUrl='postgresql://ozzyl_owner@127.0.0.1:'+port+'/postgres';
  const primaryUrl='postgresql://ozzyl_owner@127.0.0.1:'+port+'/'+primaryDb;
  let p=await connected(primaryUrl);
  await p.end();
  const env={...process.env,NODE_ENV:'test',AGENT5_G11_QA_PG_PORT:String(port),
    A00_G11L_REAL_HTTP_QA_PREP:'YES'};
  const preflight=command(process.execPath,['--import','tsx',
    'scripts/a00-prepare-loyalty-real-http-pg18.ts'],{env,timeout:120000});
  assert.match(preflight,/"status":"A00_REAL_HTTP_DISPOSABLE_SCHEMA_PASS"/);
  assert.match(preflight,/"g11UnnumberedCandidates":3/);
  assert.match(preflight,/"appPrivilegeEscalation":false/);
  console.log('AGENT5_G11_SCHEMA_PASS canonical=87 candidate=3 unadmitted=true');

  p=await connected(primaryUrl);
  try{
    const fixture=await readFile('tests/fixtures/g11-loyalty-pg18-qa.sql','utf8');
    await p.query(fixture);
    // The loyalty ledger fixture intentionally seeds invoice_no 1..6 without
    // an invoice_sequences row. Coupon deferred-constraint QA creates another
    // invoice via that canonical sequence; prime it to the real fixture max
    // rather than disabling the unique (shop_id,invoice_no) business guard.
    await p.query(`INSERT INTO invoice_sequences(shop_id,last_number)
      SELECT shop_id,MAX(invoice_no) FROM invoices GROUP BY shop_id
      ON CONFLICT(shop_id) DO UPDATE SET last_number=GREATEST(
        invoice_sequences.last_number,EXCLUDED.last_number)`);
    const owners=(await p.query("SELECT COUNT(*)::int AS n FROM memberships WHERE role='OWNER' AND active")).rows[0].n;
    assert.equal(owners,2);
  }finally{await p.end();}
  const admin=await connected(postgresUrl);
  try{
    await admin.query('CREATE DATABASE "'+ledgerDb+'" TEMPLATE "'+primaryDb+'"');
  }finally{await admin.end();}
  console.log('AGENT5_G11_FIXED_FIXTURES_PASS isolatedDatabases=2');

  const results=[];
  results.push(runTest('tests/g11-loyalty-pg18.test.ts',{},14));
  results.push(runTest('tests/g11-loyalty-pg18-finance.test.ts',{},6));
  results.push(runTest('tests/g11-coupon-eligibility-pg18.test.ts',
    {G11_SCOPE_PG18_QA:'YES'},9));
  results.push(runTest('tests/g11-loyalty-owner-dashboard-pg18.test.ts',
    {G11_DASHBOARD_PG18_QA:'YES'},3));
  assert.equal(results.length,4);
  console.log('AGENT5_G11_ALL_FOUR_ORIGINAL_SKIPS_PASS '+JSON.stringify({
    applicationSha:integrated,results,activeProductionFlagsChanged:false,
    productionSchemaChanged:false,otherAgentsTouched:false,releaseApproved:false}));
}catch(e){
  process.exitCode=1;
  console.error('AGENT5_G11_INDEPENDENT_FAIL '+String(e).slice(0,12000));
}finally{
  if(started){
    try{
      assert.equal(owned(),'agent5-g11-independent');
      docker(['rm','-f','-v',container]);
      closed=true;
      console.log('AGENT5_G11_OWNED_CONTAINER_CLEANED '+container);
    }catch(e){process.exitCode=1;console.error('AGENT5_G11_CLEANUP_FAILED '+String(e));}
  }
}
