/** Original Fastify/G16 disposable PG18 fault worker — never Production.
 * The parent fixture requests one authenticated Nonstock salvage over loopback.
 * The child is SIGKILLed on the original app transaction either immediately
 * before COMMIT is sent, or immediately after PostgreSQL acknowledges COMMIT,
 * always before the HTTP success response.
 * No runtime source changes or artificial PG changes are used.
 */
import assert from 'node:assert/strict';
import {writeSync} from 'node:fs';
import pg from 'pg';

assert.equal(process.env.A00_G16_COMMIT_ACK_KILL_WORKER,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'CI/Codespaces QA forbidden');
const phase=process.env.A00_G16_COMMIT_ACK_KILL_PHASE;
assert.ok(phase==='PRECOMMIT'||phase==='POSTACK');
const localPort=process.env.G16_QA_PORT??'';
assert.match(localPort,/^55\d{3}$/);
for(const [name,identity] of [
 ['DATABASE_URL','ozzyl_app'],
 ['DATABASE_OWNER_URL','postgres'],
 ['G16_DATABASE_URL','g16_writer']
]){
 const address=new URL(process.env[name]??'');
 assert.equal(address.protocol,'postgres:');
 assert.equal(address.hostname,'127.0.0.1');
 assert.equal(address.port,localPort);
 assert.equal(address.pathname,'/g16qa');
 assert.equal(address.username,identity);
}

let killedAtBoundary=false;
const nativeConnect=pg.Pool.prototype.connect;
pg.Pool.prototype.connect=function(...args){
 // pg-pool internally uses callback-form connect for single-statement queries;
 // keep that API untouched. Only explicit transactional connect() is armed.
 if(typeof args[0]==='function')return nativeConnect.apply(this,args);
 return nativeConnect.apply(this,args).then(client=>{
 const options=new URL(this.options.connectionString??'');
 if(options.username!=='ozzyl_app')return client;
 if(client.__a00CrashCommitInstrumented)return client;
 client.__a00CrashCommitInstrumented=true;
 const nativeQuery=client.query.bind(client);
 let posted=false;
 client.query=async function(...params){
  const first=params[0];
  const sql=(typeof first==='string'?first:first?.text??'').trim();
  if(sql==='COMMIT'&&posted&&!killedAtBoundary&&phase==='PRECOMMIT'){
   killedAtBoundary=true;
   writeSync(1,'A00_G16_SIGKILL_BEFORE_COMMIT\n');
   process.kill(process.pid,'SIGKILL');
   throw Error('SIGKILL must terminate original precommit child');
  }
  const result=await nativeQuery(...params);
  if(sql.includes('public.g16_restore_nonstock_tracked_serial('))posted=true;
  if(sql==='COMMIT'&&posted&&!killedAtBoundary&&phase==='POSTACK'){
   killedAtBoundary=true;
   // stdout writes synchronously so the parent can distinguish this from
   // an early SIGKILL or rollback. PostgreSQL has already replied COMMIT OK.
   writeSync(1,'A00_G16_COMMIT_ACK_BEFORE_HTTP_SIGKILL\n');
   process.kill(process.pid,'SIGKILL');
   throw Error('SIGKILL must terminate this disposable Fastify worker');
  }
  return result;
 };
 return client;
 });
};
const {buildApp}=await import('../src/app.js');
const app=await buildApp();
await app.ready();
const address=await app.listen({port:0,host:'127.0.0.1'});
const port=Number(new URL(address).port);
assert.ok(Number.isSafeInteger(port)&&port>0);
writeSync(1,'A00_G16_ACK_WORKER_READY:'+port+'\n');
