/**
 * A00 original R04 analytics regression — isolated PostgreSQL 18 + Node.
 *
 * NODE_ENV=test A00_R04_LOCAL_PG18=YES
 *   node scripts/a00-r04-analytics-local-pg18-qa.mjs
 *
 * Original tests/retail-analytics.test.ts is not altered. It requires the
 * exact PostgreSQL endpoint 127.0.0.1:55492 and the ozzyl_owner / ozzyl_app
 * logins. This harness uses TWO disposable, individually labeled Docker
 * containers in one private network namespace and starts PostgreSQL on
 * 55492 *inside* that namespace. It publishes NO host ports, so the test does
 * not conflict with a host 55492 listener or inherited TIME_WAIT sockets.
 * No CI runners, Production DB, real customer data or persistent Docker data.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {lstatSync,readlinkSync,realpathSync} from 'node:fs';
import {dirname,resolve} from 'node:path';

assert.equal(process.env.NODE_ENV,'test','R04 requires NODE_ENV=test');
assert.equal(process.env.A00_R04_LOCAL_PG18,'YES','R04 requires explicit local opt-in');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'CI/Codespaces QA forbidden');
assert.ok(!process.env.DATABASE_URL&&!process.env.DATABASE_OWNER_URL,
 'Do not inherit any existing database URLs in isolated R04 QA');

const nonce=randomBytes(6).toString('hex');
const pgName='ozzyl-a00-r04-pg-'+nonce;
const nodeName='ozzyl-a00-r04-node-'+nonce;
const pgLabel='a00-r04-local-pg18-original';
const nodeLabel='a00-r04-local-node-original';
const innerPort=55492;
const report={
  status:'A00_R04_ORIGINAL_PG18_HOLD',
  exactSha:null,
  originalTestPassed:false,
  postgresRemoved:false,
  nodeRemoved:false,
  hostPortsPublished:false,
  productionModified:false,
  remoteCiUsed:false
};
let pgStarted=false,nodeLaunchAttempted=false;
const run=(program,args,timeout=20000)=> {
 const r=spawnSync(program,args,{
  cwd:process.cwd(),encoding:'utf8',timeout,maxBuffer:6*1024*1024
 });
 return {status:r.status,error:r.error?.code??null,
  stdout:r.stdout??'',stderr:r.stderr??''};
};
const required=(program,args,timeout=20000)=>{
 const r=run(program,args,timeout);
 if(r.status!==0||r.error)throw Error(
  'R04_'+program+'_'+args[0]+'_FAILED_'+(r.error??r.status)+
  '_'+r.stderr.slice(-220));
 return r.stdout.trim();
};
const inspectedLabel=(name)=>{
 const r=run('docker',['inspect','--format',
  '{{index .Config.Labels "ozzyl.qa"}}',name]);
 return r.status===0?r.stdout.trim():null;
};
const cleanup=(name,label)=>{
 const found=inspectedLabel(name);
 if(found===null)return true;
 assert.equal(found,label,'Refuse to remove a non-owned container');
 required('docker',['rm','-f',name]);
 return true;
};
try {
 const source=required('git',['rev-parse','HEAD']);
 assert.match(source,/^[a-f0-9]{40}$/);
 report.exactSha=source;
 if(process.env.A00_R04_EXPECTED_SHA)
  assert.equal(source,process.env.A00_R04_EXPECTED_SHA);
 for(const image of ['postgres:18','node:22-bookworm-slim'])
  assert.match(required('docker',['image','inspect','--format',
   '{{.Id}}',image]),/^sha256:/,'Requires cached local QA image: '+image);

 // PostgreSQL listens on 55492 INSIDE its own isolated network namespace.
 // No -p/--publish and no attached user-defined network.
 required('docker',['run','--rm','-d','--pull=never',
  '--name',pgName,'--label','ozzyl.qa='+pgLabel,
  '--network','none',
  '--tmpfs','/var/lib/postgresql:rw,size=1536m',
  '-e','POSTGRES_DB=postgres',
  '-e','POSTGRES_USER=ozzyl_owner',
  '-e','POSTGRES_HOST_AUTH_METHOD=trust',
  'postgres:18','-c','port='+innerPort]);
 pgStarted=true;
 assert.equal(inspectedLabel(pgName),pgLabel);
 const inspect=required('docker',['inspect','--format',
  '{{json .HostConfig.PortBindings}}',pgName]);
 assert.ok(inspect==='{}'||inspect==='null',
  'Disposable PG must have no host port binding');
 let finalStartup=false;
 for(let i=0;i<120;i++){
  const logs=run('docker',['logs','--tail','160',pgName],2200);
  const output=logs.stdout+'\n'+logs.stderr;
  if(logs.status===0 &&
   output.includes('PostgreSQL init process complete; ready for start up.') &&
   output.split('database system is ready to accept connections').length>=3){
    const ready=run('docker',['exec',pgName,'pg_isready','-h','127.0.0.1',
     '-p',String(innerPort),'-U','ozzyl_owner','-d','postgres'],2200);
    if(ready.status===0){finalStartup=true;break;}
  }
  await new Promise(resolve=>setTimeout(resolve,160));
 }
 assert.ok(finalStartup,'PostgreSQL 18 final startup not observed');
 required('docker',['exec',pgName,'psql','-h','127.0.0.1',
  '-p',String(innerPort),'-U','ozzyl_owner','-d','postgres',
  '-c','CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS']);

 const root=process.cwd();
 // Worktrees may share a node_modules symlink chain. Mount the immediate
 // link target's parent and the real target's parent READ-ONLY so Docker can
 // resolve both hops without changing a protected symlink or copying modules.
 const nodeModulesPath=root+'/node_modules';
 const modules=realpathSync(nodeModulesPath);
 const linkTarget=lstatSync(nodeModulesPath).isSymbolicLink()
  ? readlinkSync(nodeModulesPath) : modules;
 const linkPath=linkTarget.startsWith('/')?linkTarget:resolve(root,linkTarget);
 assert.ok(linkPath.endsWith('/node_modules')&&modules.endsWith('/node_modules'),
  'Refuse a non-node_modules dependency target');
 const dependencyRoots=[...new Set([dirname(linkPath),dirname(modules)])];
 assert.ok(dependencyRoots.every(p=>p.startsWith('/data/pos/')),
  'Refuse a dependency mount outside the authorized POS workspace');
 // This intentionally runs the unchanged *original* test with the same
 // localhost:55492 guard; host-namespace port 55492 is irrelevant.
 const args=[
  'run','--rm','--pull=never','--name',nodeName,
  '--label','ozzyl.qa='+nodeLabel,
  '--network','container:'+pgName,
  '--mount','type=bind,src='+root+',dst='+root+',readonly',
  ...dependencyRoots.flatMap(p=>['--mount','type=bind,src='+p+',dst='+p+',readonly']),
  '--workdir',root,
  '--user',String(process.getuid?.()??1000)+':'+String(process.getgid?.()??1000),
  '-e','NODE_ENV=test',
  '-e','DATABASE_OWNER_URL=postgres://ozzyl_owner@127.0.0.1:55492/postgres',
  '-e','DATABASE_URL=postgres://ozzyl_app@127.0.0.1:55492/postgres',
  '-e','APP_ORIGIN=http://127.0.0.1:5175',
  '-e','EMAIL_PROVIDER=smtp',
  '-e','SMTP_URL=smtp://127.0.0.1:55494',
  '-e','SMTP_FROM=Local R04 QA <qa@example.invalid>',
  'node:22-bookworm-slim','node','--import','tsx',
  '--test','--test-concurrency=1','tests/retail-analytics.test.ts'
 ];
 nodeLaunchAttempted=true;
 const child=run('docker',args,102000);
 const output=(child.stdout+'\n'+child.stderr).slice(-15000);
 console.log(output);
 if(child.error||child.status!==0)
  throw Error('ORIGINAL_R04_TEST_FAILED_'+(child.error??child.status));
 assert.match(child.stdout,/\bpass 1\b/);
 assert.match(child.stdout,/\bfail 0\b/);
 assert.doesNotMatch(child.stdout,/\bskipped 1\b/);
 report.originalTestPassed=true;
 report.status='A00_R04_ORIGINAL_PG18_NAMESPACE_ISOLATED_PASS';
 console.log('A00_R04_ORIGINAL_PG18_NAMESPACE_ISOLATED_PASS '+source);
}catch(error){
 report.error=String(error?.message??error).slice(0,280);
 process.exitCode=1;
}finally{
 // Remove ONLY these two individually labeled disposable containers.
 if(nodeLaunchAttempted){
  try{report.nodeRemoved=cleanup(nodeName,nodeLabel);}
  catch(error){report.nodeCleanupError=String(error?.message??error);
   process.exitCode=1;}
 }
 if(pgStarted){
  try{report.postgresRemoved=cleanup(pgName,pgLabel);}
  catch(error){report.pgCleanupError=String(error?.message??error);
   process.exitCode=1;}
 }
 console.log(JSON.stringify(report));
}
