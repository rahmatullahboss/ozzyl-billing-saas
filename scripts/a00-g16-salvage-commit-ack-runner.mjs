/** Local-only driver for an actual Fastify child SIGKILL at the original
 * Nonstock salvage transaction boundary. Never targets production or
 * bypasses the existing R2/CI/physical release gates.
 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';

export async function killOriginalNonstockAtCommit({phase,shop,endpoint,sessionToken,idempotencyKey,body}){
 assert.ok(phase==='PRECOMMIT'||phase==='POSTACK');
 assert.equal(process.env.NODE_ENV,'test');
 assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'CI/Codespaces QA forbidden');
 assert.match(process.env.G16_QA_PORT??'',/^55\d{3}$/);
 const child=spawn(process.execPath,
  ['--import','tsx','scripts/a00-g16-salvage-commit-ack-kill-worker.mjs'],
  {cwd:process.cwd(),
   env:{...process.env,A00_G16_COMMIT_ACK_KILL_WORKER:'YES',
    A00_G16_COMMIT_ACK_KILL_PHASE:phase},
   stdio:['ignore','pipe','pipe']});
 let output='',errors='',exit;
 child.stdout.on('data',data=>{output+=String(data);});
 child.stderr.on('data',data=>{errors+=String(data);});
 const exited=new Promise(resolve=>child.once('exit',(code,signal)=>{
  exit={code,signal};resolve(exit);
 }));
 let timer;
 try{
  const readyPort=await new Promise((resolve,reject)=>{
   const start=Date.now();
   const poll=()=>{
    const match=/A00_G16_ACK_WORKER_READY:(\d+)/.exec(output);
    if(match)return resolve(Number(match[1]));
    if(exit)return reject(Error('Original Fastify child exited before readiness'));
    if(Date.now()-start>=10000)return reject(Error('Original child loopback readiness failed'));
    timer=setTimeout(poll,25);
   };poll();
  });
  assert.ok(readyPort>0&&readyPort<65536);
  const reply=await fetch('http://127.0.0.1:'+readyPort+'/api/shops/'+shop+endpoint,{
   method:'POST',headers:{'content-type':'application/json',
    cookie:'ozzyl_session='+sessionToken,'x-ozzyl-client':'1',
    'idempotency-key':idempotencyKey},
   body:JSON.stringify(body),signal:AbortSignal.timeout(15000)
  }).then(response=>({status:response.status}),error=>({connectionLost:true,error:String(error)}));
  assert.equal(reply.connectionLost,true,
   'Original authenticated Fastify returned HTTP '+String(reply.status)+' instead of dying at COMMIT');
  let waitTimeout;
  const outcome=await Promise.race([exited,new Promise((_,reject)=>{
   waitTimeout=setTimeout(()=>reject(Error('Original Fastify child termination unavailable')),3000);
  })]).finally(()=>clearTimeout(waitTimeout));
  assert.equal(outcome.signal,'SIGKILL',
   'Child terminated without real SIGKILL: '+JSON.stringify(outcome));
  assert.match(output,phase==='PRECOMMIT'
   ?/A00_G16_SIGKILL_BEFORE_COMMIT/
   :/A00_G16_COMMIT_ACK_BEFORE_HTTP_SIGKILL/,
   'Child crash lacks precise original PostgreSQL transaction boundary marker');
  return {phase,terminated:'SIGKILL',httpConnectionLost:true,
   marker:phase==='PRECOMMIT'?'A00_G16_SIGKILL_BEFORE_COMMIT':
    'A00_G16_COMMIT_ACK_BEFORE_HTTP_SIGKILL'};
 }catch(error){
  throw Error('Original local crash-boundary proof failed: '+String(error)+
   ' diagnostic_stdout='+output.slice(-400)+' diagnostic_stderr='+errors.slice(-650));
 }finally{
  if(timer)clearTimeout(timer);
  if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
 }
}
