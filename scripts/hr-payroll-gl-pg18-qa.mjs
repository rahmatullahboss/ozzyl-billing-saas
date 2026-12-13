import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','HR_PAYROLL_DATABASE_URL','HR_ENTITLEMENT_DATABASE_URL','HR_ROSTER_DATABASE_URL','HR_LEAVE_DECISION_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='hr-payroll-gl-'+randomBytes(4).toString('hex'),db='hrpayrollglqa';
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
 const migration='323_gl_payroll_expense_private_engine.sql';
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

 // Payroll expense integration reuses the existing expense routes and repository.
 const exp='/api/shops/'+shop+'/expenses', path=url+'/expense';
 const post=(url,payload)=>app.inject({method:'POST',url,headers:{...headers,'idempotency-key':randomUUID()},payload});
 const cat=await post('/api/shops/'+shop+'/expense-categories',{name:'Salary'});
 assert.equal(cat.statusCode,201,cat.body);const categoryId=cat.json().category.id;
 const approvedId=final.json().id,readLink=(id=approvedId)=>app.inject({method:'GET',url:path+'?payrollId='+id,headers});
 const link=payload=>app.inject({method:'PUT',url:path,headers,payload});
 const pay=payload=>app.inject({method:'PUT',url:path+'/payment',headers,payload});
 assert.equal((await readLink(first.json().id)).statusCode,409);
 assert.equal((await app.inject({method:'GET',url:path+'?payrollId='+approvedId})).statusCode,401);
 assert.equal((await app.inject({method:'GET',url:'/api/shops/'+other+'/hr/payroll/expense?payrollId='+approvedId,headers})).statusCode,403);
 const empty=await readLink();assert.equal(empty.statusCode,200,empty.body);assert.equal(empty.json().link,null);assert.equal(empty.json().glCertified,false);
 const request={payrollId:approvedId,requestId:randomUUID(),reviewReason:'Verified absence reduction and no liability',deductionTreatment:'NON_PAYABLE_REDUCTION',mode:'CREATE',categoryId,spentOn:'2026-12-01',confirmedNoExistingExpense:true};
 assert.equal((await link({...request,deductionTreatment:'NONE'})).statusCode,409);
 assert.equal((await link({...request,spentOn:'2026-11-30'})).statusCode,409);
 assert.equal((await link({...request,spentOn:'2026-12-31'})).statusCode,409);
 const legacy=await post(exp,{categoryId,title:'Previously entered salary',paidTo:'Rahim',amountMinor:2649999,spentOn:'2026-12-01'});
 assert.equal(legacy.statusCode,201,legacy.body);const expenseId=legacy.json().expense.id;
 assert.equal((await readLink()).json().candidates[0].id,expenseId);
 assert.equal((await link(request)).statusCode,409);
 const attach={payrollId:approvedId,requestId:randomUUID(),reviewReason:request.reviewReason,deductionTreatment:request.deductionTreatment,mode:'LINK_EXISTING',expenseId,confirmedExistingExpense:true};
 const attached=await link(attach);assert.equal(attached.statusCode,200,attached.body);assert.equal(attached.json().snapshot.link.expense.id,expenseId);
 assert.equal(attached.json().snapshot.glSources[0].blockers[0],'NO_ACCOUNT_MAPPING');
 assert.equal((await link(attach)).json().replayed,true);assert.equal((await link({...attach,requestId:randomUUID()})).statusCode,409);
 assert.equal((await post(exp+'/'+expenseId+'/void',{reason:'Attempted void of linked salary'})).statusCode,422);
 const payment={payrollId:approvedId,requestId:randomUUID(),expectedPaidMinor:0,confirmedExternalPayment:true,payment:{amountMinor:1000000,method:'MANUAL_BANK',paidOn:'2026-12-02',reference:'BANK-SALARY-1'}};
 assert.equal((await pay({...payment,payment:{...payment.payment,reference:''}})).statusCode,409);
 const partial=await pay(payment);assert.equal(partial.statusCode,200,partial.body);assert.equal(partial.json().snapshot.link.expense.paymentStatus,'PARTIAL');assert.equal(partial.json().snapshot.link.expense.paidMinor,1000000);
 assert.equal((await pay(payment)).json().paymentId,partial.json().paymentId);
 assert.equal((await pay({...payment,requestId:randomUUID()})).statusCode,409);
 assert.equal((await pay({...payment,expectedPaidMinor:1000000,requestId:randomUUID()})).statusCode,409);
 assert.equal((await pay({...payment,expectedPaidMinor:1000000,requestId:randomUUID(),payment:{...payment.payment,amountMinor:1650000,reference:'EXCESS'}})).statusCode,409);
 // Direct generic expense payment remains the same canonical writer, and is reflected in payroll.
 const remaining=await post(exp+'/'+expenseId+'/payments',{amountMinor:1649999,method:'CASH',paidOn:'2026-12-03'});
 assert.equal(remaining.statusCode,200,remaining.body);
 const paid=await readLink();assert.equal(paid.json().link.expense.paymentStatus,'PAID');assert.equal(paid.json().link.expense.dueMinor,0);assert.equal(paid.json().glSources.length,3);assert.ok(paid.json().glSources.every(x=>x.canPostJournal===false&&x.sourceDigest));
 const totals=await app.inject({method:'GET',url:'/api/shops/'+shop+'/expense-reports?from=2026-12-01&to=2026-12-13',headers});
 assert.equal(totals.statusCode,200,totals.body);assert.equal(totals.json().incurredMinor,2649999);assert.equal(totals.json().paidMinor,2649999);
 // Low-level direct tampering cannot bypass the linked canonical ledger.
 const generic=new pg.Client({connectionString:process.env.DATABASE_URL});await generic.connect();
 try{
 await generic.query('BEGIN');await generic.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 await assert.rejects(generic.query("UPDATE expenses SET title='Tampered' WHERE shop_id=$1 AND id=$2",[shop,expenseId]),e=>e.code==='23514');await generic.query('ROLLBACK');
 await generic.query('BEGIN');await generic.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 await assert.rejects(generic.query('DELETE FROM hr_payroll_expense_links WHERE shop_id=$1 AND payroll_id=$2',[shop,approvedId]),e=>e.code==='42501');await generic.query('ROLLBACK');
 }finally{await generic.end();}
 // New canonical expense path on another worker; partial concurrency and deferred conservation.
 const emp2=await createHrEmployee(actor,{shopId:shop,name:'Second',phone:'+8801711000001',roleTitle:'Cashier',department:'Sales',joinDate:'2026-12-01',status:'active'});
 const d2={...draft,employeeId:emp2.id,requestId:randomUUID(),baseSalaryMinor:100000,additionalEarningsMinor:0,deductionsMinor:0};
 assert.equal((await save(d2)).statusCode,200);
 const a2=await save({...approve,employeeId:emp2.id,expectedRevision:1,requestId:randomUUID()},true);assert.equal(a2.statusCode,200,a2.body);
 const c2={...request,payrollId:a2.json().id,requestId:randomUUID(),deductionTreatment:'NONE'};
 const created=await link(c2);assert.equal(created.statusCode,200,created.body);const eid2=created.json().expenseId;
 const p2={...payment,payrollId:a2.json().id,requestId:randomUUID(),payment:{amountMinor:20000,method:'CASH',paidOn:'2026-12-03'}};
 const competing=await Promise.all([pay(p2),pay({...p2,requestId:randomUUID()})]);assert.deepEqual(competing.map(x=>x.statusCode).sort(),[200,409]);
 const direct=new pg.Client({connectionString:process.env.DATABASE_URL});await direct.connect();
 try{await direct.query('BEGIN');await direct.query("SELECT set_config('app.shop_id',$1,true)",[shop]);await direct.query('UPDATE expenses SET paid_minor=paid_minor+1 WHERE shop_id=$1 AND id=$2',[shop,eid2]);await assert.rejects(direct.query('COMMIT'),e=>e.code==='23514');}finally{await direct.end();}
 assert.equal((await readLink(a2.json().id)).json().link.expense.paidMinor,20000);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM public.hr_payroll_expense_links WHERE shop_id=$1',[shop])).rows[0].n,2);
 console.log('HR_PAYROLL_EXPENSE_HTTP_PG18_PASS',{existingLinked:true,canonicalExpenseCreated:true,partialAndFullPayment:true,duplicateRejected:true,conservation:true,glCertified:false});


 // Restricted source-linked posting engine: synthetic tenant only; no app execute.
 const fn='public.g17_post_payroll_expense_engine(uuid,uuid,uuid,uuid,bigint,uuid,bigint)';
 assert.equal((await client.query("SELECT has_function_privilege('ozzyl_app',$1,'EXECUTE') AS a",[fn])).rows[0].a,false);
 assert.equal((await client.query("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT') AS a")).rows[0].a,false);
 const accountant=new pg.Client({connectionString:ownerUrl});await accountant.connect();
 const journal=(eid,pid=null,accounts=[])=>accountant.query("SELECT * FROM public.g17_post_payroll_expense_engine($1,$2,$3,$4,$5,$6,$7)",[shop,eid,pid,...(accounts.length?accounts:[null,null,null,null])]);
 const errorCode=code=>e=>e.code===code;
 try{
 await assert.rejects(journal(expenseId,null,[randomUUID(),1,randomUUID(),1]),errorCode('42501'));
 await accountant.query("SELECT set_config('app.shop_id',$1,false),set_config('app.g17_bearer_token',$2,false)",[shop,token]);
 const salaryAccount=randomUUID(),payableAccount=randomUUID(),bankAccount=randomUUID(),cashAccount=randomUUID(),wrongAccount=randomUUID();
 for(const [id,code,name,kind] of [[salaryAccount,'SAL','Salary expense','EXPENSE'],[payableAccount,'SALPAY','Salary payable','LIABILITY'],[bankAccount,'BANKCLR','Recorded bank clearing','ASSET'],[cashAccount,'CASHCLR','Recorded cash clearing','ASSET'],[wrongAccount,'ALT','Other expense','EXPENSE']]){
 await accountant.query('SELECT * FROM public.g17_chart_account_put($1,$2,$3,$4,$5,true,0)',[shop,id,code,name,kind]);}
 await accountant.query('SELECT * FROM public.g17_fiscal_policy_put($1,1::smallint,0)',[shop]);
 const accounts=[salaryAccount,1,payableAccount,1];
 await assert.rejects(journal(expenseId,partial.json().paymentId),errorCode('40001'));
 // Configure the real Owner mapping endpoint (no journal permission).
 const mappingUrl='/api/shops/'+shop+'/accounting/all-account-mapping';
 const getMapping=()=>app.inject({method:'GET',url:mappingUrl,headers});
 const putMapping=payload=>app.inject({method:'PUT',url:mappingUrl,headers,payload});
 const salarySlots={SALARY_EXPENSE:{accountId:salaryAccount,accountRevision:'1'},SALARY_PAYABLE:{accountId:payableAccount,accountRevision:'1'}};
 assert.equal((await getMapping()).json().payrollMappingSupported,true);
 assert.equal((await putMapping({requestId:randomUUID(),expectedRevision:0,slots:{...salarySlots,SALARY_EXPENSE:{accountId:bankAccount,accountRevision:'1'}}})).statusCode,409);
 const mappingInput={requestId:randomUUID(),expectedRevision:0,slots:salarySlots};
 const mapped=await putMapping(mappingInput);assert.equal(mapped.statusCode,200,mapped.body);assert.deepEqual(mapped.json().mapping.slots,salarySlots);assert.equal(mapped.json().canPostJournal,false);
 assert.deepEqual((await putMapping(mappingInput)).json().mapping,mapped.json().mapping);
 // Closed/missing period and wrong-kind/stale account must not create a journal.
 await assert.rejects(journal(expenseId,null,accounts),errorCode('40001'));
 await accountant.query("SELECT * FROM public.g17_period_set($1,'2026-12-01',0,'OPEN',$2,'QA period opened')",[shop,randomUUID()]);
 await assert.rejects(journal(expenseId,null,[bankAccount,1,payableAccount,1]),errorCode('40001'));
 await assert.rejects(journal(expenseId,null,[salaryAccount,2,payableAccount,1]),errorCode('40001'));
 const accrued=(await journal(expenseId,null,accounts)).rows[0];assert.equal(accrued.exact_replay,false);
 assert.equal((await journal(expenseId,null,accounts)).rows[0].journal_id,accrued.journal_id);
 assert.equal((await journal(expenseId,null,accounts)).rows[0].exact_replay,true);
 await assert.rejects(journal(expenseId,null,[wrongAccount,1,payableAccount,1]),errorCode('40001'));
 await assert.rejects(journal(expenseId,partial.json().paymentId),errorCode('40001'));
 const slots={MANUAL_BANK_CLEARING:{accountId:bankAccount,accountRevision:'1'},CASH_RECORDED_CLEARING:{accountId:cashAccount,accountRevision:'1'}};
 await accountant.query('SELECT * FROM public.g17_payment_mapping_put($1,$2,1,$3)',[shop,randomUUID(),JSON.stringify(slots)]);
 assert.deepEqual((await getMapping()).json().mapping.slots,{...slots,...salarySlots});
 const pay1=(await journal(expenseId,partial.json().paymentId)).rows[0];
 const pay2id=paid.json().link.payments.find(x=>x.method==='CASH').id;
 // A payment mapping revision after the first posting must not invalidate historical replay.
 await accountant.query('SELECT * FROM public.g17_payment_mapping_put($1,$2,2,$3)',[shop,randomUUID(),JSON.stringify({CASH_RECORDED_CLEARING:slots.CASH_RECORDED_CLEARING})]);
 assert.deepEqual((await getMapping()).json().mapping.slots,{CASH_RECORDED_CLEARING:slots.CASH_RECORDED_CLEARING,...salarySlots});
 assert.equal((await journal(expenseId,partial.json().paymentId)).rows[0].journal_id,pay1.journal_id);
 const pay2=(await journal(expenseId,pay2id)).rows[0];
 assert.equal(pay1.exact_replay,false);assert.equal(pay2.exact_replay,false);
 assert.equal((await journal(expenseId,pay2id)).rows[0].exact_replay,true);
 const journals=(await accountant.query("SELECT source_kind,source_id,lines,debit_minor::text,credit_minor::text FROM public.gl_journal_entries WHERE shop_id=$1 ORDER BY source_kind,source_id",[shop])).rows;
 assert.equal(journals.length,3);
 const accrual=journals.find(j=>j.source_kind==='EXPENSE_RECORDED');
 assert.equal(accrual.debit_minor,'2649999');assert.equal(accrual.lines.find(l=>l.side==='DEBIT').accountId,salaryAccount);assert.equal(accrual.lines.find(l=>l.side==='CREDIT').accountId,payableAccount);
 for(const j of journals.filter(j=>j.source_kind==='EXPENSE_PAYMENT_RECORDED')){assert.equal(j.lines.find(l=>l.side==='DEBIT').accountId,payableAccount);assert.equal(j.debit_minor,j.credit_minor);}
 assert.equal(journals.filter(j=>j.source_kind==='EXPENSE_PAYMENT_RECORDED').reduce((n,j)=>n+Number(j.debit_minor),0),2649999);
 assert.equal((await accountant.query('SELECT count(*)::int n FROM public.gl_journal_source_audit WHERE shop_id=$1',[shop])).rows[0].n,3);
 await accountant.query("SELECT * FROM public.g17_period_set($1,'2026-12-01',1,'CLOSED',$2,'QA period closed')",[shop,randomUUID()]);
 await assert.rejects(journal(eid2,null,accounts),errorCode('40001'));
 assert.equal((await journal(expenseId,null,accounts)).rows[0].exact_replay,true);
 await accountant.query("SELECT set_config('app.shop_id',$1,false)",[other]);
 await assert.rejects(journal(expenseId,null,accounts),errorCode('42501'));
 const cleared=await putMapping({requestId:randomUUID(),expectedRevision:3,slots:{CASH_RECORDED_CLEARING:slots.CASH_RECORDED_CLEARING,SALARY_EXPENSE:null,SALARY_PAYABLE:null}});assert.equal(cleared.statusCode,200,cleared.body);assert.equal(cleared.json().mapping.slots.SALARY_EXPENSE,undefined);assert.equal(cleared.json().mapping.slots.SALARY_PAYABLE,undefined);
 console.log('HR_PAYROLL_GL_PRIVATE_ENGINE_PG18_PASS',{journalCount:3,accrualMinor:2649999,settlementMinor:2649999,expenseCountedOnce:true,appExecute:false});
 }finally{await accountant.end();}

 await client.query('GRANT ozzyl_hr_entitlement_writer TO hr_payroll_qa_login');
 try{assert.equal((await save({...draft,period:'2027-01',requestId:randomUUID()})).statusCode,503);}finally{await client.query('REVOKE ozzyl_hr_entitlement_writer FROM hr_payroll_qa_login');}
 await client.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]);assert.equal((await read()).statusCode,403);assert.equal((await save(draft)).statusCode,403);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2',[shop,emp.id])).rows[0].n,3);
 execFileSync(process.execPath,['--import','tsx','--test','tests/expense-api.test.ts'],{stdio:'inherit',timeout:60000});
 console.log('HR_PAYROLL_REGISTER_HTTP_PG18_PASS',{revision:3,netMinor:2649999,approvedImmutable:true,postingAllowed:false});
 }finally{await app.close();await closeHrPayrollWriterForLocalQa();await pool.end();}
}finally{if(client)await client.end().catch(()=>{});if(started)try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}}
