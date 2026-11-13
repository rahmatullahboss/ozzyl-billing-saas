/** G08 isolated Chromium + PostgreSQL18. NEVER production. */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {Client} from 'pg';
import {config} from '../src/config.js';

const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
const safe=(url:URL,role:string)=>url.hostname==='127.0.0.1'&&url.port==='55492'
  &&url.username===role&&url.pathname==='/ozzyl_billing';
if(config.production||process.env.NODE_ENV==='production'||!safe(app,'ozzyl_app')||!safe(owner,'ozzyl_owner'))
  throw Error('G08 browser QA requires dedicated loopback PostgreSQL18');
const dbName='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const uri=(u:URL,name:string)=>{const x=new URL(u);x.pathname='/'+name;return x.toString();};
async function port():Promise<number>{
  return new Promise((resolve,reject)=>{
    const server=createServer();
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const address=server.address(),p=typeof address==='object'&&address?address.port:null;
      server.close(err=>err?reject(err):p?resolve(p):reject(Error('No port')));
    });
  });
}
const admin=new Client({connectionString:uri(owner,'postgres')});
const db=new Client({connectionString:uri(owner,dbName)});
await admin.connect();let created=false,connected=false;
try{
  await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
  const [apiPort,webPort]=await Promise.all([port(),port()]);
  const env={...process.env,NODE_ENV:'test',DATABASE_URL:uri(app,dbName),
    DATABASE_OWNER_URL:uri(owner,dbName),DATABASE_APP_PASSWORD:config.appPassword,
    API_PORT:String(apiPort),WEB_PORT:String(webPort),
    APP_ORIGIN:'http://127.0.0.1:'+webPort,
    OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort,
    OZZYL_INTEGRATION_QA:'1',
    ENABLE_G08_PRODUCT_VARIANTS:'true',VITE_ENABLE_G08_PRODUCT_VARIANTS:'true'};
  function run(command:string,args:string[],timeout=45_000){
    const r=spawnSync(command,args,{cwd:process.cwd(),env,encoding:'utf8',
      timeout,maxBuffer:16*1024*1024});
    const out=(r.stdout??'')+'\n'+(r.stderr??'');
    console.log('[G08 Browser QA] '+command+' '+args.join(' ')+'\n'+out.slice(-12500));
    if(r.error||r.status!==0)throw Error('G08 browser command failed '+String(r.error??r.status));
  }
  run('npm',['run','db:migrate']);
  run('npm',['run','db:migrate']);
  await db.connect();connected=true;
  const sql=await readFile(new URL('../docs/agent05-candidates/g08_product_variants_unnumbered.sql',import.meta.url),'utf8');
  await db.query('BEGIN');
  try{await db.query(sql);await db.query('COMMIT');}
  catch(e){await db.query('ROLLBACK');throw e;}
  run(process.execPath,['node_modules/@playwright/test/cli.js','test',
    'browser-tests/product-variant-manager.spec.ts',
    'browser-tests/product-variant-pagination.spec.ts',
    '--output','test-results/agent05-g08-'+dbName],120_000);
  console.log('[G08 Browser QA] PASS isolated Chromium and PG18, no canonical migration or production write');
}finally{
  if(connected)await db.end();
  if(created)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');
  await admin.end();
}
