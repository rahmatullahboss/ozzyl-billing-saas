import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','HR_PAYROLL_DATABASE_URL','HR_ENTITLEMENT_DATABASE_URL','HR_ROSTER_DATABASE_URL','HR_LEAVE_DECISION_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='hr-commission-'+randomBytes(4).toString('hex'),db='hrcommissionqa';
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
 const migration='327_hr_staff_commission_review.sql';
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

 const comm=await createHrEmployee(actor,{shopId:shop,userId:owner,name:'Commission staff',phone:'+8801711000001',roleTitle:'Cashier',department:'Sales',joinDate:'2026-12-01',status:'active'});
 let invoiceNo=700;
 async function invoice(amount,paid=amount,payment=paid,tenant=shop,date='2026-12-05T05:00:00Z'){
  const id=randomUUID();await client.query("INSERT INTO public.invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)",[id,tenant,++invoiceNo,owner,amount,paid,date]);
  if(payment)await client.query("INSERT INTO public.invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',$3)",[tenant,id,payment]);return id;
 }
 await invoice(1000000);await invoice(500000);await invoice(300000,0);await invoice(900000,900000,1);await invoice(800000,800000,800000,other);await invoice(700000,700000,700000,shop,'2026-11-05T05:00:00Z');
 const cd={...draft,employeeId:comm.id,requestId:randomUUID(),baseSalaryMinor:1000000,additionalEarningsMinor:20000,deductionsMinor:0};
 const cr=await save(cd);assert.equal(cr.statusCode,200,cr.body);
 const policy={employeeId:comm.id,period:cd.period,targetMinor:1000000,rateBps:500,basis:'ABOVE_TARGET'};
 const prev=(payload=policy)=>app.inject({method:'POST',url:url+'/commission/preview',headers,payload});
 const apply=payload=>app.inject({method:'PUT',url:url+'/commission',headers,payload});
 const pr=await prev();assert.equal(pr.statusCode,200,pr.body);const review=pr.json();assert.equal(Number(review.eligibleMinor),1500000);assert.equal(Number(review.commissionMinor),25000);assert.equal(review.eligibleCount,2);
 const all=await prev({...policy,basis:'ALL_ON_TARGET'});assert.equal(all.statusCode,200,all.body);assert.equal(Number(all.json().commissionMinor),75000);
 const cmd={...policy,draftId:cr.json().id,expectedRevision:1,requestId:randomUUID(),previewDigest:review.previewDigest,otherEarningsMinor:20000,reason:'Reviewed attributed staff commission',confirmedAttribution:true};
 await invoice(100000);
 assert.equal((await apply(cmd)).statusCode,409);
 const fresh=(await prev()).json();assert.equal(Number(fresh.commissionMinor),30000);
 const ac={...cmd,previewDigest:fresh.previewDigest};const applied=await apply(ac);assert.equal(applied.statusCode,200,applied.body);assert.equal(applied.json().additionalEarningsMinor,50000);assert.equal(applied.json().commissionReview.previewDigest,fresh.previewDigest);
 assert.deepEqual((await apply(ac)).json(),applied.json());assert.equal((await apply({...ac,otherEarningsMinor:1})).statusCode,409);
 const again={...ac,draftId:applied.json().id,expectedRevision:2,requestId:randomUUID()};const twice=await apply(again);assert.equal(twice.statusCode,200,twice.body);assert.equal(twice.json().additionalEarningsMinor,50000);
 assert.equal((await save({...cd,expectedRevision:3,requestId:randomUUID(),additionalEarningsMinor:1})).statusCode,409);
 const edited=await save({...cd,expectedRevision:3,requestId:randomUUID(),additionalEarningsMinor:60000});assert.equal(edited.statusCode,200,edited.body);assert.equal(edited.json().commissionReview.previewDigest,fresh.previewDigest);
 await invoice(100000);const approveComm={...approve,employeeId:comm.id,expectedRevision:4,requestId:randomUUID()};assert.equal((await save(approveComm,true)).statusCode,409);
 const newest=(await prev()).json();assert.equal(Number(newest.commissionMinor),35000);const reviewed=await apply({...ac,draftId:edited.json().id,expectedRevision:4,requestId:randomUUID(),previewDigest:newest.previewDigest,otherEarningsMinor:30000});assert.equal(reviewed.statusCode,200,reviewed.body);assert.equal(reviewed.json().additionalEarningsMinor,65000);
 const approved=await save({...approveComm,expectedRevision:5,requestId:randomUUID()},true);assert.equal(approved.statusCode,200,approved.body);assert.equal(approved.json().commissionReview.previewDigest,newest.previewDigest);
 const grants2=(await client.query("SELECT has_function_privilege('ozzyl_app','public.g17_staff_commission_preview(uuid,uuid,date,bigint,integer,text)','EXECUTE') AS app,has_function_privilege('ozzyl_hr_payroll_writer','public.g17_staff_commission_preview(uuid,uuid,date,bigint,integer,text)','EXECUTE') AS writer")).rows[0];assert.deepEqual(grants2,{app:false,writer:true});
 console.log('HR_STAFF_COMMISSION_HTTP_PG18_PASS',{eligibleCount:4,commissionMinor:35000,staleRejected:true,replay:true,approved:true});

 await client.query('GRANT ozzyl_hr_entitlement_writer TO hr_payroll_qa_login');
 try{assert.equal((await save({...draft,period:'2027-01',requestId:randomUUID()})).statusCode,503);}finally{await client.query('REVOKE ozzyl_hr_entitlement_writer FROM hr_payroll_qa_login');}
 await client.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]);assert.equal((await read()).statusCode,403);assert.equal((await save(draft)).statusCode,403);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2',[shop,emp.id])).rows[0].n,3);
 console.log('HR_PAYROLL_REGISTER_HTTP_PG18_PASS',{revision:3,netMinor:2649999,approvedImmutable:true,postingAllowed:false});
 }finally{await app.close();await closeHrPayrollWriterForLocalQa();await pool.end();}
}finally{if(client)await client.end().catch(()=>{});if(started)try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}}
