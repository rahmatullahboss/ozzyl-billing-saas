import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','HR_PAYROLL_DATABASE_URL','HR_ENTITLEMENT_DATABASE_URL','HR_ROSTER_DATABASE_URL','HR_LEAVE_DECISION_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='hr-payroll-batch-'+randomBytes(4).toString('hex'),db='hrpayrollbatchqa';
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
 const migration='320_hr_payroll_register.sql';
 const source=readFileSync(new URL('../sql/'+migration,import.meta.url),'utf8');
 assert.equal((await client.query('SELECT checksum FROM schema_migrations WHERE filename=$1',[migration])).rows[0]?.checksum,createHash('sha256').update(source).digest('hex'));
 await migrate();
 // The production candidate must deny the generic app SQL role INSERT.
 const grants=(await client.query("SELECT has_table_privilege('ozzyl_app','public.hr_payroll_revisions','SELECT') AS can_read, has_table_privilege('ozzyl_app','public.hr_payroll_revisions','INSERT') AS can_insert")).rows[0];
 assert.equal(grants.can_read,true);
 assert.equal(grants.can_insert,false);
 // Test the actual independent writer; never grant generic app INSERT.
 const writerPassword=randomBytes(24).toString('hex');
 await client.query("CREATE ROLE hr_payroll_qa_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+writerPassword+"'");
 await client.query('GRANT ozzyl_hr_payroll_writer TO hr_payroll_qa_login WITH INHERIT TRUE, SET FALSE');
 process.env.HR_PAYROLL_DATABASE_URL='postgres://hr_payroll_qa_login:'+writerPassword+'@127.0.0.1:'+port+'/'+db;
 process.env.HR_PAYROLL_LOCAL_QA='YES';
 const {closeHrPayrollWriterForLocalQa}=await import('../src/hr/payroll-writer.ts');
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

 const {buildApp}=await import('../src/app.ts');const app=await buildApp();
 try{
 const url='/api/shops/'+shop+'/hr/payroll',headers={cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'};
 const query='?employeeId='+emp.id+'&period=2026-12';
 const read=()=>app.inject({method:'GET',url:url+query,headers});
 const save=(payload,approve=false)=>app.inject({method:'PUT',url:url+(approve?'/approve':''),headers,payload});
 assert.equal((await app.inject({method:'GET',url:url+query})).statusCode,401);
 assert.equal((await app.inject({method:'GET',url:'/api/shops/'+other+'/hr/payroll'+query,headers})).statusCode,403);
 assert.equal((await read()).json().record,null);
 const draft={employeeId:emp.id,period:'2026-12',requestId:randomUUID(),expectedRevision:0,baseSalaryMinor:2500000,additionalEarningsMinor:150001,deductionsMinor:50001,reason:'Reviewed monthly amounts'};
 const first=await save(draft);assert.equal(first.statusCode,200,first.body);assert.equal(first.json().netMinor,2600000);assert.equal(first.json().status,'DRAFT');
 assert.deepEqual((await save(draft)).json(),first.json());
 assert.equal((await save({...draft,reason:'changed'})).statusCode,409);
 assert.equal((await save({...draft,requestId:randomUUID()})).statusCode,409);
 assert.equal((await save({...draft,period:'2026-11',requestId:randomUUID()})).statusCode,409);
 assert.equal((await save({...draft,deductionsMinor:3000000,requestId:randomUUID()})).statusCode,422);
 const next={...draft,expectedRevision:1,requestId:randomUUID(),additionalEarningsMinor:200000};
 const race=await Promise.all([save(next),save({...next,requestId:randomUUID()})]);assert.deepEqual(race.map(x=>x.statusCode).sort(),[200,409]);
 const approve={employeeId:emp.id,period:draft.period,expectedRevision:2,requestId:randomUUID(),reason:'Owner reviewed final amounts'};
 // Database trigger must reject fabricated approval amounts even through the dedicated writer.
 const writer=new pg.Client({connectionString:process.env.HR_PAYROLL_DATABASE_URL});await writer.connect();
 try{
 await writer.query('BEGIN');await writer.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 await assert.rejects(writer.query("INSERT INTO public.hr_payroll_revisions(shop_id,employee_id,period,revision,request_id,status,employee_name,base_minor,earnings_minor,deductions_minor,reason,actor_snapshot) VALUES($1,$2,'2026-12-01',3,$3,'APPROVED','Rahim',1,0,0,'bad',$4)",[shop,emp.id,randomUUID(),owner]),e=>e.code==='23514');await writer.query('ROLLBACK');
 }finally{await writer.end();}
 const final=await save(approve,true);assert.equal(final.statusCode,200,final.body);assert.equal(final.json().status,'APPROVED');assert.equal(final.json().netMinor,2649999);assert.equal(final.json().paid,false);assert.equal(final.json().postingAllowed,false);
 assert.deepEqual((await save(approve,true)).json(),final.json());
 assert.equal((await save({...next,expectedRevision:3,requestId:randomUUID()})).statusCode,409);
 assert.equal((await save({...approve,expectedRevision:3,requestId:randomUUID()},true)).statusCode,409);
 await client.query("UPDATE hr_employees SET base_salary_minor=9000000,name='Renamed' WHERE id=$1",[emp.id]);
 assert.deepEqual((await read()).json().record,final.json());

 const month=()=>app.inject({method:'GET',url:url+'/month?period=2026-12',headers});
 const batch=payload=>app.inject({method:'PUT',url:url+'/batch',headers,payload});
 const workers=[];
 for(const [i,name] of ['Batch Alpha','Batch Beta','Batch Gamma'].entries()){
  workers.push(await createHrEmployee(actor,{shopId:shop,name,phone:'+880171100000'+(i+1),roleTitle:'Staff',department:'Sales',joinDate:'2026-12-01',status:'active',baseSalaryMinor:100000+i*10000}));
 }
 const list=await month();assert.equal(list.statusCode,200,list.body);assert.equal(list.json().rows.length,4);assert.equal(list.json().nextEmployeeId,null);
 assert.equal(list.json().rows.find(r=>r.employeeId===emp.id).record.status,'APPROVED');
 for(const w of workers)assert.equal(list.json().rows.find(r=>r.employeeId===w.id).record,null);
 assert.equal((await app.inject({method:'GET',url:url+'/month?period=2026-12'})).statusCode,401);
 assert.equal((await app.inject({method:'GET',url:'/api/shops/'+other+'/hr/payroll/month?period=2026-12',headers})).statusCode,403);
 const ds=workers.map(w=>({...draft,employeeId:w.id,requestId:randomUUID(),baseSalaryMinor:w.baseSalaryMinor,additionalEarningsMinor:0,deductionsMinor:0}));
 const data={mode:'DRAFT',period:draft.period,items:ds};
 assert.equal((await batch({...data,items:[ds[0],ds[0]]})).statusCode,422);
 assert.equal((await batch({...data,items:[ds[0],{...ds[1],period:'2027-01'}]})).statusCode,422);
 // Invalid later employee/revision must roll back all earlier writes.
 const sorted=[...ds].sort((a,b)=>a.employeeId.localeCompare(b.employeeId));
 assert.equal((await batch({...data,items:[sorted[0],{...sorted[1],expectedRevision:1}]})).statusCode,409);
 assert.ok((await month()).json().rows.filter(r=>r.employeeId!==emp.id).every(r=>r.record===null));
 const saved=await batch(data);assert.equal(saved.statusCode,200,saved.body);assert.equal(saved.json().records.length,3);assert.equal(saved.json().replayed,false);
 const replay=await batch(data);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().replayed,true);assert.deepEqual(replay.json().records,saved.json().records);
 assert.equal((await batch({...data,items:[ds[0],{...ds[1],requestId:randomUUID(),expectedRevision:1}]})).statusCode,409);
 const approvalItems=workers.map(w=>({employeeId:w.id,period:'2026-12',expectedRevision:1,requestId:randomUUID(),reason:'Reviewed batch approval'}));
 const ap={mode:'APPROVE',period:'2026-12',items:approvalItems};
 const approvals=await Promise.all([batch(ap),batch({...ap,items:approvalItems.map(i=>({...i,requestId:randomUUID()}))})]);
 assert.deepEqual(approvals.map(r=>r.statusCode).sort(),[200,409]);
 const after=await month();assert.equal(after.statusCode,200);assert.equal(after.json().rows.filter(r=>r.record?.status==='APPROVED').length,4);
 const ids=(await client.query("SELECT count(*)::int n FROM public.hr_payroll_revisions WHERE shop_id=$1",[shop])).rows[0].n;assert.equal(ids,9);
 // Keyset page boundaries (direct fixtures in isolated database only).
 for(let i=0;i<48;i++)await client.query("INSERT INTO public.hr_employees(id,shop_id,name,phone,role_title,department,join_date,status) VALUES($1,$2,$3,'+8801711000000','Staff','Sales','2026-12-01','active')",[randomUUID(),shop,'Page fixture '+i]);
 const page1=(await month()).json();assert.equal(page1.rows.length,50);assert.ok(page1.nextEmployeeId);
 const page2=await app.inject({method:'GET',url:url+'/month?period=2026-12&afterEmployeeId='+page1.nextEmployeeId,headers});assert.equal(page2.statusCode,200,page2.body);assert.equal(page2.json().rows.length,2);assert.equal(page2.json().nextEmployeeId,null);assert.equal(new Set([...page1.rows,...page2.json().rows].map(r=>r.employeeId)).size,52);
 console.log('HR_PAYROLL_BATCH_HTTP_PG18_PASS',{draftCount:3,approvedCount:3,rollback:true,exactReplay:true,mixedReplayRejected:true,concurrentApproval:true,pagination:52});

 await client.query('GRANT ozzyl_hr_entitlement_writer TO hr_payroll_qa_login');
 try{assert.equal((await save({...draft,period:'2027-01',requestId:randomUUID()})).statusCode,503);}finally{await client.query('REVOKE ozzyl_hr_entitlement_writer FROM hr_payroll_qa_login');}
 await client.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]);assert.equal((await read()).statusCode,403);assert.equal((await save(draft)).statusCode,403);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2',[shop,emp.id])).rows[0].n,3);
 console.log('HR_PAYROLL_REGISTER_HTTP_PG18_PASS',{revision:3,netMinor:2649999,approvedImmutable:true,postingAllowed:false});
 }finally{await app.close();await closeHrPayrollWriterForLocalQa();await pool.end();}
}finally{if(client)await client.end().catch(()=>{});if(started)try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}}
