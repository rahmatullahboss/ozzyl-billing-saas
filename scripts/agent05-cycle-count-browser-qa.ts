/** G07 candidate Chromium QA in disposable PG18 only. Never production. */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {Client} from 'pg';
import {config} from '../src/config.js';

const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
const safe=(u:URL,role:string)=>u.hostname==='127.0.0.1'&&u.port==='55492'
  &&u.username===role&&u.pathname==='/ozzyl_billing';
if(config.production||process.env.NODE_ENV==='production'||!safe(app,'ozzyl_app')||!safe(owner,'ozzyl_owner'))
  throw Error('G07 Chromium QA restricted to localhost PG18');
const uri=(base:URL,name:string)=>{const x=new URL(base);x.pathname='/'+name;return x.toString();};
const port=()=>new Promise<number>((resolve,reject)=>{
  const server=createServer();server.once('error',reject);
  server.listen(0,'127.0.0.1',()=>{
    const a=server.address();const p=typeof a==='object'&&a?a.port:null;
    server.close(err=>err?reject(err):p?resolve(p):reject(Error('port allocation failed')));
  });
});
const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const admin=new Client({connectionString:uri(owner,'postgres')});
const db=new Client({connectionString:uri(owner,name)});
await admin.connect();let created=false,connected=false;
try{
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  const [apiPort,webPort]=await Promise.all([port(),port()]);
  const env={...process.env,NODE_ENV:'test',DATABASE_URL:uri(app,name),
    DATABASE_OWNER_URL:uri(owner,name),DATABASE_APP_PASSWORD:config.appPassword,
    API_PORT:String(apiPort),WEB_PORT:String(webPort),
    APP_ORIGIN:'http://127.0.0.1:'+webPort,
    OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort),
    OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort,
    ENABLE_G07_CYCLE_COUNT:'true',VITE_ENABLE_G07_CYCLE_COUNT:'true',
    OZZYL_INTEGRATION_QA:'1'};
  function run(bin:string,args:string[],timeout:number){
    const result=spawnSync(bin,args,{cwd:process.cwd(),env,encoding:'utf8',
      timeout,maxBuffer:16*1024*1024});
    const output=(result.stdout??'')+'\n'+(result.stderr??'');
    console.log('[G07 Browser QA] '+bin+' '+args.join(' ')+'\n'+output.slice(-14000));
    if(result.error||result.status!==0)throw Error('G07 browser QA failure '+String(result.error??result.status));
  }
  run('npm',['run','db:migrate'],45_000);
  run('npm',['run','db:migrate'],45_000);
  await db.connect();connected=true;
  const candidate=await readFile(new URL('../docs/agent05-candidates/g07_cycle_count_unnumbered.sql',import.meta.url),'utf8');
  await db.query('BEGIN');
  try{await db.query(candidate);await db.query('COMMIT');}
  catch(e){await db.query('ROLLBACK');throw e;}
  run(process.execPath,['node_modules/@playwright/test/cli.js','test',
    'browser-tests/stock-cycle-count.spec.ts',
    '--output','test-results/agent05-g07-'+name],105_000);
  console.log('[G07 Browser QA] PASS isolated Chromium/PG18; no production or ledger changes');
}finally{
  if(connected)await db.end();
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  await admin.end();
}
