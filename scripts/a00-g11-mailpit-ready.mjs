/** QA-only readiness of explicitly isolated localhost Mailpit SMTP and HTTP.
 * Never changes auth, sends an email, or contacts any real provider.
 */
import assert from 'node:assert/strict';
import {createConnection} from 'node:net';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function portValue(n){
 assert.ok(Number.isSafeInteger(n)&&n>=1024&&n<=65535,'Invalid local Mailpit port');
 return n;
}
async function greeting(port){
 return new Promise(resolve=>{
  const s=createConnection({host:'127.0.0.1',port});
  let finished=false;
  const done=ok=>{if(!finished){finished=true;s.destroy();resolve(ok)}};
  s.setTimeout(1250,()=>done(false));
  s.on('data',data=>done(/^220(?:[ -])/.test(data.toString('utf8'))));
  s.on('error',()=>done(false));
  s.on('close',()=>done(false));
 });
}
async function web(port){
 try{
  const r=await fetch('http://127.0.0.1:'+port+'/',{
   signal:AbortSignal.timeout(1250),redirect:'follow'});
  return r.ok;
 }catch{return false}
}
export async function waitForLocalMailpit({smtpPort,httpPort,attempts=35}){
 assert.equal(process.env.NODE_ENV,'test','Mailpit readiness is local QA only');
 assert.ok(process.env.CI===undefined&&process.env.CODESPACES===undefined&&process.env.GITHUB_ACTIONS===undefined);
 portValue(smtpPort);portValue(httpPort);
 assert.ok(Number.isSafeInteger(attempts)&&attempts>=1&&attempts<=40);
 let lastSmtp=false,lastHttp=false;
 for(let i=0;i<attempts;i++){
  const [smtp,http]=await Promise.all([greeting(smtpPort),web(httpPort)]);
  lastSmtp=smtp;lastHttp=http;
  if(smtp&&http)return {smtpReady:true,httpReady:true,attempts:i+1,
   externalEmailProviderUsed:false};
  if(i<attempts-1)await sleep(170);
 }
 throw Error('DISPOSABLE_MAILPIT_SMTP_HTTP_NOT_READY smtp='+lastSmtp+' http='+lastHttp);
}
