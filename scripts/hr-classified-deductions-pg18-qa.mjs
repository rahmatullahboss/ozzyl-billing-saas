import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','HR_PAYROLL_DATABASE_URL','HR_ENTITLEMENT_DATABASE_URL','HR_ROSTER_DATABASE_URL','HR_LEAVE_DECISION_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='hr-salary-plan-'+randomBytes(4).toString('hex'),db='hrsalaryplanqa';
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
 const migration='330_hr_classified_deductions.sql';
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

 const ep=await createHrEmployee(actor,{shopId:shop,name:'Effective salary staff',phone:'+8801711000030',roleTitle:'Staff',department:'Sales',joinDate:'2026-10-01',status:'active',baseSalaryMinor:990000});
 const salaryUrl=url+'/salary-plan';
 const getPlan=(period,id=ep.id)=>app.inject({method:'GET',url:salaryUrl+'?employeeId='+id+'&period='+period,headers});
 const putPlan=payload=>app.inject({method:'PUT',url:salaryUrl,headers,payload});
 assert.equal((await app.inject({method:'GET',url:salaryUrl+'?employeeId='+ep.id+'&period=2026-12'})).statusCode,401);
 const empty=(await getPlan('2026-10')).json();assert.equal(empty.effective,null);assert.equal(empty.expectedRevision,0);
 const v={employeeId:ep.id,period:'2026-10',baseSalaryMinor:1200000,expectedRevision:0,requestId:randomUUID(),reason:'Reviewed effective salary'};
 assert.equal((await putPlan({...v,period:'2026-09'})).statusCode,409);
 const p1=await putPlan(v);assert.equal(p1.statusCode,200,p1.body);assert.equal(p1.json().baseSalaryMinor,1200000);
 assert.deepEqual((await putPlan(v)).json(),p1.json());
 assert.equal((await putPlan({...v,baseSalaryMinor:1})).statusCode,409);
 const p2=await putPlan({...v,period:'2027-01',baseSalaryMinor:1400000,requestId:randomUUID()});assert.equal(p2.statusCode,200,p2.body);
 assert.equal((await getPlan('2026-12')).json().effective.id,p1.json().id);
 assert.equal((await getPlan('2027-02')).json().effective.id,p2.json().id);
 assert.equal((await getPlan('2026-11')).json().nextEffectiveMonth,'2027-01');
 const p3=await putPlan({...v,expectedRevision:1,requestId:randomUUID(),baseSalaryMinor:1250000});assert.equal(p3.statusCode,200,p3.body);
 assert.equal((await getPlan('2026-12')).json().effective.baseSalaryMinor,1250000);
 const monthRow=(await app.inject({method:'GET',url:url+'/month?period=2026-12',headers})).json().rows.find(r=>r.employeeId===ep.id);assert.equal(monthRow.effectiveBaseMinor,1250000);assert.equal(monthRow.salaryEffectiveMonth,'2026-10');assert.equal(monthRow.currentBaseMinor,990000);
 assert.equal((await getPlan('2026-12')).json().history.length,3);
 assert.equal((await putPlan({...v,requestId:randomUUID()})).statusCode,409);
 const sd={...draft,employeeId:ep.id,requestId:randomUUID(),baseSalaryMinor:1250000,additionalEarningsMinor:0,deductionsMinor:0};
 assert.equal((await save(sd)).statusCode,200);
 const ap=await save({...approve,employeeId:ep.id,expectedRevision:1,requestId:randomUUID()},true);assert.equal(ap.statusCode,200,ap.body);
 assert.equal((await putPlan({...v,expectedRevision:2,requestId:randomUUID(),baseSalaryMinor:1350000})).statusCode,409);
 assert.equal((await getPlan('2026-10')).json().canChange,false);
 assert.equal((await getPlan('2027-01')).json().canChange,true);
 assert.equal((await app.inject({method:'GET',url:'/api/shops/'+other+'/hr/payroll/salary-plan?employeeId='+ep.id+'&period=2026-12',headers})).statusCode,403);
 const grants3=(await client.query("SELECT has_function_privilege('ozzyl_app','public.g17_hr_salary_plan_put(uuid,uuid,date,bigint,integer,uuid,text)','EXECUTE') AS app,has_function_privilege('ozzyl_hr_payroll_writer','public.g17_hr_salary_plan_put(uuid,uuid,date,bigint,integer,uuid,text)','EXECUTE') AS writer,has_any_column_privilege('ozzyl_hr_payroll_writer','public.hr_salary_plan_revisions','INSERT') AS direct")).rows[0];assert.deepEqual(grants3,{app:false,writer:true,direct:false});
 console.log('HR_EFFECTIVE_SALARY_HTTP_PG18_PASS',{effectiveLookup:true,exactReplay:true,history:true,approvedPeriodLocked:true,futureRateAllowed:true});

 const cd={...draft,period:'2027-01',requestId:randomUUID(),deductionBreakdown:{otherDeductionsMinor:1,taxWithholdingMinor:20000,statutoryDeductionMinor:10000,advanceRecoveryMinor:20000}};
 const c1=await save(cd);assert.equal(c1.statusCode,200,c1.body);assert.deepEqual(c1.json().deductionBreakdown,cd.deductionBreakdown);
 assert.deepEqual((await save(cd)).json(),c1.json());
 assert.equal((await save({...cd,deductionBreakdown:{...cd.deductionBreakdown,taxWithholdingMinor:10000,advanceRecoveryMinor:30000}})).statusCode,409);
 assert.equal((await save({...cd,requestId:randomUUID(),deductionBreakdown:{...cd.deductionBreakdown,otherDeductionsMinor:2}})).statusCode,422);
 const {deductionBreakdown:omit,...legacy}=cd;
 assert.equal((await save({...legacy,requestId:randomUUID(),expectedRevision:1,deductionsMinor:100})).statusCode,409);
 const carried=await save({...legacy,requestId:randomUUID(),expectedRevision:1});assert.equal(carried.statusCode,200,carried.body);assert.deepEqual(carried.json().deductionBreakdown,cd.deductionBreakdown);
 const ca=await save({...approve,period:cd.period,expectedRevision:2,requestId:randomUUID()},true);assert.equal(ca.statusCode,200,ca.body);assert.deepEqual(ca.json().deductionBreakdown,cd.deductionBreakdown);
 const expense=await app.inject({method:'GET',url:url+'/expense?payrollId='+ca.json().id,headers});assert.equal(expense.statusCode,200,expense.body);assert.equal(expense.json().canLink,false);
 const rejectLink=await app.inject({method:'PUT',url:url+'/expense',headers,payload:{payrollId:ca.json().id,requestId:randomUUID(),reviewReason:'Invalid net only treatment',deductionTreatment:'NON_PAYABLE_REDUCTION',mode:'LINK_EXISTING',expenseId:randomUUID(),confirmedExistingExpense:true}});assert.equal(rejectLink.statusCode,409,rejectLink.body);assert.match(rejectLink.body,/PAYROLL_CLASSIFIED_ACCOUNTING_REQUIRED/);
 const directWriter=new pg.Client({connectionString:process.env.HR_PAYROLL_DATABASE_URL});await directWriter.connect();
 try{
  for(const invalid of [null,{...cd.deductionBreakdown,taxWithholdingMinor:0},{...cd.deductionBreakdown,otherDeductionsMinor:1.5},{...cd.deductionBreakdown,unexpected:0}]){
   await directWriter.query('BEGIN');await directWriter.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   await assert.rejects(directWriter.query("INSERT INTO public.hr_payroll_revisions(shop_id,employee_id,period,revision,request_id,status,employee_name,base_minor,earnings_minor,deductions_minor,reason,actor_snapshot,corrects_id,deduction_breakdown) VALUES($1,$2,'2027-01-01',4,$3,'DRAFT','Rahim',2500000,150001,50001,'Attempt corrupt correction',$4,$5,$6)",[shop,emp.id,randomUUID(),owner,ca.json().id,invalid]),e=>e.code==='23514');
   await directWriter.query('ROLLBACK');
  }
 }finally{await directWriter.end();}

 const correction=await app.inject({method:'PUT',url:url+'/correction',headers,payload:{employeeId:emp.id,period:cd.period,approvedId:ca.json().id,expectedRevision:3,requestId:randomUUID(),reason:'Reviewed correction',confirmedUnlinked:true}});assert.equal(correction.statusCode,200,correction.body);assert.deepEqual(correction.json().deductionBreakdown,cd.deductionBreakdown);
 console.log('HR_CLASSIFIED_DEDUCTION_HTTP_PG18_PASS');
 await client.query('GRANT ozzyl_hr_entitlement_writer TO hr_payroll_qa_login');
 try{assert.equal((await save({...draft,period:'2027-01',requestId:randomUUID()})).statusCode,503);}finally{await client.query('REVOKE ozzyl_hr_entitlement_writer FROM hr_payroll_qa_login');}
 await client.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]);assert.equal((await read()).statusCode,403);assert.equal((await save(draft)).statusCode,403);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2',[shop,emp.id])).rows[0].n,7);
 console.log('HR_PAYROLL_REGISTER_HTTP_PG18_PASS',{revision:3,netMinor:2649999,approvedImmutable:true,postingAllowed:false});
 }finally{await app.close();await closeHrPayrollWriterForLocalQa();await pool.end();}
}finally{if(client)await client.end().catch(()=>{});if(started)try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}}
