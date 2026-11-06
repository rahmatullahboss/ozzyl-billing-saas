import {spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {config} from '../src/config.js';
const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
const database='ozzyl_billing_print_qa_20261106';
if(process.env.NODE_ENV==='production'||owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
  owner.port!=='55492'||app.port!=='55492'||
  owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app')
 throw Error('Not an isolated local PostgreSQL QA context');
owner.pathname='/'+database;app.pathname='/'+database;
function port(){return new Promise((resolve,reject)=>{
 const s=createServer();s.on('error',reject);
 s.listen(0,'127.0.0.1',()=>{const p=s.address()?.port;s.close(err=>err?reject(err):resolve(p));});
});}
const apiPort=await port(),webPort=await port();
const env={...process.env,DATABASE_URL:app.toString(),DATABASE_OWNER_URL:owner.toString(),ENABLE_LOCAL_SIGNUP:'true',
  NODE_ENV:'test',API_PORT:String(apiPort),WEB_PORT:String(webPort),APP_ORIGIN:'http://127.0.0.1:'+webPort,
  OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort),OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort};
const suites=process.argv.slice(2);
if(suites.length===0)suites.push('browser-tests/invoice-studio.spec.ts','browser-tests/catalog-print.spec.ts');
console.log('Isolated PostgreSQL browser QA',database,'ports',apiPort,webPort,'specs',suites);
const result=spawnSync(process.execPath,['node_modules/@playwright/test/cli.js','test',...suites],{env,stdio:'inherit'});
if(result.error)throw result.error;
process.exitCode=result.status??1;
