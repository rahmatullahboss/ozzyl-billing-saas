/** G08 isolated Chromium + PostgreSQL18. NEVER production. */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {Client} from 'pg';
import {config} from '../src/config.js';

const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
const dedicated=process.env.AGENT05_DISPOSABLE_PG18==='YES';
const qaPort=dedicated?'55498':'55492';
if(dedicated){
  // A clean cluster is required for globally isolated security roles in SQL221.
  const inspect=spawnSync('docker',['inspect','--format',
    '{{.Config.Image}}|{{index .Config.Labels "com.ozzyl.disposable-qa"}}|{{json .HostConfig.PortBindings}}',
    'ozzyl-ops07-g07g08-pg18-qa'],{encoding:'utf8',timeout:10_000});
  const facts=(inspect.stdout??'').trim().split('|');
  if(inspect.status!==0||facts.length!==3||facts[0]!=='postgres:18-alpine'||
    facts[1]!=='ops07-g07g08'||
    !facts[2].includes('"HostIp":"127.0.0.1","HostPort":"55498"'))
    throw Error('G07+G08 browser QA requires exact owned Docker loopback instance');
}
const safe=(url:URL,role:string)=>url.hostname==='127.0.0.1'&&url.port===qaPort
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
    OZZYL_G07_PILOT_SHOPS:'*',OZZYL_G08_PILOT_SHOPS:'*',
    ENABLE_G08_PRODUCT_VARIANTS:'true',VITE_ENABLE_G08_PRODUCT_VARIANTS:'true',
    ...(dedicated?{ENABLE_G07_CYCLE_COUNT:'true',VITE_ENABLE_G07_CYCLE_COUNT:'true'}:{})};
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
  const installed=await db.query(
    "SELECT filename FROM schema_migrations WHERE filename IN ('068_g07_cycle_count.sql','069_g08_product_variants.sql') ORDER BY filename");
  if(dedicated && installed.rows.map(r=>r.filename).join(',')!=='068_g07_cycle_count.sql,069_g08_product_variants.sql')
    throw Error('G07_G08_BROWSER_MIGRATIONS_MISSING');
  if(installed.rows.some(r=>r.filename==='069_g08_product_variants.sql')===false)throw Error('G08_A00_REGISTERED_MIGRATION_NOT_INSTALLED');
  run(process.execPath,['node_modules/@playwright/test/cli.js','test',
    'browser-tests/product-variant-manager.spec.ts',
    'browser-tests/product-variant-pagination.spec.ts',
    ...(dedicated?['browser-tests/stock-cycle-count.spec.ts',
      'browser-tests/inventory-pilot-ui-visibility.spec.ts']:[]),
    '--output','test-results/agent05-g08-'+dbName],120_000);
  console.log('[G08 Browser QA] PASS isolated Chromium and PG18; registered 069 applied only in disposable QA, no production write');
}finally{
  if(connected)await db.end();
  if(created)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');
  await admin.end();
}
