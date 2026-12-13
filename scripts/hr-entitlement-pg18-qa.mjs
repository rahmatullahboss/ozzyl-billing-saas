import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','HR_ENTITLEMENT_DATABASE_URL','HR_ROSTER_DATABASE_URL','HR_LEAVE_DECISION_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='hr-entitlement-'+randomBytes(4).toString('hex'),db='hrentitlementqa';
const password=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex');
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
 const migration='319_hr_leave_entitlement.sql';
 const source=readFileSync(new URL('../sql/'+migration,import.meta.url),'utf8');
 assert.equal((await client.query('SELECT checksum FROM schema_migrations WHERE filename=$1',[migration])).rows[0]?.checksum,createHash('sha256').update(source).digest('hex'));
 await migrate();
 // The production candidate must deny the generic app SQL role INSERT.
 const grants=(await client.query("SELECT has_table_privilege('ozzyl_app','public.hr_leave_entitlement_revisions','SELECT') AS can_read, has_table_privilege('ozzyl_app','public.hr_leave_entitlement_revisions','INSERT') AS can_insert")).rows[0];
 assert.equal(grants.can_read,true);
 assert.equal(grants.can_insert,false);
 // Test the actual independent writer; never grant generic app INSERT.
 const writerPassword=randomBytes(24).toString('hex');
 await client.query("CREATE ROLE hr_entitlement_qa_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+writerPassword+"'");
 await client.query('GRANT ozzyl_hr_entitlement_writer TO hr_entitlement_qa_login WITH INHERIT TRUE, SET FALSE');
 process.env.HR_ENTITLEMENT_DATABASE_URL='postgres://hr_entitlement_qa_login:'+writerPassword+'@127.0.0.1:'+port+'/'+db;
 process.env.HR_ENTITLEMENT_LOCAL_QA='YES';
 const {closeHrEntitlementWriterForLocalQa}=await import('../src/hr/entitlement-writer.ts');
 const {pool}=await import('../src/db.ts');
 const {createHrEmployee}=await import('../src/hr/employee-repository.ts');

 const shop='44444444-4444-4444-8444-444444444444', other='55555555-5555-4555-8555-555555555555', owner='11111111-1111-4111-8111-111111111111';
 await client.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'o@example.com','O','x',now())`,[owner]);
 await client.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'s1','S1',$2,now()+interval '30 days'),($3,'s2','S2',$2,now()+interval '30 days')`,[shop,owner,other]);
 await client.query(`INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)`,[shop,owner]);
 const token='r'.repeat(64),hash=createHash('sha256').update(token).digest('hex');
 await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash,owner]);
 const actor={shopId:shop,id:owner,role:'OWNER',active:true,sessionTokenHash:hash};
 const emp=await createHrEmployee(actor,{shopId:shop,name:'Rahim',phone:'+8801711000000',roleTitle:'Cashier',department:'Sales',joinDate:'2026-12-01',status:'active'});

 const {buildApp}=await import('../src/app.ts');
 const app=await buildApp();
 try{
  const url='/api/shops/'+shop+'/hr/leave-entitlement';
  const headers={cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'};
  const query='?employeeId='+emp.id+'&year=2026';
  const read=async(q=query)=>app.inject({method:'GET',url:url+q,headers});
  const put=payload=>app.inject({method:'PUT',url,headers,payload});
  const count=(b,type)=>b.balances.find(x=>x.type===type);
  assert.equal((await app.inject({method:'GET',url:url+query})).statusCode,401);
  assert.equal((await app.inject({method:'GET',url:'/api/shops/'+other+'/hr/leave-entitlement'+query,headers})).statusCode,403);
  const salaryUrl='/api/shops/'+shop+'/hr/employees/'+emp.id;
  const salary=payload=>app.inject({method:'PATCH',url:salaryUrl,headers,payload});
  const configured=await salary({baseSalaryMinor:2500000,expectedBaseSalaryMinor:null});
  assert.equal(configured.statusCode,200,configured.body);assert.equal(configured.json().baseSalaryMinor,2500000);
  assert.equal((await salary({baseSalaryMinor:3000000,expectedBaseSalaryMinor:null})).statusCode,409);
  assert.equal((await salary({baseSalaryMinor:0,expectedBaseSalaryMinor:2500000})).json().baseSalaryMinor,0);
  const cleared=await salary({baseSalaryMinor:null,expectedBaseSalaryMinor:0});
  assert.equal(cleared.statusCode,200);assert.equal(cleared.json().baseSalaryMinor,undefined);
  assert.equal((await salary({expectedBaseSalaryMinor:null})).statusCode,422);
  console.log('HR_SALARY_CAS_PASS');
  const empty=await read();assert.equal(empty.statusCode,200,empty.body);assert.equal(empty.json().policy,null);assert.equal(count(empty.json(),'CASUAL').remaining,null);
  // Synthetic historical fixtures, in disposable database ONLY.
  const seed=await client.query("INSERT INTO public.hr_leave_requests(shop_id,employee_id,from_date,to_date,leave_type,status) VALUES($1,$2,'2026-12-30','2027-01-02','CASUAL','PENDING'),($1,$2,'2026-12-15','2026-12-17','SICK','PENDING') RETURNING id",[shop,emp.id]);
  await client.query("UPDATE public.hr_leave_requests SET status='APPROVED',decided_by=$1,decided_at=now() WHERE id=ANY($2::uuid[])",[owner,seed.rows.map(x=>x.id)]);
  await client.query("INSERT INTO public.hr_leave_requests(shop_id,employee_id,from_date,to_date,leave_type,status) SELECT $1,$2,'2026-12-18','2026-12-18','OTHER','PENDING' FROM generate_series(1,501)",[shop,emp.id]);
  const quotas={CASUAL:10,SICK:1,UNPAID:null,OTHER:0};
  const payload={employeeId:emp.id,year:2026,expectedRevision:0,requestId:randomUUID(),quotas,reason:'Annual quota'};
  const saved=await put(payload);assert.equal(saved.statusCode,200,saved.body);
  assert.deepEqual((await put(payload)).json(),saved.json());
  assert.equal((await put({...payload,reason:'Different'})).statusCode,409);
  assert.equal((await put({...payload,requestId:randomUUID()})).statusCode,409);
  const b=await read();assert.equal(b.statusCode,200,b.body);assert.equal(b.json().policy.revision,1);
  assert.deepEqual(count(b.json(),'CASUAL'),{type:'CASUAL',entitlement:10,used:2,remaining:8});
  assert.deepEqual(count(b.json(),'SICK'),{type:'SICK',entitlement:1,used:3,remaining:-2});
  assert.equal(count(b.json(),'UNPAID').remaining,null);assert.equal(count(b.json(),'OTHER').remaining,0);
  assert.equal(b.json().pendingRequestCount,501);
  const nextYear=await read('?employeeId='+emp.id+'&year=2027');assert.equal(nextYear.statusCode,200);assert.equal(count(nextYear.json(),'CASUAL').used,2);assert.equal(count(nextYear.json(),'CASUAL').remaining,null);
  const next={...payload,expectedRevision:1,requestId:randomUUID(),quotas:{...quotas,CASUAL:12}};
  const concurrent=await Promise.all([put(next),put({...next,requestId:randomUUID()})]);
  assert.deepEqual(concurrent.map(x=>x.statusCode).sort(),[200,409]);
  assert.equal((await read()).json().policy.revision,2);
  assert.equal((await put({...payload,year:2025,requestId:randomUUID()})).statusCode,409);
  assert.equal((await put({...payload,quotas:{...quotas,CASUAL:366},requestId:randomUUID()})).statusCode,422);
  await client.query('GRANT ozzyl_hr_roster_writer TO hr_entitlement_qa_login');
  try{assert.equal((await put({...next,expectedRevision:2,requestId:randomUUID()})).statusCode,503);}
  finally{await client.query('REVOKE ozzyl_hr_roster_writer FROM hr_entitlement_qa_login');}
  await client.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]);
  assert.equal((await read()).statusCode,403);
  assert.equal((await put({...next,expectedRevision:2,requestId:randomUUID()})).statusCode,403);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM public.hr_leave_entitlement_revisions WHERE shop_id=$1',[shop])).rows[0].n,2);
  console.log('HR_ENTITLEMENT_HTTP_PG18_PASS',{revision:2,pendingBeyondCap:501,crossYearDays:2,negativeBalance:-2});
 }finally{await app.close();await closeHrEntitlementWriterForLocalQa();await pool.end();}
}finally{
 if(client)await client.end().catch(()=>{});
 if(started)try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}
}
