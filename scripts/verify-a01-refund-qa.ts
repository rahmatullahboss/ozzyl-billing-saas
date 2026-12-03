/** Agent 01 only: disposable localhost PostgreSQL; no shared/dev/live mutations. */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readdirSync} from 'node:fs';
import {Client} from 'pg';
import {config} from '../src/config.js';
if(process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS)
  throw Error('REFUSE: A01 QA requires the approved local non-CI host');
const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
if(config.production||process.env.NODE_ENV==='production'||
  app.hostname!=='127.0.0.1'||owner.hostname!=='127.0.0.1'||
  app.port!=='55492'||owner.port!=='55492'||
  app.username!=='ozzyl_app'||owner.username!=='ozzyl_owner'||
  app.pathname!=='/ozzyl_billing'||owner.pathname!=='/ozzyl_billing')
  throw Error('REFUSE: A01 QA only runs on the approved localhost QA roles');
const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const tag=randomBytes(8).toString('hex');
const login='ozzyl_refund_qa_'+tag;
const password=randomBytes(32).toString('hex');
const authControlLogin='ozzyl_authcontrol_qa_'+tag;
const authSessionLogin='ozzyl_authsession_qa_'+tag;
const authControlPassword=randomBytes(32).toString('hex');
const authSessionPassword=randomBytes(32).toString('hex');
const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
const appUrl=new URL(app);appUrl.pathname='/'+name;
const ownerUrl=new URL(owner);ownerUrl.pathname='/'+name;
const executorUrl=new URL(appUrl);executorUrl.username=login;executorUrl.password=password;
const authControlUrl=new URL(appUrl);authControlUrl.username=authControlLogin;authControlUrl.password=authControlPassword;
const authSessionUrl=new URL(appUrl);authSessionUrl.username=authSessionLogin;authSessionUrl.password=authSessionPassword;
const env={...process.env,NODE_ENV:'test',DATABASE_URL:appUrl.toString(),
  DATABASE_OWNER_URL:ownerUrl.toString(),DATABASE_APP_PASSWORD:config.appPassword,
  CASH_REFUND_DATABASE_URL:executorUrl.toString(),
  AUTH_CONTROL_DATABASE_URL:authControlUrl.toString(),
  AUTH_SESSION_DATABASE_URL:authSessionUrl.toString(),
  OZZYL_REFUND_PG_TESTS:'1',OZZYL_INTEGRATION_QA:'1',OZZYL_R09_INTEGRATION:'1',ORDER_AGENT01_QA_PORT:'55492'};
const admin=new Client({connectionString:adminUrl.toString()});
const fullSuite=process.env.A01_FULL_SUITE==='1';
const tests=fullSuite ? readdirSync('tests').filter(x=>x.endsWith('.test.ts')).sort().map(x=>'tests/'+x)
  : ['tests/order-full-return-api.test.ts','tests/order-partial-return-api.test.ts','tests/order-return-api.test.ts','tests/order-return-guards.test.ts'];
await admin.connect();
let created=false,createdLogin=false,createdControlLogin=false,createdSessionLogin=false;
try{
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  const commands=[
    ['npm','run','db:migrate'],
    ['npm','run','db:migrate'],
    ['npx','tsx','--test','--test-concurrency=1',...tests],
    ...(fullSuite?[['npx','tsx','scripts/verify-retail-restore.ts']]:[])
  ];
  for(const [index,command] of commands.entries()){
    const r=spawnSync(command[0],command.slice(1),{
      env,cwd:process.cwd(),stdio:'inherit',timeout:fullSuite?900000:90000});
    if(r.error)throw r.error;
    if(r.status!==0)throw Error('A01 disposable QA failed: '+command.join(' '));
    if(index===0){
      await admin.query("CREATE ROLE \""+login+"\" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS PASSWORD '"+password+"'");
      createdLogin=true;
      await admin.query('GRANT ozzyl_cash_refund_executor TO "'+login+'"');
      await admin.query("CREATE ROLE \""+authControlLogin+"\" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '"+authControlPassword+"'");
      createdControlLogin=true;
      await admin.query('GRANT ozzyl_auth_control_writer TO "'+authControlLogin+'" WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
      await admin.query("CREATE ROLE \""+authSessionLogin+"\" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '"+authSessionPassword+"'");
      createdSessionLogin=true;
      await admin.query('GRANT ozzyl_auth_session_writer TO "'+authSessionLogin+'" WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
    }
  }
  process.stdout.write(fullSuite?'A01 FULL SERIAL DISPOSABLE QA PASS\n':'A01 REFUND DISPOSABLE QA PASS\n');
}finally{
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  if(createdLogin)await admin.query('DROP ROLE "'+login+'"');
  if(createdControlLogin)await admin.query('DROP ROLE "'+authControlLogin+'"');
  if(createdSessionLogin)await admin.query('DROP ROLE "'+authSessionLogin+'"');
  await admin.end();
}
