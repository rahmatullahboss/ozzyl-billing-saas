import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','HR_LEAVE_DECISION_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='hr-leave-'+randomBytes(4).toString('hex'),db='hrleaveqa';
const password=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex'),
 writerPassword=randomBytes(24).toString('hex');
const d=args=>execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
let started=false,client;
try{
 d(['run','--rm','-d','--pull=never','--name',tag,'--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+password,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(d(['port',tag,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+password+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<90;i++){const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await sleep(200);}}
 assert.ok(client);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+port+'/'+db,
  DATABASE_APP_PASSWORD:appPassword,DATABASE_APP_POOL_MAX:'2'});
 const {migrate}=await import('../src/migrate.ts');
 await migrate();
 await client.query('CREATE EXTENSION IF NOT EXISTS btree_gist');
 await client.query(readFileSync(new URL('../sql/candidates/hr_leave_approved_exclusion_UNNUMBERED.sql',import.meta.url),'utf8'));
 await client.query(readFileSync(new URL('../sql/candidates/hr_leave_restricted_decision_writer_UNNUMBERED.sql',import.meta.url),'utf8'));
 await client.query("CREATE ROLE hr_leave_qa_writer LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '"+writerPassword+"'");
 await client.query('GRANT ozzyl_hr_leave_decision_writer TO hr_leave_qa_writer WITH INHERIT TRUE');
 process.env.HR_LEAVE_DECISION_DATABASE_URL='postgres://hr_leave_qa_writer:'+writerPassword+
   '@127.0.0.1:'+port+'/'+db;
 process.env.HR_LEAVE_LOCAL_QA='YES';
 const {pool}=await import('../src/db.ts');
 const {closeHrLeaveWriterForLocalQa}=await import('../src/hr/leave-decision-writer.ts');
 const {createHrEmployee}=await import('../src/hr/employee-repository.ts');
 const {createHrLeaveRequest,listHrLeaveRequests,decideHrLeaveRequest}=await import('../src/hr/leave-repository.ts');
 const shop='44444444-4444-4444-8444-444444444444', other='55555555-5555-4555-8555-555555555555', owner='11111111-1111-4111-8111-111111111111';
 await client.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'o@example.com','O','x',now())`,[owner]);
 await client.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'s1','S1',$2,now()+interval '30 days'),($3,'s2','S2',$2,now()+interval '30 days')`,[shop,owner,other]);
 await client.query(`INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)`,[shop,owner]);
 const token='c'.repeat(64);
 const hash=createHash('sha256').update(token).digest('hex');
 await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash,owner]);
 const actor={shopId:shop,id:owner,role:'OWNER',sessionTokenHash:hash};
 const emp=await createHrEmployee(actor,{shopId:shop,name:'Rahim',phone:'+8801711000000',roleTitle:'Cashier',department:'Sales',joinDate:'2026-12-01',status:'active'});
 const leave=await createHrLeaveRequest(actor,{shopId:shop,employeeId:emp.id,fromDate:'2026-12-12',toDate:'2026-12-13',leaveType:'CASUAL',reason:'Family'});
 assert.equal(leave.status,'PENDING');
 const decided=await decideHrLeaveRequest(actor,leave.id,'APPROVED');
 assert.equal(decided.status,'APPROVED');
 const list=await listHrLeaveRequests(shop);
 assert.equal(list.length,1);
 const otherList=await listHrLeaveRequests(other);
 assert.equal(otherList.length,0);
 console.log('HR_LEAVE_PG18_PASS', JSON.stringify({id:leave.id,status:decided.status,count:list.length}));
 await closeHrLeaveWriterForLocalQa();
 await pool.end();
} finally {
 if(client) await client.end().catch(()=>{});
 if(started) try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}
}
