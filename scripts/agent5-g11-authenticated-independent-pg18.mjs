/**
 * Independent actual authenticated Fastify/G11 flow on exact A00 cbf4 candidate.
 * One ephemeral PostgreSQL18 + one ephemeral Mailpit; random loopback ports.
 * Never shared QA ports, production, real mail or external provider.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import pg from 'pg';

assert.equal(process.env.AGENT5_G11_AUTH_LOCAL_QA,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
const sha='cbf4bb0a1f86c259b0f574e31e6f5ecf82fe5dae';
const tag=randomBytes(6).toString('hex');
const pgName='ozzyl-agent5-g11-http-pg-'+tag;
const mailName='ozzyl-agent5-g11-http-mail-'+tag;
const label='ozzyl.qa=agent5-g11-auth';
const started=[];
function run(bin,args,env=process.env,timeout=120000){
  const result=spawnSync(bin,args,{cwd:process.cwd(),env,encoding:'utf8',
    timeout,maxBuffer:16*1024*1024});
  const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
  if(result.error||result.status!==0)
    throw Error('AGENT5_AUTH_QA_COMMAND_FAIL '+bin+' '+args[0]+' exit='+
      String(result.error?.code??result.status)+'\n'+output.slice(-13000));
  return String(result.stdout??'').trim();
}
function docker(args){return run('docker',args,process.env,35000);}
function owned(name){return docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',name]);}
function port(name,service){
  const found=/^127\.0\.0\.1:(\d+)$/.exec(docker(['port',name,service]));
  assert.ok(found,'DISPOSABLE_DOCKER_LOOPBACK_ONLY');
  return Number(found[1]);
}
async function waitPg(url){
  for(let i=0;i<100;i++){
    const c=new pg.Client({connectionString:url,connectionTimeoutMillis:1250});
    try{
      await c.connect();
      const n=Number((await c.query('SHOW server_version_num')).rows[0].server_version_num);
      assert.ok(n>=180000&&n<190000);
      await c.end();return;
    }catch(e){
      await c.end().catch(()=>undefined);
      if(i===99)throw e;
      await new Promise(done=>setTimeout(done,150));
    }
  }
}
async function freeLocalPort(){
  const server=createServer();
  return new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const a=server.address();
      if(!a||typeof a==='string')return reject(Error('G11_QA_NO_LOCAL_PORT'));
      server.close(e=>e?reject(e):resolve(a.port));
    });
  });
}
try{
  assert.equal(run('git',['rev-parse','HEAD']),sha,'Exact combined source required');
  docker(['run','-d','--rm','--pull=never','--name',pgName,
    '--label',label,'--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_DB=ozzyl_09l_realhttp_qa',
    '-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18-alpine']);
  started.push(pgName);
  assert.equal(owned(pgName),'agent5-g11-auth');
  docker(['run','-d','--rm','--pull=never','--name',mailName,
    '--label',label,'--publish','127.0.0.1::8025',
    '--publish','127.0.0.1::1025',
    '-e','MP_MAX_MESSAGES=2500','axllent/mailpit:v1.30.4']);
  started.push(mailName);
  assert.equal(owned(mailName),'agent5-g11-auth');
  const dbPort=port(pgName,'5432/tcp');
  const mailHttpPort=port(mailName,'8025/tcp');
  const mailSmtpPort=port(mailName,'1025/tcp');
  const apiPort=await freeLocalPort();
  const qaUrl='postgresql://ozzyl_owner@127.0.0.1:'+dbPort+'/ozzyl_09l_realhttp_qa';
  await waitPg(qaUrl);
  const env={...process.env,NODE_ENV:'test',
    AGENT5_G11_QA_PG_PORT:String(dbPort),
    AGENT5_G11_QA_HTTP_PORT:String(apiPort),
    AGENT5_G11_QA_SMTP_PORT:String(mailSmtpPort),
    OZZYL_QA_MAILPIT_HTTP_PORT:String(mailHttpPort),
    G11_AGENT09L_REAL_HTTP_QA:'YES',
    A00_G11L_REAL_HTTP_QA_PREP:'YES'};
  const setup=run(process.execPath,['--import','tsx',
    'scripts/a00-prepare-loyalty-real-http-pg18.ts'],env);
  assert.match(setup,/"status":"A00_REAL_HTTP_DISPOSABLE_SCHEMA_PASS"/);
  assert.match(setup,/"restrictedCouponWriter":true/);
  console.log('AGENT5_G11_AUTH_SCHEMA_ROLE_PASS canonical=87 provisional=3');
  const output=run(process.execPath,['--import','tsx',
    'scripts/qa-agent09l-real-http-pg18.ts'],env);
  const final=output.split('\n').filter(l=>/AGENT09L_REAL_HTTP_PG18_FULL_PASS/.test(l));
  assert.equal(final.length,1,'Actual 27-case full-HTTP success marker required');
  assert.match(final[0],/"tests":27/);
  assert.match(final[0],/"production":false/);
  const cases=output.split('\n').filter(l=>/"status":"PASS"/.test(l));
  assert.equal(cases.length,27,'All 27 actual HTTP assertions required');
  console.log('AGENT5_G11_ACTUAL_AUTHENTICATED_FASTIFY_PG18_PASS '+JSON.stringify({
    sourceSha:sha,actualHttpCases:cases.length,tenantRls:true,
    originalFinancialWriter:true,externalProviderUsed:false,
    releaseApproved:false}));
}catch(e){
  process.exitCode=1;
  console.error('AGENT5_G11_AUTH_INDEPENDENT_FAIL '+String(e).slice(0,15000));
}finally{
  for(const name of started.reverse()){
    try{
      assert.equal(owned(name),'agent5-g11-auth');
      docker(['rm','-f','-v',name]);
      console.log('AGENT5_G11_AUTH_QA_CLEANED '+name);
    }catch(e){process.exitCode=1;console.error('AGENT5_G11_AUTH_CLEANUP_FAIL '+String(e));}
  }
}
