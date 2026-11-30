/**
 * A00 actual isolated PostgreSQL 18 server crash/WAL durability probe.
 * This is a software-only disposable database qualification, not a restored
 * customer application or encrypted R2/private-media recovery certificate.
 *
 * NODE_ENV=test A00_PG18_WAL_CRASH_QA=YES node scripts/a00-pg18-wal-crash-qa.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {realpathSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.A00_PG18_WAL_CRASH_QA,'YES');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'No CI/Codespaces/remote run');
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 assert.ok(!process.env[name],'Refuse inherited external PostgreSQL endpoint '+name);
const suffix=randomBytes(7).toString('hex');
const pgName='ozzyl-a00-wal-pg18-'+suffix;
const nodeName='ozzyl-a00-wal-node-'+suffix;
const label='a00-pg18-wal-local';
const data='/var/lib/postgresql/18/docker';
const port='55492';
const source=process.cwd();
const modules=realpathSync(source+'/node_modules');
assert.ok(modules.startsWith('/data/pos/')&&modules.endsWith('/node_modules'));
const report={status:'A00_PG18_WAL_CRASH_QA_HOLD',exactSha:null,
 serverCrashPrecommitRollback:false,committedRowDurable:false,
 lostAckResolvedExactlyOnce:false,clientOutcomeBeforeRecovery:null,
 nodeContainerRemoved:false,pgContainerRemoved:false,
 hostPortsPublished:false,productionModified:false,remoteCiUsed:false};
let started=false;
const call=(args,timeout=25000)=>{
 const r=spawnSync('docker',args,{
  cwd:source,encoding:'utf8',timeout,maxBuffer:8*1024*1024
 });
 return {status:r.status,error:r.error?.code??null,
  stdout:r.stdout??'',stderr:r.stderr??''};
};
const requireOk=(args,timeout=25000)=>{
 const r=call(args,timeout);
 if(r.status!==0||r.error)
  throw Error('DOCKER_'+args.slice(0,3).join('_')+'_FAILED_'+
   (r.error??r.status)+'_'+r.stderr.slice(-340));
 return r.stdout.trim();
};
const psql=(statement)=>{
 const out=requireOk(['exec','-u','postgres',pgName,'psql',
  '-X','-h','127.0.0.1','-p',port,'-U','postgres','-d','postgres',
  '-v','ON_ERROR_STOP=1','-At','-c',statement],15000);
 return out.trim();
};
const server=(mode)=>{
 if(mode==='stop')requireOk(['exec','-u','postgres',pgName,'pg_ctl',
  '-D',data,'-m','immediate','stop'],25000);
 else requireOk(['exec','-u','postgres',pgName,'pg_ctl',
  '-D',data,'-l','/tmp/a00-wal.log','-o',
  '-p '+port+' -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c fsync=on -c synchronous_commit=on',
  'start'],30000);
};
const ready=async()=>{
 for(let i=0;i<80;i++){
  const r=call(['exec','-u','postgres',pgName,'pg_isready',
    '-h','127.0.0.1','-p',port,'-U','postgres','-d','postgres'],2200);
  if(r.status===0)return;
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 throw Error('PG18_RESTART_NOT_READY');
};
const knownLabel=()=>{
 const r=call(['inspect','--format','{{index .Config.Labels "ozzyl.qa"}}',pgName],5000);
 return r.status===0?r.stdout.trim():null;
};
try{
 const sha=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8',cwd:source});
 assert.equal(sha.status,0);
 report.exactSha=sha.stdout.trim();
 assert.match(report.exactSha,/^[a-f0-9]{40}$/);
 if(process.env.A00_PG18_WAL_EXPECTED_SHA)
  assert.equal(report.exactSha,process.env.A00_PG18_WAL_EXPECTED_SHA);
 for(const image of ['postgres:18','node:22-bookworm-slim'])
  assert.match(requireOk(['image','inspect','--format','{{.Id}}',image]),/^sha256:/);
 requireOk(['run','--rm','-d','--pull=never','--network','none',
  '--name',pgName,'--label','ozzyl.qa='+label,
  '--tmpfs','/var/lib/postgresql:rw,size=1024m,mode=1777',
  '--entrypoint','sleep','postgres:18','infinity'],30000);
 started=true;
 assert.equal(knownLabel(),label);
 const bindings=requireOk(['inspect','--format','{{json .HostConfig.PortBindings}}',pgName]);
 assert.ok(['{}','null'].includes(bindings),'Published host port forbidden');
 requireOk(['exec',pgName,'mkdir','-p',data]);
 requireOk(['exec',pgName,'chown','-R','postgres:postgres','/var/lib/postgresql/18']);
 requireOk(['exec','-u','postgres',pgName,'initdb','-D',data,
  '--auth-local=trust','--auth-host=trust','--no-instructions'],40000);
 server('start');await ready();
 assert.equal(Math.floor(Number(psql('SHOW server_version_num'))/10000),18);
 psql("CREATE TABLE public.a00_qa_wal_once(id text PRIMARY KEY,amount_minor bigint NOT NULL CHECK(amount_minor>0))");

 // An actual server crash while an original transaction is open. The cluster
 // survives in its disposable tmpfs; PostgreSQL replays WAL on next start.
 requireOk(['exec','-d','-e','PGAPPNAME=a00_precommit',
  '-u','postgres',pgName,'psql','-X','-h','127.0.0.1','-p',port,
  '-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c',
  "BEGIN; INSERT INTO a00_qa_wal_once(id,amount_minor) VALUES('precommit',701); SELECT pg_sleep(15); COMMIT;"],9000);
 let inFlight=false;
 for(let i=0;i<70;i++){
  const count=Number(psql("SELECT count(*) FROM pg_stat_activity WHERE application_name='a00_precommit' AND state='active'"));
  if(count===1){inFlight=true;break;}
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 assert.ok(inFlight,'Failed to observe real PostgreSQL in-flight precommit transaction');
 server('stop');server('start');await ready();
 assert.equal(psql("SELECT count(*) FROM a00_qa_wal_once WHERE id='precommit'"),'0');
 report.serverCrashPrecommitRollback=true;
 console.log('A00_PG18_SERVER_IMMEDIATE_CRASH_INFLIGHT_ROLLBACK_PASS');

 // PostgreSQL acknowledged a committed record; force another real server
 // immediate shutdown and WAL replay, preserving that durable data exactly.
 psql("INSERT INTO a00_qa_wal_once(id,amount_minor) VALUES('durable',709)");
 server('stop');server('start');await ready();
 assert.equal(psql("SELECT count(*) FROM a00_qa_wal_once WHERE id='durable' AND amount_minor=709"),'1');
 report.committedRowDurable=true;
 console.log('A00_PG18_SERVER_CRASH_DURABLE_COMMIT_WAL_REPLAY_PASS');

 // Real client sends BEGIN, INSERT and COMMIT over a socket then drops its
 // connection without waiting for the COMMIT result. Outcome is unknown,
 // not an assumed success. A second server crash and readback resolve it.
 const node=call(['run','--rm','--pull=never','--name',nodeName,
  '--label','ozzyl.qa=a00-pg18-wal-node',
  '--network','container:'+pgName,
  '--mount','type=bind,src='+source+',dst='+source+',readonly',
  '--mount','type=bind,src='+modules+',dst='+modules+',readonly',
  '--workdir',source,
  '--user',String(process.getuid?.()??1000)+':'+String(process.getgid?.()??1000),
  '-e','NODE_ENV=test','-e','A00_PG18_ACK_WORKER=YES',
  'node:22-bookworm-slim','node','scripts/a00-pg18-unknown-ack-client.mjs'],40000);
 assert.equal(node.status,0,'Client lost-ACK worker failed: '+node.stderr.slice(-900));
 assert.match(node.stdout,/A00_PG18_CLIENT_COMMIT_ACK_INDETERMINATE/);
 server('stop');server('start');await ready();
 const observed=Number(psql("SELECT count(*) FROM a00_qa_wal_once WHERE id='unknown-ack'"));
 assert.ok(observed===0||observed===1,'Unknown COMMIT resolved to an invalid physical count');
 report.clientOutcomeBeforeRecovery=observed;
 psql("INSERT INTO a00_qa_wal_once(id,amount_minor) VALUES('unknown-ack',791) ON CONFLICT(id) DO NOTHING");
 assert.equal(psql("SELECT count(*) FROM a00_qa_wal_once WHERE id='unknown-ack' AND amount_minor=791"),'1');
 assert.equal(psql("SELECT count(*) FROM a00_qa_wal_once"),'2');
 report.lostAckResolvedExactlyOnce=true;
 console.log('A00_PG18_UNKNOWN_COMMIT_SERVER_CRASH_IDEMPOTENT_RECONCILIATION_PASS');
 report.status='A00_LOCAL_PG18_CRASH_WAL_UNKNOWN_ACK_QA_PASS';
}catch(error){
 report.error=String(error?.message??error).slice(0,400);
 process.exitCode=1;
}finally{
 try{
  const maybe=call(['inspect','--format','{{index .Config.Labels "ozzyl.qa"}}',nodeName],4500);
  if(maybe.status===0){
   assert.equal(maybe.stdout.trim(),'a00-pg18-wal-node','Refuse non-owned Node cleanup');
   requireOk(['rm','-f',nodeName],12000);
  }
  report.nodeContainerRemoved=true;
 }catch(error){
  report.nodeCleanupError=String(error?.message??error).slice(0,220);
  process.exitCode=1;
 }
 if(started){
  try{
   const expected=knownLabel();
   assert.equal(expected,label,'Refuse to remove a non-owned database container');
   requireOk(['rm','-f',pgName],14000);
   report.pgContainerRemoved=true;
  }catch(error){
   report.cleanupError=String(error?.message??error).slice(0,250);
   process.exitCode=1;
  }
 }else report.pgContainerRemoved=true;
 console.log(JSON.stringify(report));
}
