/**
 * Agent 05 scoped, disposable PG18 acceptance.
 * No shared local DB and no production databases are ever modified.
 * Keeps each Fastify integration file in an isolated Node process to prevent
 * one test closing a shared pg pool before another test completes.
 */
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {Client} from 'pg';
import {config} from '../src/config.js';

const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
const valid=(url:URL,role:string)=>
  url.hostname==='127.0.0.1' && url.port==='55492' &&
  url.username===role && url.pathname==='/ozzyl_billing';
if(config.production || process.env.NODE_ENV==='production' ||
  !valid(app,'ozzyl_app') || !valid(owner,'ozzyl_owner'))
  throw Error('REFUSED: expected isolated localhost PG18 QA instance, port 55492');

const dbName='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const db=(url:URL,name:string)=>{const copy=new URL(url);copy.pathname='/'+name;return copy.toString();};
const admin=new Client({connectionString:db(owner,'postgres')});
const env={...process.env,NODE_ENV:'test',DATABASE_URL:db(app,dbName),
  DATABASE_OWNER_URL:db(owner,dbName),DATABASE_APP_PASSWORD:config.appPassword,
  OZZYL_INTEGRATION_QA:'1',OZZYL_R09_INTEGRATION:'1',AGENT05_G02_CROSS_PG:'1',
  ORDER_AGENT01_QA_PORT:'55492'};
const files=process.env.OZZYL_A00_G02_ONLY_QA==='YES'
  ? ['tests/agent05-g02-pack-order-return-pg.test.ts'] : [
  'tests/supplier-purchase-api.test.ts',
  'tests/catalog-import-api.test.ts',
  'tests/supplier-paid-return-api.test.ts',
  'tests/purchase-pack-conversion.test.ts',
  'tests/purchase-receiving-quantity.test.ts',
  'tests/stock-cycle-count.test.ts',
  'tests/product-variant-contract.test.ts',
  'tests/agent05-g02-pack-order-return-pg.test.ts'
];
function run(args:string[],timeout=85_000){
  const result=spawnSync(args[0],args.slice(1),{env,cwd:process.cwd(),
    encoding:'utf8',timeout,maxBuffer:16*1024*1024});
  const output=(result.stdout??'')+'\n'+(result.stderr??'');
  const summary=output.split('\n').filter(line=>
    /^# (tests|pass|fail|skipped) |^Applied |^Migration |^LOCAL/.test(line));
  process.stdout.write('[agent05] '+args.join(' ')+'\n'+summary.slice(-12).join('\n')+'\n');
  if(result.error||result.status!==0){
    process.stderr.write(output.slice(-11000)+'\n');
    throw Error('Agent05 PG QA failed: '+args.join(' ')+' '+String(result.error??result.status));
  }
}
await admin.connect();
let created=false;
try{
  await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
  run(['npm','run','db:migrate'],45_000);
  run(['npm','run','db:migrate'],45_000);
  for(const file of files)run(['node','--import','tsx','--test',file]);
  process.stdout.write('[agent05] PG18 PASS; '+files.length+' focused suites, two migrations, ephemeral '+dbName+'\n');
}finally{
  if(created)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');
  await admin.end();
}
