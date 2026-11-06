/**
 * Playwright browser suites create synthetic stores. The real signup endpoint is
 * limited to 6 registrations/IP/hour; do not disable or weaken that security policy
 * to make QA pass. Each Playwright invocation starts a fresh isolated Fastify test
 * process with its own in-memory rate-limit counter.
 *
 * Discover all spec files (no fixed allowlist) and run at most two files per process.
 * This preserves coverage when a new spec file is added.
 */
import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {createServer} from 'node:net';

function availableLocalPort(){
  return new Promise((resolve,reject)=>{
    const server=createServer();
    server.on('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const address=server.address();
      const port=typeof address==='object'&&address?address.port:null;
      server.close(err=>err?reject(err):resolve(port));
    });
  });
}

const files=readdirSync(new URL('../browser-tests/',import.meta.url))
  .filter(name=>name.endsWith('.spec.ts')).sort()
  .map(name=>join('browser-tests',name));
if(!files.length)throw new Error('No browser specs found');
const batches=Math.ceil(files.length/2);
const first=Number(process.env.OZZYL_E2E_START_BATCH??1);
const last=Number(process.env.OZZYL_E2E_END_BATCH??batches);
if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last>Math.ceil(files.length/2)||first>last)
  throw new Error('Invalid requested isolated browser batch bounds');
let total=0;
for(let i=(first-1)*2;i<Math.min(files.length,last*2);i+=2){
  const group=files.slice(i,i+2);
  const apiPort=await availableLocalPort();
  const webPort=await availableLocalPort();
  if(apiPort===webPort)throw new Error('Cannot reserve distinct QA ports');
  const env={...process.env,API_PORT:String(apiPort),WEB_PORT:String(webPort),APP_ORIGIN:'http://127.0.0.1:'+webPort,OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort),OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort};
  console.log('\n=== Isolated E2E batch '+(Math.floor(i/2)+1)+': '+group.join(', ')+', ports '+apiPort+'/'+webPort+' ===');
  // Separate trace folders prevent concurrent QA runs from deleting each other's recordings.
  const output=join('test-results','e2e-'+process.pid+'-batch-'+(Math.floor(i/2)+1));
  const result=spawnSync(process.execPath,['node_modules/@playwright/test/cli.js','test',...group,'--output',output],{stdio:'inherit',env});
  if(result.error)throw result.error;
  if(result.status!==0)process.exit(result.status??1);
  total+=group.length;
}
console.log('\nCompleted '+total+' browser spec files in isolated rate-limit-safe batches.');
