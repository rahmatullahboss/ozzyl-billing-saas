import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer as createSmtp} from 'node:net';
import {createServer as createHttp} from 'node:http';
import {waitForLocalMailpit} from '../scripts/a00-g11-mailpit-ready.mjs';

async function listen(server){
 await new Promise((resolve,reject)=>{
  server.once('error',reject);server.listen(0,'127.0.0.1',resolve);
 });
 return server.address().port;
}
async function close(server){await new Promise((res,rej)=>server.close(e=>e?rej(e):res()))}
test('local greeting and HTTP both required; no SMTP message sent',async()=>{
 const old=process.env.NODE_ENV;process.env.NODE_ENV='test';
 let sent=0;
 const smtp=createSmtp(s=>{s.write('220 Mailpit isolated readiness\r\n');s.on('data',()=>sent++)});
 const http=createHttp((_req,res)=>{res.writeHead(200);res.end('QA only')});
 const smtpPort=await listen(smtp),httpPort=await listen(http);
 try{
  const r=await waitForLocalMailpit({smtpPort,httpPort,attempts:1});
  assert.deepEqual(r,{smtpReady:true,httpReady:true,attempts:1,externalEmailProviderUsed:false});
  assert.equal(sent,0);
 }finally{
  await close(smtp);await close(http);
  if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old;
 }
});
test('missing local HTTP or SMTP, malformed ports and production env are never accepted',async()=>{
 const old=process.env.NODE_ENV;process.env.NODE_ENV='test';
 const s=createSmtp(socket=>socket.write('220 isolated\r\n'));
 const h=createHttp((_req,res)=>{res.writeHead(503);res.end()});
 const sp=await listen(s),hp=await listen(h);
 try{
  await assert.rejects(()=>waitForLocalMailpit({smtpPort:sp,httpPort:hp,attempts:1}),/DISPOSABLE_MAILPIT_SMTP_HTTP_NOT_READY/);
  await assert.rejects(()=>waitForLocalMailpit({smtpPort:0,httpPort:hp,attempts:1}),/Invalid local Mailpit port/);
  process.env.NODE_ENV='production';
  await assert.rejects(()=>waitForLocalMailpit({smtpPort:sp,httpPort:hp,attempts:1}));
 }finally{
  await close(s);await close(h);
  if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old;
 }
});
