import {hasPayrollLiabilityDeduction} from '../../shared/hr-payroll-preview.js';
import type {PoolClient} from 'pg';
import {expenseWrite,expenseRead,expenseFail,idempotent,createExpense,recordPayment,expenseDetail,listCategories} from '../expense-repository.js';
import type {ShopActor} from '../auth.js';
import {payrollExpenseRead,payrollExpenseLink,payrollExpensePayment} from './payroll-expense-schema.js';
import {MAX_EXPENSE_MINOR} from '../expense-schema.js';
import {assessExpenseRecordedSource,assessExpensePaymentRecordedSource} from '../retail/gl-expense-source.js';
type Actor=ShopActor&{sessionTokenHash:string};
async function session(tx:PoolClient,a:Actor){
 const r=await tx.query('SELECT 1 FROM public.sessions s JOIN public.users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.user_id=$2 AND s.expires_at>clock_timestamp() AND u.email_verified_at IS NOT NULL',[a.sessionTokenHash,a.id]);
 if(!r.rowCount)expenseFail('PAYROLL_SESSION_REVOKED','Owner session no longer valid',403);
}
async function payroll(tx:PoolClient,a:Actor,id:string){
 const r=await tx.query("SELECT id,employee_id,employee_name,to_char(period,'YYYY-MM') AS period,status,deduction_breakdown,base_minor+earnings_minor AS gross_minor,deductions_minor,base_minor+earnings_minor-deductions_minor AS net_minor FROM public.hr_payroll_revisions WHERE shop_id=$1 AND id=$2",[a.shopId,id]);
 if(!r.rows[0])expenseFail('PAYROLL_NOT_FOUND','Payroll not found',404);
 const latest=await tx.query('SELECT id FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2 AND period=$3::date ORDER BY revision DESC LIMIT 1',[a.shopId,r.rows[0].employee_id,r.rows[0].period+'-01']);
 if(latest.rows[0]?.id!==id)expenseFail('PAYROLL_SUPERSEDED','Payroll approval superseded by correction',409);
 if(r.rows[0].status!=='APPROVED')expenseFail('PAYROLL_NOT_APPROVED','Approve payroll before accounting',409);
 return r.rows[0];
}
async function linked(tx:PoolClient,a:Actor,id:string){
 const r=await tx.query('SELECT expense_id,deduction_treatment,review_reason FROM public.hr_payroll_expense_links WHERE shop_id=$1 AND payroll_id=$2',[a.shopId,id]);
 if(!r.rows[0])return null;
 const detail=await expenseDetail(tx,a.shopId,r.rows[0].expense_id);
 if(!detail)expenseFail('PAYROLL_EXPENSE_EVIDENCE_MISSING','Linked expense evidence missing',409);
 const reversed=(await tx.query('SELECT 1 FROM public.hr_legacy_payroll_reversals WHERE shop_id=$1 AND payroll_id=$2',[a.shopId,id])).rowCount!==0;
 return {...detail,reversed,deductionTreatment:r.rows[0].deduction_treatment,reviewReason:r.rows[0].review_reason};
}
async function snapshot(tx:PoolClient,a:Actor,id:string){
 const p=await payroll(tx,a,id),link=await linked(tx,a,id),net=Number(p.net_minor);
 if(link&&(link.expense.amountMinor!==net||link.expense.status!=='ACTIVE'||link.payments.reduce((sum,x)=>sum+x.amountMinor,0)!==link.expense.paidMinor))expenseFail('PAYROLL_EXPENSE_EVIDENCE_MISMATCH','Linked expense evidence inconsistent',409);
 const candidates=link?[]:(await tx.query("SELECT e.id,e.title,to_char(e.spent_on,'YYYY-MM-DD') AS spent_on,e.paid_minor,e.category_id FROM public.expenses e WHERE e.shop_id=$1 AND e.status='ACTIVE' AND e.paid_to=$2 AND e.amount_minor=$3 AND to_char(e.spent_on,'YYYY-MM')=$4 AND NOT EXISTS(SELECT 1 FROM public.hr_payroll_expense_links l WHERE l.shop_id=e.shop_id AND l.expense_id=e.id) ORDER BY e.spent_on,e.id LIMIT 51",[a.shopId,p.employee_name,net,p.period])).rows;
 const glSources=[];
 if(link){
  const evidence=(await tx.query("SELECT to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS recorded_at,to_char(created_at AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS recorded_day FROM public.expenses WHERE shop_id=$1 AND id=$2",[a.shopId,link.expense.id])).rows[0];
  glSources.push(assessExpenseRecordedSource({shopId:a.shopId,expenseId:link.expense.id,amountMinor:String(link.expense.amountMinor),occurredOn:link.expense.spentOn,recordedAt:evidence.recorded_at,recordedDhakaDay:evidence.recorded_day,status:'RECORDED'},a.shopId));
  const payments=await tx.query("SELECT id,amount_minor,to_char(paid_on,'YYYY-MM-DD') AS occurred_on,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS recorded_at,to_char(created_at AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS recorded_day FROM public.expense_payments WHERE shop_id=$1 AND expense_id=$2 ORDER BY id",[a.shopId,link.expense.id]);
  for(const ep of payments.rows)glSources.push(assessExpensePaymentRecordedSource({shopId:a.shopId,expenseId:link.expense.id,expensePaymentId:ep.id,amountMinor:String(ep.amount_minor),occurredOn:ep.occurred_on,recordedAt:ep.recorded_at,recordedDhakaDay:ep.recorded_day,status:'RECORDED'},a.shopId));
 }
 return {shopId:a.shopId,payrollId:id,employeeId:p.employee_id,period:p.period,netMinor:net,grossMinor:Number(p.gross_minor),deductionsMinor:Number(p.deductions_minor),glSources,
  candidates:candidates.slice(0,50).map(e=>({id:e.id,title:e.title,spentOn:e.spent_on,paidMinor:Number(e.paid_minor),categoryId:e.category_id})),candidatesTruncated:candidates.length>50,
  link,canLink:net>0&&net<=MAX_EXPENSE_MINOR&&!link&&!hasPayrollLiabilityDeduction(p.deduction_breakdown),glCertified:false as const,glBlocker:'PAYROLL_GL_EXPLICIT_REVIEW_REQUIRED' as const,
  categories:(await listCategories(tx,a.shopId)).categories.filter(c=>c.active)};
}
async function lock(tx:PoolClient,a:Actor,id:string){
 await tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text),hashtext($2::uuid::text))',[a.shopId,id]);
}
export async function readPayrollExpense(a:Actor,input:unknown){
 const {payrollId}=payrollExpenseRead.parse(input);
 return expenseRead(a,async tx=>{await session(tx,a);return snapshot(tx,a,payrollId);});
}
export async function linkPayrollExpense(a:Actor,input:unknown){
 const v=payrollExpenseLink.parse(input);
 return expenseWrite(a,async tx=>{await session(tx,a);await lock(tx,a,v.payrollId);
 const result=await idempotent(tx,a.shopId,v.requestId,'payroll_expense_link',v,async()=>{
 const p=await payroll(tx,a,v.payrollId),net=Number(p.net_minor),deductions=Number(p.deductions_minor);
 if(hasPayrollLiabilityDeduction(p.deduction_breakdown))expenseFail('PAYROLL_CLASSIFIED_ACCOUNTING_REQUIRED','Classified liabilities and advance recovery need separate accounting',409);
 if(await linked(tx,a,v.payrollId))expenseFail('PAYROLL_ALREADY_LINKED','Payroll already has an expense',409);
 if(net<=0||net>MAX_EXPENSE_MINOR)expenseFail('PAYROLL_AMOUNT_UNSUPPORTED','No payable amount or expense limit exceeded',409);
 if(v.deductionTreatment!==(deductions===0?'NONE':'NON_PAYABLE_REDUCTION'))expenseFail('PAYROLL_DEDUCTION_CLASSIFICATION_REQUIRED','Withholdings, tax and advances must be accounted for separately',409);
 let expenseId:string;
 if(v.mode==='CREATE'){
  if(v.spentOn.slice(0,7)!==p.period)expenseFail('PAYROLL_EXPENSE_PERIOD_MISMATCH','Expense date must be within payroll month',409);
  // The same payroll may have been manually entered in Expense already. Exact candidate matches require linking instead.
  const matches=await tx.query("SELECT e.id FROM public.expenses e WHERE e.shop_id=$1 AND e.status='ACTIVE' AND e.paid_to=$2 AND e.amount_minor=$3 AND to_char(e.spent_on,'YYYY-MM')=$4 AND NOT EXISTS(SELECT 1 FROM public.hr_payroll_expense_links l WHERE l.shop_id=e.shop_id AND l.expense_id=e.id)",[a.shopId,p.employee_name,net,p.period]);
  if(matches.rowCount)expenseFail('PAYROLL_EXISTING_EXPENSE_FOUND','Matching expense exists; link the existing record instead',409);
  const d=await createExpense(tx,a.shopId,a.id,{categoryId:v.categoryId,title:'Salary — '+p.period,paidTo:p.employee_name,note:'Payroll statement '+v.payrollId,amountMinor:net,spentOn:v.spentOn});
  expenseId=d.expense.id;
 }else expenseId=v.expenseId;
 await tx.query('INSERT INTO public.hr_payroll_expense_links(shop_id,payroll_id,expense_id,deduction_treatment,review_reason,actor_snapshot) VALUES($1,$2,$3,$4,$5,$6)',[a.shopId,v.payrollId,expenseId,v.deductionTreatment,v.reviewReason,a.id]);
 await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'EXPENSE_PAYROLL_LINKED',$3,$4)",[a.shopId,a.id,expenseId,JSON.stringify({payrollId:v.payrollId,mode:v.mode,deductionTreatment:v.deductionTreatment,reviewReason:v.reviewReason})]);
 return {payrollId:v.payrollId,expenseId};
 });await session(tx,a);return {...result,snapshot:await snapshot(tx,a,v.payrollId)};});
}
export async function payPayrollExpense(a:Actor,input:unknown){
 const v=payrollExpensePayment.parse(input);
 return expenseWrite(a,async tx=>{await session(tx,a);await lock(tx,a,v.payrollId);
 const result=await idempotent(tx,a.shopId,v.requestId,'payroll_expense_payment',v,async()=>{
 await payroll(tx,a,v.payrollId);const link=await linked(tx,a,v.payrollId);
 if(link?.reversed)expenseFail('PAYROLL_REVERSED','Reversed payroll cannot receive payment',409);
 if(!link)expenseFail('PAYROLL_EXPENSE_REQUIRED','Link canonical expense first',409);
 const locked=await tx.query('SELECT paid_minor FROM public.expenses WHERE shop_id=$1 AND id=$2 FOR UPDATE',[a.shopId,link.expense.id]);
 if(Number(locked.rows[0]?.paid_minor)!==v.expectedPaidMinor)expenseFail('PAYROLL_PAYMENT_STALE','Payment status changed; refresh and verify',409);
 const prior=(await tx.query('SELECT id FROM public.expense_payments WHERE shop_id=$1 AND expense_id=$2',[a.shopId,link.expense.id])).rows.map(r=>r.id);
 const detail=await recordPayment(tx,a.shopId,a.id,link.expense.id,v.payment);
 const added=detail.payments.filter(p=>!prior.includes(p.id));
 if(added.length!==1)expenseFail('PAYROLL_PAYMENT_EVIDENCE_MISMATCH','Unexpected payment evidence',409);
 return {payrollId:v.payrollId,expenseId:link.expense.id,paymentId:added[0].id};
 });await session(tx,a);return {...result,snapshot:await snapshot(tx,a,v.payrollId)};});
}
