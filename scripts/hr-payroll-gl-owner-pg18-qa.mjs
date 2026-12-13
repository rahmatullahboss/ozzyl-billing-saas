import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','HR_PAYROLL_DATABASE_URL','HR_ENTITLEMENT_DATABASE_URL','HR_ROSTER_DATABASE_URL','HR_LEAVE_DECISION_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='hr-payroll-gl-owner-'+randomBytes(4).toString('hex'),db='hrpayrollglownerqa';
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
 const migration='324_gl_payroll_owner_review_post.sql';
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

 const gl=url+'/gl';
 const review=(payrollId=approvedId,paymentId)=>app.inject({method:'GET',url:gl+'?payrollId='+payrollId+(paymentId?'&paymentId='+paymentId:''),headers});
 const confirm=payload=>app.inject({method:'PUT',url:gl,headers,payload});
 assert.equal((await app.inject({method:'GET',url:gl+'?payrollId='+approvedId})).statusCode,401);
 assert.equal((await app.inject({method:'GET',url:'/api/shops/'+other+'/hr/payroll/gl?payrollId='+approvedId,headers})).statusCode,403);
 const privileges=(await client.query("SELECT has_function_privilege('ozzyl_app','public.g17_payroll_gl_confirm(uuid,uuid,uuid,uuid,text,text)','EXECUTE') AS app_confirm,has_function_privilege('ozzyl_hr_payroll_writer','public.g17_post_payroll_expense_engine(uuid,uuid,uuid,uuid,bigint,uuid,bigint)','EXECUTE') AS raw_engine,has_table_privilege('ozzyl_hr_payroll_writer','public.gl_journal_entries','INSERT') AS direct_write,has_function_privilege('ozzyl_hr_payroll_writer','public.g17_payroll_gl_confirm(uuid,uuid,uuid,uuid,text,text)','EXECUTE') AS allowed")).rows[0];
 assert.deepEqual(privileges,{app_confirm:false,raw_engine:false,direct_write:false,allowed:true});
 const accountant=new pg.Client({connectionString:ownerUrl});await accountant.connect();
 try{
 await accountant.query("SELECT set_config('app.shop_id',$1,false),set_config('app.g17_bearer_token',$2,false)",[shop,token]);
 const initial=await review();assert.equal(initial.statusCode,200,initial.body);assert.equal(initial.json().status,'BLOCKED');assert.ok(initial.json().blockers.includes('ACCOUNT_MAPPING_REQUIRED'));
 const salaryAccount=randomUUID(),payableAccount=randomUUID(),bankAccount=randomUUID(),cashAccount=randomUUID();
 for(const [id,code,name,kind] of [[salaryAccount,'SAL','Salary expense','EXPENSE'],[payableAccount,'SALPAY','Salary payable','LIABILITY'],[bankAccount,'BANKCLR','Bank clearing','ASSET'],[cashAccount,'CASHCLR','Cash clearing','ASSET']])await accountant.query('SELECT * FROM public.g17_chart_account_put($1,$2,$3,$4,$5,true,0)',[shop,id,code,name,kind]);
 await accountant.query('SELECT * FROM public.g17_fiscal_policy_put($1,1::smallint,0)',[shop]);
 await accountant.query("SELECT * FROM public.g17_period_set($1,'2026-12-01',0,'OPEN',$2,'QA period opened')",[shop,randomUUID()]);
 const slots={SALARY_EXPENSE:{accountId:salaryAccount,accountRevision:'1'},SALARY_PAYABLE:{accountId:payableAccount,accountRevision:'1'},MANUAL_BANK_CLEARING:{accountId:bankAccount,accountRevision:'1'},CASH_RECORDED_CLEARING:{accountId:cashAccount,accountRevision:'1'}};
 await accountant.query('SELECT * FROM public.g17_all_account_mapping_put($1,$2,0,$3)',[shop,randomUUID(),JSON.stringify(slots)]);
 assert.ok((await review()).json().blockers.includes('OPENING_CUTOFF_REQUIRED'));
 // Existing opening draft is a cutoff, not an opening journal or certified balance.
 const openingLines=[{source:'CASH',accountId:cashAccount,accountRevision:'1',evidenceRef:'Synthetic opening cash',amountMinor:'0',side:'DEBIT'}];
 await accountant.query("SELECT * FROM public.g17_opening_draft_put($1,'2026-01-01',1,$2,0)",[shop,JSON.stringify(openingLines)]);
 assert.ok((await review(approvedId,partial.json().paymentId)).json().blockers.includes('ORIGINAL_SALARY_JOURNAL_REQUIRED'));
 const before=await review();assert.equal(before.statusCode,200,before.body);const v=before.json();assert.equal(v.status,'READY');assert.equal(v.amountMinor,'2649999');assert.equal(v.lines[0].accountId,salaryAccount);assert.equal(v.lines[1].accountId,payableAccount);
 const command={payrollId:approvedId,requestId:randomUUID(),reviewDigest:v.reviewDigest,reason:'Owner checked source and no opening overlap',confirmedSourceAndOpeningOverlap:true};
 assert.equal((await confirm({...command,confirmedSourceAndOpeningOverlap:false})).statusCode,422);
 // Changing a saved mapping invalidates the prior review.
 await accountant.query('SELECT * FROM public.g17_all_account_mapping_put($1,$2,1,$3)',[shop,randomUUID(),JSON.stringify(slots)]);
 assert.equal((await confirm(command)).statusCode,409);
 assert.equal((await client.query('SELECT count(*)::int n FROM public.gl_journal_entries')).rows[0].n,0);
 const fresh=(await review()).json();const acc={...command,reviewDigest:fresh.reviewDigest};
 const accrual=await confirm(acc);assert.equal(accrual.statusCode,200,accrual.body);assert.equal(accrual.json().status,'POSTED');assert.equal(accrual.json().exactReplay,false);assert.equal((await review()).json().journalId,accrual.json().journalId);
 assert.equal((await confirm(acc)).json().exactReplay,true);
 assert.equal((await confirm({...acc,reason:'Different review reason'})).statusCode,409);
 assert.equal((await confirm({...acc,requestId:randomUUID()})).statusCode,409);
 const p1id=partial.json().paymentId,p2id=paid.json().link.payments.find(x=>x.method==='CASH').id;
 const p1=(await review(approvedId,p1id)).json();assert.equal(p1.status,'READY');assert.equal(p1.lines[0].accountId,payableAccount);assert.equal(p1.lines[1].accountId,bankAccount);
 const pc1={...command,paymentId:p1id,requestId:randomUUID(),reviewDigest:p1.reviewDigest};
 const posted1=await confirm(pc1);assert.equal(posted1.statusCode,200,posted1.body);assert.equal(posted1.json().status,'POSTED');
 await accountant.query('SELECT * FROM public.g17_payment_mapping_put($1,$2,2,$3)',[shop,randomUUID(),JSON.stringify({CASH_RECORDED_CLEARING:slots.CASH_RECORDED_CLEARING})]);
 assert.equal((await confirm(pc1)).json().journalId,posted1.json().journalId);
 const p2=(await review(approvedId,p2id)).json();assert.equal(p2.status,'READY');
 const pc2={...command,paymentId:p2id,requestId:randomUUID(),reviewDigest:p2.reviewDigest};
 const raced=await Promise.all([confirm(pc2),confirm({...pc2,requestId:randomUUID()})]);assert.deepEqual(raced.map(r=>r.statusCode).sort(),[200,409]);
 const rows=(await client.query("SELECT source_kind,debit_minor::text,credit_minor::text,lines FROM public.gl_journal_entries WHERE shop_id=$1",[shop])).rows;
 assert.equal(rows.length,3);assert.equal(rows.filter(r=>r.source_kind==='EXPENSE_PAYMENT_RECORDED').reduce((n,r)=>n+Number(r.debit_minor),0),2649999);
 assert.equal(rows.find(r=>r.source_kind==='EXPENSE_RECORDED').debit_minor,'2649999');
 assert.equal((await client.query('SELECT count(*)::int n FROM public.hr_payroll_gl_reviews')).rows[0].n,3);
 // Internal legacy reversal requires complete external return receipts and posted journals.
 const returns=paid.json().link.payments.map(x=>({paymentId:x.id,method:x.method,amountMinor:String(x.amountMinor),reference:'RETURN-'+x.id}));
 const rparams=[shop,approvedId,'2026-12-13',JSON.stringify(returns)];
 const reviewLegacy=async(params=rparams)=>(await accountant.query('SELECT public.g17_hr_legacy_reversal_review($1,$2,$3::date,$4::jsonb) v',params)).rows[0].v;
 await assert.rejects(reviewLegacy([shop,approvedId,'2026-12-13',JSON.stringify(returns.slice(0,1))]),e=>e.code==='23514');
 await assert.rejects(reviewLegacy([shop,approvedId,'2026-12-13',JSON.stringify(returns.map((x,i)=>i?x:{...x,amountMinor:'1'}))]),e=>e.code==='23514');
 const lr=await reviewLegacy();assert.equal(lr.amountMinor,'2649999');assert.equal(lr.sources.length,3);
 const requestLegacy=randomUUID(),largs=[...rparams,requestLegacy,lr.reviewDigest,'Owner reviewed actual full salary return',true];
 const confirmLegacy=async(args=largs)=>(await accountant.query('SELECT public.g17_hr_legacy_reversal_confirm($1,$2,$3::date,$4::jsonb,$5,$6,$7,$8) v',args)).rows[0].v;
 await assert.rejects(confirmLegacy([...largs.slice(0,-1),false]),e=>e.code==='23514');
 const reversed=await confirmLegacy();assert.equal(reversed.journals.length,3);assert.equal(reversed.exactReplay,false);
 assert.deepEqual((await confirmLegacy()).journals,reversed.journals);
 await assert.rejects(confirmLegacy([...largs.slice(0,4),randomUUID(),...largs.slice(5)]),e=>e.code==='23514');
 const oldExpense=(await client.query('SELECT paid_minor::text,amount_minor::text,status FROM public.expenses WHERE shop_id=$1 AND id=$2',[shop,expenseId])).rows[0];
 assert.deepEqual(oldExpense,{paid_minor:'2649999',amount_minor:'2649999',status:'ACTIVE'});
 const reverseJournals=(await client.query("SELECT j.debit_minor::text,j.credit_minor::text FROM public.gl_journal_entries j WHERE shop_id=$1 AND reverses_id IS NOT NULL",[shop])).rows;
 assert.equal(reverseJournals.length,3);assert.ok(reverseJournals.every(x=>x.debit_minor===x.credit_minor));
 assert.equal((await client.query("SELECT has_function_privilege('ozzyl_hr_payroll_writer','public.g17_hr_legacy_reversal_confirm(uuid,uuid,date,jsonb,uuid,text,text,boolean)','EXECUTE') allowed")).rows[0].allowed,true);
 const summary=await app.inject({method:'GET',url:url+'/finance-report?from=2026-12-13&to=2026-12-13',headers});assert.equal(summary.statusCode,200,summary.body);
 assert.equal(summary.json().combinedExpenseMinor,'-2649999');assert.equal(summary.json().combinedRecordedOutflowMinor,'-2649999');
 console.log('HR_LEGACY_FULL_PAID_REVERSAL_PRIVATE_PG18_PASS',{journals:3,exactReplay:true,originalExpensePreserved:true,restricted:true});
 await accountant.query("SELECT * FROM public.g17_period_set($1,'2026-12-01',1,'CLOSED',$2,'QA period closed')",[shop,randomUUID()]);
 assert.ok((await review(a2.json().id)).json().blockers.includes('ACCOUNTING_PERIOD_NOT_OPEN'));
 assert.equal((await confirm(acc)).statusCode,409);
 // Partial legacy salary: original accrued liability 1000 BDT, only 200 BDT paid.
 // Reversal cancels the whole expense but cash inflow is only the actual returned 200.
 await accountant.query("SELECT * FROM public.g17_period_set($1,'2026-12-01',2,'OPEN',$2,'QA reopen for partial reversal')",[shop,randomUUID()]);
 const partialPayroll=a2.json().id,partialLink=(await readLink(partialPayroll)).json().link,partialPayId=partialLink.payments[0].id;
 const accrualReview=(await review(partialPayroll)).json();
 assert.equal(accrualReview.status,'READY');
 const partialAcc=await confirm({...command,payrollId:partialPayroll,requestId:randomUUID(),reviewDigest:accrualReview.reviewDigest});
 assert.equal(partialAcc.statusCode,200,partialAcc.body);
 const partialPaymentReview=(await review(partialPayroll,partialPayId)).json();assert.equal(partialPaymentReview.status,'READY');
 const partialPosted=await confirm({...command,payrollId:partialPayroll,paymentId:partialPayId,requestId:randomUUID(),reviewDigest:partialPaymentReview.reviewDigest});
 assert.equal(partialPosted.statusCode,200,partialPosted.body);
 const legacyPath=url+'/legacy-reversal',legacyCommand={payrollId:partialPayroll,effectiveDay:'2026-12-13',returns:[{paymentId:partialPayId,method:'CASH',amountMinor:'20000',reference:'ACTUAL-RETURN-PARTIAL'}]};
 const lpReview=payload=>app.inject({method:'POST',url:legacyPath+'/review',headers,payload});
 const lpConfirm=payload=>app.inject({method:'PUT',url:legacyPath,headers,payload});
 const lpRead=()=>app.inject({method:'GET',url:legacyPath+'?payrollId='+partialPayroll,headers});
 assert.equal((await app.inject({method:'GET',url:legacyPath+'?payrollId='+partialPayroll})).statusCode,401);
 assert.equal((await app.inject({method:'GET',url:'/api/shops/'+other+'/hr/payroll/legacy-reversal?payrollId='+partialPayroll,headers})).statusCode,403);
 assert.equal((await lpReview({...legacyCommand,returns:[]})).statusCode,409);
 const partialReview=await lpReview(legacyCommand);assert.equal(partialReview.statusCode,200,partialReview.body);
 assert.equal(partialReview.json().amountMinor,'100000');assert.equal(partialReview.json().returnedMinor,'20000');
 const pc={...legacyCommand,requestId:randomUUID(),reviewDigest:partialReview.json().reviewDigest,reason:'Actual cash returned and payroll fully cancelled',confirmedActualReturn:true};
 assert.equal((await lpConfirm({...pc,confirmedActualReturn:false})).statusCode,422);
 const partialReverse=await lpConfirm(pc);assert.equal(partialReverse.statusCode,200,partialReverse.body);assert.equal(partialReverse.json().journals.length,2);
 assert.equal((await lpConfirm(pc)).json().exactReplay,true);assert.equal((await lpRead()).json().reversed,true);
 assert.equal((await lpConfirm({...pc,requestId:randomUUID()})).statusCode,409);
 const afterPartial=await app.inject({method:'GET',url:url+'/finance-report?from=2026-12-13&to=2026-12-13',headers});assert.equal(afterPartial.statusCode,200,afterPartial.body);
 assert.equal(afterPartial.json().combinedExpenseMinor,'-2749999');assert.equal(afterPartial.json().combinedRecordedOutflowMinor,'-2669999');
 assert.equal(afterPartial.json().legacyPayrollReturnedMinor,'2669999');
 const budget=await post('/api/shops/'+shop+'/budgets',{name:'Reversal date budget',periodStart:'2026-12-13',periodEnd:'2026-12-13',amountMinor:100000,status:'active'});assert.ok([200,201].includes(budget.statusCode),budget.body);
 const budgetResult=await app.inject({method:'GET',url:'/api/shops/'+shop+'/budgets/'+budget.json().id+'/vs-actual',headers});assert.equal(budgetResult.statusCode,200,budgetResult.body);assert.equal(budgetResult.json().actualExpenseMinor,-2749999);assert.equal(budgetResult.json().varianceMinor,2849999);assert.equal(budgetResult.json().actualSource,'expenses_and_reviewed_payroll');
 const exported=await app.inject({method:'GET',url:'/api/shops/'+shop+'/reports/events.csv?from=2026-12-13&to=2026-12-13',headers});assert.equal(exported.statusCode,200,exported.body);
 assert.match(exported.body,/Payroll Recorded Outflow Adjustment/);assert.match(exported.body,/HR_LEGACY_PAYMENT_RETURN/);assert.match(exported.body,/HR_LEGACY_EXPENSE_REVERSAL/);assert.match(exported.body,/-20000/);assert.match(exported.body,/-100000/);
 const {scopedTx}=await import('../src/db.ts');
 const {g16RecordedOperatingResultTx}=await import('../src/branch/g16-recorded-operating-result.ts');
 const operating=await scopedTx(shop,async tx=>{await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[token]);
 const zero={total:'0',unknown:'0',verifiedWriteOffMinor:'0',exactWriteOffMinor:'0'};
 const supplierZero={total:'0',unknown:'0',exactVarianceMinor:'0',verifiedVarianceMinor:'0'};
 return g16RecordedOperatingResultTx(tx,shop,'2026-12-13','2026-12-13',['INVOICE_ISSUED','INVOICE_VOIDED','RETURN_CREDIT'].map(kind=>({kind,shop:{count:'0',minor:'0'}})),zero,zero,supplierZero);},{isolation:'REPEATABLE READ',readOnly:true});
 assert.equal(operating.expenseIncurredMinor,'-2749999');assert.equal(operating.expensePaidMinor,'-2669999');assert.equal(operating.recordedOperatingResultMinor,'2749999');
 const dueAfter=await app.inject({method:'GET',url:'/api/shops/'+shop+'/expense-reports?from=2026-12-01&to=2026-12-13',headers});assert.equal(dueAfter.json().outstandingAllTimeMinor,0);
 assert.equal((await post(exp+'/'+eid2+'/payments',{amountMinor:1,method:'CASH',paidOn:'2026-12-13'})).statusCode,422);
 const oldPartial=(await readLink(partialPayroll)).json().link;assert.equal(oldPartial.reversed,true);assert.equal(oldPartial.expense.paidMinor,20000);
 const openPartial=await app.inject({method:'GET',url:url+'?employeeId='+emp2.id+'&period=2026-12',headers});assert.equal(openPartial.json().canReopen,true);
 const correctedPartial=await app.inject({method:'PUT',url:url+'/correction',headers,payload:{employeeId:emp2.id,period:'2026-12',approvedId:partialPayroll,expectedRevision:2,requestId:randomUUID(),reason:'Reopen after verified partial salary reversal',confirmedUnlinked:true}});
 assert.equal(correctedPartial.statusCode,200,correctedPartial.body);assert.equal(correctedPartial.json().correctsId,partialPayroll);
 console.log('HR_LEGACY_PARTIAL_PAID_REVERSAL_HTTP_PG18_PASS',{expenseMinor:100000,returnedMinor:20000,newDraft:true,paymentLocked:true,reportParity:true});
 console.log('HR_PAYROLL_GL_OWNER_HTTP_PG18_PASS',{journals:3,reviewReceipts:3,openingCutoff:true,staleReviewRejected:true,exactReplay:true,concurrentPost:true,privateEngineDenied:true});
 }finally{await accountant.end();}
 // Corrections supersede only the currently approved unlinked statement.
 const correction=payload=>app.inject({method:'PUT',url:url+'/correction',headers,payload});
 const blocked={employeeId:emp.id,period:'2026-12',approvedId:approvedId,expectedRevision:3,requestId:randomUUID(),reason:'Reviewed incorrect salary',confirmedUnlinked:true};
 const correctedLinked=await correction(blocked);assert.equal(correctedLinked.statusCode,200,correctedLinked.body);assert.equal(correctedLinked.json().correctsId,approvedId);
 const unlinked=await createHrEmployee(actor,{shopId:shop,name:'Correction test',phone:'+8801711000019',roleTitle:'Cashier',department:'Sales',joinDate:'2026-12-01',status:'active'});
 const d3={...draft,employeeId:unlinked.id,requestId:randomUUID(),baseSalaryMinor:100000,additionalEarningsMinor:0,deductionsMinor:0};
 assert.equal((await save(d3)).statusCode,200);
 const a3=await save({...approve,employeeId:unlinked.id,expectedRevision:1,requestId:randomUUID()},true);assert.equal(a3.statusCode,200,a3.body);
 const oldId=a3.json().id;
 const reopen={...blocked,employeeId:unlinked.id,approvedId:oldId,expectedRevision:2,requestId:randomUUID()};
 const revised=await correction(reopen);assert.equal(revised.statusCode,200,revised.body);assert.equal(revised.json().correctsId,oldId);assert.equal(revised.json().revision,3);
 assert.equal(revised.json().baseSalaryMinor,100000);assert.deepEqual((await correction(reopen)).json(),revised.json());
 assert.equal((await correction({...reopen,requestId:randomUUID()})).statusCode,409);
 assert.equal((await readLink(oldId)).statusCode,409);
 assert.equal((await link({...request,payrollId:oldId,requestId:randomUUID(),deductionTreatment:'NONE'})).statusCode,409);
 const edited=await save({...d3,baseSalaryMinor:110000,expectedRevision:3,requestId:randomUUID()});assert.equal(edited.statusCode,200,edited.body);
 const a4=await save({...approve,employeeId:unlinked.id,expectedRevision:4,requestId:randomUUID()},true);assert.equal(a4.statusCode,200,a4.body);assert.equal(a4.json().netMinor,110000);
 const h=await app.inject({method:'GET',url:url+'/history?employeeId='+unlinked.id+'&period=2026-12',headers});assert.equal(h.statusCode,200,h.body);
 assert.equal(h.json().rows.length,5);assert.equal(h.json().rows[0].superseded,false);assert.equal(h.json().rows.find(r=>r.id===oldId).superseded,true);assert.equal(h.json().rows.find(r=>r.id===oldId).netMinor,100000);
 // Concurrent link vs correction cannot leave a superseded approval attached to an expense.
 const racePayload={...reopen,approvedId:a4.json().id,expectedRevision:5,requestId:randomUUID()};
 const raceLink={...request,payrollId:a4.json().id,requestId:randomUUID(),deductionTreatment:'NONE'};
 const results=await Promise.all([correction(racePayload),link(raceLink)]);
 assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,409]);
 const state=(await app.inject({method:'GET',url:url+'?employeeId='+unlinked.id+'&period=2026-12',headers})).json();
 const linkCount=(await client.query('SELECT count(*)::int n FROM public.hr_payroll_expense_links WHERE shop_id=$1 AND payroll_id=$2',[shop,a4.json().id])).rows[0].n;
 assert.equal(linkCount,state.record.status==='APPROVED'?1:0);
 console.log('HR_PAYROLL_CORRECTION_HTTP_PG18_PASS',{historicalApprovalRetained:true,linkedBlocked:true,exactReplay:true,supersededLinkDenied:true,concurrentLinkGuard:true});
 await client.query('GRANT ozzyl_hr_entitlement_writer TO hr_payroll_qa_login');
 try{assert.equal((await save({...draft,period:'2027-01',requestId:randomUUID()})).statusCode,503);}finally{await client.query('REVOKE ozzyl_hr_entitlement_writer FROM hr_payroll_qa_login');}
 await client.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]);assert.equal((await read()).statusCode,403);assert.equal((await save(draft)).statusCode,403);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2',[shop,emp.id])).rows[0].n,4);
 execFileSync(process.execPath,['--import','tsx','--test','tests/expense-api.test.ts'],{stdio:'inherit',timeout:60000});
 console.log('HR_PAYROLL_REGISTER_HTTP_PG18_PASS',{revision:3,netMinor:2649999,approvedImmutable:true,postingAllowed:false});
 }finally{await app.close();await closeHrPayrollWriterForLocalQa();await pool.end();}
}finally{if(client)await client.end().catch(()=>{});if(started)try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}}
