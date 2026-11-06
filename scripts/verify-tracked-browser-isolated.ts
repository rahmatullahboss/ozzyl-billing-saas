/** Purpose-built fresh-postgres Chrome test for tracked-order UX.
 * Avoids stale shared QA database and doesn't run unrelated unit suites.
 * Never connects to a live/remote PostgreSQL host. Deletes its own DB.
 */
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import pg from 'pg';
import {config} from '../src/config.js';
async function freePort():Promise<number>{
  const server=createServer();
  return new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const address=server.address();
      if(!address||typeof address==='string')return reject(Error('No local port'));
      server.close(()=>resolve(address.port));
    });
  });
}
const appBase=new URL(config.databaseUrl),ownerBase=new URL(config.ownerUrl);
if(config.production||process.env.NODE_ENV==='production'||
  appBase.hostname!=='127.0.0.1'||ownerBase.hostname!=='127.0.0.1'||
  appBase.port!=='55492'||ownerBase.port!=='55492'||
  appBase.pathname!=='/ozzyl_billing'||ownerBase.pathname!=='/ozzyl_billing'||
  appBase.username!=='ozzyl_app'||ownerBase.username!=='ozzyl_owner')
  throw Error('REFUSE: only localhost disposable QA is allowed');
const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const app=new URL(appBase),owner=new URL(ownerBase),adminUrl=new URL(ownerBase);
app.pathname='/'+name;owner.pathname='/'+name;adminUrl.pathname='/postgres';
const admin=new pg.Client({connectionString:adminUrl.toString()});
await admin.connect();let created=false;
try{
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  const apiPort=await freePort(),webPort=await freePort();
  if(apiPort===webPort)throw Error('Port collision');
  const env={...process.env,NODE_ENV:'test',
    DATABASE_URL:app.toString(),DATABASE_OWNER_URL:owner.toString(),
    DATABASE_APP_PASSWORD:config.appPassword,ORDER_AGENT01_QA_PORT:'55492',
    OZZYL_INTEGRATION_QA:'1',API_PORT:String(apiPort),WEB_PORT:String(webPort),
    APP_ORIGIN:'http://127.0.0.1:'+webPort};
  const tasks=[
    ['npm',['run','db:migrate'],60000],
    ['npx',['playwright','test','browser-tests/tracked-orders-flow.spec.ts',
      'browser-tests/tracked-orders-print-default.spec.ts',
      'browser-tests/tracked-orders-role-qa.spec.ts',
      'browser-tests/tracked-orders-qa.spec.ts'],115000]
  ] as const;
  for(const [bin,args,timeout] of tasks){
    const result=spawnSync(bin,[...args],{cwd:process.cwd(),env,encoding:'utf8',timeout,maxBuffer:6*1024*1024});
    process.stdout.write('\n'+args.join(' ')+'\n'+String(result.stdout).slice(-6500)+'\n');
    if(result.status!==0||result.error)throw Error(bin+' fresh QA failed: '+String(result.error??result.stderr).slice(-950));
  }
  console.log(JSON.stringify({status:'PASS',freshDisposablePG:true,trackedBrowser:true,productionMutated:false}));
}finally{
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)').catch(console.error);
  await admin.end();
}
