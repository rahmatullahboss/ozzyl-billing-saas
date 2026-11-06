/** Dedicated R02/R06/R09 QA on disposable localhost PostgreSQL only.
 * Does not modify shared development DB or live data.
 */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import {config} from '../src/config.js';

const appBase=new URL(config.databaseUrl),ownerBase=new URL(config.ownerUrl);
if(config.production||process.env.NODE_ENV==='production'||
  appBase.hostname!=='127.0.0.1'||ownerBase.hostname!=='127.0.0.1'||
  appBase.port!=='55492'||ownerBase.port!=='55492'||
  appBase.username!=='ozzyl_app'||ownerBase.username!=='ozzyl_owner'||
  appBase.pathname!=='/ozzyl_billing'||ownerBase.pathname!=='/ozzyl_billing')
  throw Error('REFUSE: only the preapproved disposable local PostgreSQL service is eligible');

function withDb(url,name){const u=new URL(url);u.pathname='/'+name;return u.toString();}
function execute(label,env,filename){
  const r=spawnSync('npx',['tsx','--test',filename],{
    cwd:process.cwd(),env:{...process.env,NODE_ENV:'test',...env},encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024
  });
  process.stdout.write('\n===== '+label+' =====\n'+(r.stdout??'').slice(-3200)+'\n');
  if(r.status!==0||r.error)throw Error(label+' failed: '+String(r.error??r.stderr).slice(-650));
}
const admin=new pg.Client({connectionString:withDb(ownerBase,'postgres')});
await admin.connect();
const r02Name='ozzyl_r02_qa_'+randomBytes(9).toString('hex');
let created=false;
try{
  await admin.query('CREATE DATABASE "'+r02Name+'"');created=true;
  execute('R02 isolated media',{
    R02_QA_OWNER_URL:withDb(ownerBase,r02Name),
    R02_QA_APP_URL:withDb(appBase,r02Name),
    R02_QA_APP_PASSWORD:config.appPassword,
    DATABASE_OWNER_URL:withDb(ownerBase,r02Name),
    DATABASE_URL:withDb(appBase,r02Name),
    DATABASE_APP_PASSWORD:config.appPassword
  },'tests/retail-media.test.ts');
}finally{
  if(created)await admin.query('DROP DATABASE "'+r02Name+'" WITH (FORCE)');
  await admin.end();
}
execute('R06 isolated audit',{
  R06_REAL_DB:'1',R06_OWNER_URL:config.ownerUrl,R06_APP_URL:config.databaseUrl
},'tests/retail-audit.test.ts');
execute('R09 integrated tax isolated',{
  DATABASE_OWNER_URL:config.ownerUrl,DATABASE_URL:config.databaseUrl
},'tests/retail-tax-posting-integrated.test.ts');
console.log(JSON.stringify({status:'PASS',suites:['R02 media','R06 audit','R09 integrated tax'],
  productionDataModified:false,disposablePgOnly:true}));
