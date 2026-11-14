/** Disposable local-only SMTP capture for Agent12 auth certification.
 * Do not expose this server externally or use real addresses.
 */
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
export async function startAgent12SmtpCapture(){
  const received=[];
  const clients=new Set();
  const server=createServer(socket=>{
    clients.add(socket);
    socket.setEncoding('utf8');
    socket.write('220 127.0.0.1 ESMTP disposable-QA\r\n');
    let pending='',insideData=false,body=[];
    socket.on('data',chunk=>{
      pending+=chunk;
      while(pending.includes('\n')){
        const at=pending.indexOf('\n');
        const line=pending.slice(0,at).replace(/\r$/,'');
        pending=pending.slice(at+1);
        if(insideData){
          if(line==='.'){
            received.push(body.join('\r\n'));
            body=[];insideData=false;
            socket.write('250 2.0.0 accepted\r\n');
          }else body.push(line.startsWith('..')?line.slice(1):line);
          continue;
        }
        const cmd=line.split(/[ \t]/,1)[0]?.toUpperCase();
        if(cmd==='EHLO') socket.write('250-localhost\r\n250-PIPELINING\r\n250-8BITMIME\r\n250 SMTPUTF8\r\n');
        else if(cmd==='HELO')socket.write('250 localhost\r\n');
        else if(cmd==='MAIL'||cmd==='RCPT'||cmd==='RSET'||cmd==='NOOP')socket.write('250 OK\r\n');
        else if(cmd==='DATA'){insideData=true;body=[];socket.write('354 End with a dot\r\n');}
        else if(cmd==='QUIT'){socket.end('221 Bye\r\n');}
        else socket.write('502 Unsupported\r\n');
      }
    });
    socket.on('close',()=>clients.delete(socket));
    socket.on('error',()=>clients.delete(socket));
  });
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  const port=server.address().port;
  function token(kind,offset=0){
    assert.ok(['verify','invite','reset'].includes(kind));
    const subset=received.slice(offset);
    for(const raw of subset){
      const decoded=raw.replace(/=\r?\n/g,'').replace(/=3D/gi,'=');
      const match=new RegExp('#'+kind+'=([A-Za-z0-9_-]{43})').exec(decoded);
      if(match)return match[1];
    }
    return null;
  }
  return {port,received,token,async close(){
    for(const c of clients)c.destroy();
    await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
  }};
}
