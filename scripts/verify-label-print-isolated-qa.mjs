/**
 * Disposable-only label-print QA. Never migrates the shared local DB.
 * A fresh, randomly named loopback PostgreSQL database is created and dropped.
 */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import pg from 'pg';
import {config} from '../src/config.js';

const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
const isApproved=url=>url.hostname==='127.0.0.1'&&url.port==='55492'&&url.pathname==='/ozzyl_billing';
if(config.production||process.env.NODE_ENV==='production'||!isApproved(owner)||!isApproved(app)||
   owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app'){
  throw Error('REFUSE: requires the exact approved loopback QA service; never production.');
}
const mode=process.argv[2]??'db';
if(!['db','browser'].includes(mode))throw Error('Mode must be db or browser');
const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
function replaceDb(base){const url=new URL(base);url.pathname='/'+name;return url.toString();}
const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:replaceDb(owner),DATABASE_URL:replaceDb(app)};
function command(args,title,extra={}){
  const result=spawnSync(process.execPath,args,{cwd:process.cwd(),env:{...env,...extra},encoding:'utf8',timeout:105000,maxBuffer:8*1024*1024});
  process.stdout.write('\n== '+title+' ==\n'+String(result.stdout??'').slice(-5200)+'\n');
  if(result.status!==0||result.error)throw Error(title+': '+String(result.stderr??result.error??'failed').slice(-1400));
}
function freePort(){return new Promise((resolve,reject)=>{
  const server=createServer();server.once('error',reject);
  server.listen(0,'127.0.0.1',()=>{const address=server.address();server.close(error=>error?reject(error):resolve(address.port));});
});}
const admin=new pg.Client({connectionString:new URL('/postgres',owner).toString()});
await admin.connect();
let created=false;
try{
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  command(['--import','tsx','scripts/qa-schema-preflight.ts'],'Isolated schema and grants');
  if(mode==='db'){
    command(['--import','tsx','--test','tests/api.test.ts'],'Isolated PostgreSQL API');
  }else{
    const apiPort=await freePort(),webPort=await freePort();
    if(apiPort===webPort)throw Error('Could not reserve separate loopback ports');
    command(['node_modules/@playwright/test/cli.js','test','browser-tests/stock-labels.spec.ts','--output','test-results/stock-label-qa-'+process.pid],
      'Isolated stock-label browser', {API_PORT:String(apiPort),WEB_PORT:String(webPort),APP_ORIGIN:'http://127.0.0.1:'+webPort,
        OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort)});
  }
  console.log('ISOLATED_LABEL_QA_PASS mode='+mode);
}finally{
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  await admin.end();
}

