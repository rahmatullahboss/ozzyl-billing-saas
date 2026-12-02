/**
 * Playwright browser suites create synthetic stores. The real signup endpoint is
 * limited to 6 registrations/IP/hour; do not disable or weaken that security policy
 * to make QA pass. Each Playwright invocation starts a fresh isolated Fastify test
 * process with its own in-memory rate-limit counter.
 *
 * Discover every spec. Harness-based specs must use their dedicated config so Vite
 * serves the repository-root browser-tests fixtures; ordinary app specs use the
 * default web-root config in batches of at most two files.
 */
import {readFileSync,readdirSync} from 'node:fs';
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

const browserDir=new URL('../browser-tests/',import.meta.url);
const specNames=readdirSync(browserDir).filter(name=>name.endsWith('.spec.ts')).sort();
if(!specNames.length)throw new Error('No browser specs found');
const specSet=new Set(specNames);
const configNames=readdirSync(browserDir).filter(name=>name.endsWith('.config.ts')).sort();
const configForSpec=new Map();

for(const configName of configNames){
  const source=readFileSync(new URL(configName,browserDir),'utf8');
  const testMatch=source.match(/testMatch\s*:\s*(\[[\s\S]*?\]|['"][^'"]*['"])/);
  let matches=testMatch
    ? [...testMatch[1].matchAll(/['"]([^'"]+\.spec\.ts)['"]/g)].map(match=>match[1].split(/[\\/]/).pop())
    : [];
  if(!matches.length){
    const base=configName.replace(/(?:\.playwright)?\.config\.ts$/,'');
    const candidate=base+'.spec.ts';
    if(specSet.has(candidate))matches=[candidate];
  }
  for(const specName of new Set(matches.filter(name=>specSet.has(name)))){
    if(configForSpec.has(specName))
      throw new Error('Browser spec '+specName+' is assigned to both '+configForSpec.get(specName)+' and '+configName);
    configForSpec.set(specName,configName);
  }
}

const groups=[];
const configured=specNames.filter(name=>configForSpec.has(name));
for(const specName of configured){
  groups.push({
    config:join('browser-tests',configForSpec.get(specName)),
    files:[join('browser-tests',specName)],
    label:specName+' ['+configForSpec.get(specName)+']',
  });
}
const ordinary=specNames.filter(name=>!configForSpec.has(name)).map(name=>join('browser-tests',name));
for(let i=0;i<ordinary.length;i+=2){
  groups.push({config:null,files:ordinary.slice(i,i+2),label:ordinary.slice(i,i+2).join(', ')});
}

const batches=groups.length;
const first=Number(process.env.OZZYL_E2E_START_BATCH??1);
const last=Number(process.env.OZZYL_E2E_END_BATCH??batches);
if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last>batches||first>last)
  throw new Error('Invalid requested isolated browser batch bounds');
if(process.env.OZZYL_E2E_REQUIRE_FULL==='1'&&(first!==1||last!==batches))
  throw new Error('Full browser acceptance requires every isolated batch: expected 1/'+batches+' through '+batches+'/'+batches+', received '+first+' through '+last);
console.log('Discovered '+specNames.length+' browser specs: '+configured.length+' use dedicated harness configs; '+ordinary.length+' use the default app config. Running '+batches+' isolated batches.');

let total=0;
for(let index=first-1;index<last;index++){
  const group=groups[index];
  let env={...process.env};
  const args=[join('node_modules/@playwright/test/cli.js'),'test'];
  let mode='dedicated config '+group.config;
  if(group.config){
    const configName=group.config.split('/').pop();
    const configSource=readFileSync(new URL(configName,browserDir),'utf8');
    if(configSource.includes('process.env.WEB_PORT')){
      const apiPort=await availableLocalPort();
      const webPort=await availableLocalPort();
      if(apiPort===webPort)throw new Error('Cannot reserve distinct dedicated QA ports');
      env={...env,API_PORT:String(apiPort),WEB_PORT:String(webPort),APP_ORIGIN:'http://127.0.0.1:'+webPort,OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort),OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort};
      mode+=' dynamic API/web ports '+apiPort+'/'+webPort;
    }
    args.push('--config',group.config,...group.files);
  }else{
    const apiPort=await availableLocalPort();
    const webPort=await availableLocalPort();
    if(apiPort===webPort)throw new Error('Cannot reserve distinct QA ports');
    env={...env,API_PORT:String(apiPort),WEB_PORT:String(webPort),APP_ORIGIN:'http://127.0.0.1:'+webPort,OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort),OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort};
    mode='default app config ports '+apiPort+'/'+webPort;
    args.push(...group.files);
  }
  // G07 is likewise disabled in deployed applications unless explicitly enabled.
  // Enable it only in its isolated stock browser group.
  if(group.files.some(file=>/stock-cycle-count\.spec\.ts$/.test(file))){
    const safe=(value,role)=>{
      const url=new URL(value);
      return url.hostname==='127.0.0.1'&&url.port==='55492'&&url.username===role&&/^\/ozzyl_r08_qa_[a-f0-9]{16}$/.test(url.pathname);
    };
    if(env.NODE_ENV!=='test'||!safe(env.DATABASE_URL,'ozzyl_app')||!safe(env.DATABASE_OWNER_URL,'ozzyl_owner'))
      throw new Error('G07 feature-enabled browser QA requires disposable localhost PostgreSQL');
    env={...env,ENABLE_G07_CYCLE_COUNT:'true',VITE_ENABLE_G07_CYCLE_COUNT:'true'};
    mode+='; isolated G07 feature flags enabled';
  }
  // G08's registered schema is installed in disposable QA; its UI and API
  // remain default-OFF in all other groups and in deployed applications.
  if(group.files.some(file=>/product-variant-(manager|pagination)\.spec\.ts$/.test(file))){
    if(!group.files.every(file=>/product-variant-(manager|pagination)\.spec\.ts$/.test(file)))
      throw new Error('G08 must run in an isolated browser group');
    const safe=(value,role)=>{
      const url=new URL(value);
      return url.hostname==='127.0.0.1'&&url.port==='55492'&&url.username===role&&/^\/ozzyl_r08_qa_[a-f0-9]{16}$/.test(url.pathname);
    };
    if(env.NODE_ENV!=='test'||!safe(env.DATABASE_URL,'ozzyl_app')||!safe(env.DATABASE_OWNER_URL,'ozzyl_owner'))
      throw new Error('G08 feature-enabled browser QA requires disposable localhost PostgreSQL');
    env={...env,ENABLE_G08_PRODUCT_VARIANTS:'true',VITE_ENABLE_G08_PRODUCT_VARIANTS:'true'};
    mode+='; isolated G08 feature flags enabled';
  }
  console.log('\n=== Isolated E2E batch '+(index+1)+'/'+batches+': '+group.label+'; '+mode+' ===');
  // Separate trace folders prevent concurrent QA runs from deleting each other's recordings.
  const output=join('test-results','e2e-'+process.pid+'-batch-'+(index+1));
  args.push('--output',output);
  const result=spawnSync(process.execPath,args,{stdio:'inherit',env});
  if(result.error)throw result.error;
  if(result.status!==0)process.exit(result.status??1);
  total+=group.files.length;
}
console.log('\nCompleted '+total+' browser spec files in isolated rate-limit-safe batches.');
