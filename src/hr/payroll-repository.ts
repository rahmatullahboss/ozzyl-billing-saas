import {samePayrollDeductionBreakdown} from '../../shared/hr-payroll-preview.js';
import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {scopedHrPayrollTx} from './payroll-writer.js';
import {payrollReadSchema,payrollDraftSchema,payrollApproveSchema,payrollMonthSchema,payrollBatchSchema,payrollCorrectionSchema,payrollHistorySchema,payrollCommissionPreviewSchema,payrollCommissionApplySchema} from './payroll-schema.js';
type Actor={shopId:string;id:string;role:string;active:boolean;sessionTokenHash:string};
function fail(statusCode:number,code:string):never{throw Object.assign(Error(code),{statusCode,code});}
export async function requireOwner(tx:PoolClient,a:Actor,write:boolean){
 if(a.role!=='OWNER'||!a.active||!/^[a-f0-9]{64}$/.test(a.sessionTokenHash))fail(403,'PAYROLL_OWNER_REQUIRED');
 const r=await tx.query(`SELECT 1 FROM public.sessions s JOIN public.users u ON u.id=s.user_id JOIN public.memberships m ON m.user_id=s.user_id JOIN public.shops sh ON sh.id=m.shop_id
 WHERE s.token_hash=$1 AND s.user_id=$2 AND s.expires_at>clock_timestamp() AND u.email_verified_at IS NOT NULL AND m.shop_id=$3 AND m.role='OWNER' AND m.active=true AND m.invite_revoked_at IS NULL AND (NOT $4::boolean OR (sh.subscription_disabled_at IS NULL AND (sh.subscription_mode='ONGOING' OR sh.active_until>clock_timestamp()))) LIMIT 1`,[a.sessionTokenHash,a.id,a.shopId,write]);
 if(!r.rows[0])fail(403,'PAYROLL_OWNER_REVOKED');
}
const cols="id,shop_id,employee_id,to_char(period,'YYYY-MM') AS period,revision,request_id,status,employee_name,base_minor,earnings_minor,deductions_minor,reason,actor_snapshot,created_at,corrects_id,commission_review,commission_applied,deduction_breakdown";
function map(r:any){const base=Number(r.base_minor),earnings=Number(r.earnings_minor),deductions=Number(r.deductions_minor);return {id:r.id,shopId:r.shop_id,employeeId:r.employee_id,period:r.period,revision:r.revision,requestId:r.request_id,status:r.status,employeeName:r.employee_name,baseSalaryMinor:base,additionalEarningsMinor:earnings,deductionsMinor:deductions,grossMinor:base+earnings,netMinor:base+earnings-deductions,reason:r.reason,actorId:r.actor_snapshot,createdAt:r.created_at,correctsId:r.corrects_id??null,commissionReview:r.commission_review??null,commissionApplied:r.commission_applied===true,deductionBreakdown:r.deduction_breakdown??null,postingAllowed:false as const,paid:false as const};}
async function current(tx:PoolClient,a:Actor,employeeId:string,period:string){const q=await tx.query('SELECT '+cols+' FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2 AND period=$3::date ORDER BY revision DESC LIMIT 1',[a.shopId,employeeId,period+'-01']);return q.rows[0]?map(q.rows[0]):null;}
export async function readPayroll(a:Actor,input:unknown){
 const v=payrollReadSchema.parse(input);
 return scopedTx(a.shopId,async tx=>{await requireOwner(tx,a,false);const e=await tx.query('SELECT id FROM public.hr_employees WHERE shop_id=$1 AND id=$2',[a.shopId,v.employeeId]);if(!e.rows[0])fail(404,'EMPLOYEE_NOT_FOUND');const record=await current(tx,a,v.employeeId,v.period);const linked=record?.status==='APPROVED'?(await tx.query('SELECT 1 FROM public.hr_payroll_expense_links l WHERE l.shop_id=$1 AND l.payroll_id=$2 AND NOT EXISTS(SELECT 1 FROM public.hr_legacy_payroll_reversals r WHERE r.shop_id=l.shop_id AND r.payroll_id=l.payroll_id)',[a.shopId,record.id])).rowCount:0;const classified=record?.status==='APPROVED'?(await tx.query("SELECT 1 FROM public.hr_classified_finance_events e WHERE e.shop_id=$1 AND e.payroll_id=$2 AND e.kind='ACCRUAL' AND NOT EXISTS(SELECT 1 FROM public.hr_classified_finance_events r WHERE r.shop_id=e.shop_id AND r.reverses_id=e.id)",[a.shopId,record.id])).rowCount:0;return {shopId:a.shopId,...v,record,canReopen:record?.status==='APPROVED'&&!linked&&!classified};},{readOnly:true});
}
async function savePayrollTx(tx:PoolClient,a:Actor,input:unknown,approve:boolean){
 const v=approve?payrollApproveSchema.parse(input):payrollDraftSchema.parse(input);
 const draft=approve?null:payrollDraftSchema.parse(input);
 await tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text),hashtext($2::uuid::text))',[a.shopId,v.employeeId]);
 const prior=await tx.query('SELECT '+cols+' FROM public.hr_payroll_revisions WHERE shop_id=$1 AND request_id=$2',[a.shopId,v.requestId]);
 if(prior.rows[0]){
 const r=map(prior.rows[0]);const previous=(await tx.query('SELECT deduction_breakdown FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2 AND period=$3::date AND revision=$4',[a.shopId,v.employeeId,v.period+'-01',v.expectedRevision])).rows[0]?.deduction_breakdown??null; if(!samePayrollDeductionBreakdown(r.deductionBreakdown,draft?.deductionBreakdown??previous))fail(409,'PAYROLL_REQUEST_CONFLICT');if(r.employeeId!==v.employeeId||r.period!==v.period||r.revision!==v.expectedRevision+1||r.actorId!==a.id||r.status!==(approve?'APPROVED':'DRAFT')||r.correctsId!==null||r.commissionApplied||r.reason!==v.reason||draft&&(r.baseSalaryMinor!==draft.baseSalaryMinor||r.additionalEarningsMinor!==draft.additionalEarningsMinor||r.deductionsMinor!==draft.deductionsMinor))fail(409,'PAYROLL_REQUEST_CONFLICT');return r;
 }
 const old=await current(tx,a,v.employeeId,v.period);
 if(old?.status==='APPROVED')fail(409,'PAYROLL_LOCKED');
 if((old?.revision??0)!==v.expectedRevision)fail(409,'PAYROLL_STALE_REVISION');
 if(approve&&!old)fail(409,'PAYROLL_DRAFT_REQUIRED');
 const emp=await tx.query('SELECT name,status,join_date::text AS join_date FROM public.hr_employees WHERE shop_id=$1 AND id=$2',[a.shopId,v.employeeId]);
 if(!emp.rows[0])fail(404,'EMPLOYEE_NOT_FOUND');
 if(String(emp.rows[0].join_date).slice(0,7)>v.period)fail(409,'PAYROLL_BEFORE_JOIN');
 // Explicitly reviewed amounts for this month, never inferred historical salary.
 const amounts=draft??old!;
 const breakdown=draft?.deductionBreakdown??old?.deductionBreakdown??null;
 if(draft&&!draft.deductionBreakdown&&old?.deductionBreakdown&&draft.deductionsMinor!==old.deductionsMinor)fail(409,'PAYROLL_DEDUCTION_CLASSIFICATION_REQUIRED');
 const q=await tx.query('INSERT INTO public.hr_payroll_revisions(shop_id,employee_id,period,revision,request_id,status,employee_name,base_minor,earnings_minor,deductions_minor,reason,actor_snapshot,commission_review,deduction_breakdown) VALUES($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING '+cols,[a.shopId,v.employeeId,v.period+'-01',v.expectedRevision+1,v.requestId,approve?'APPROVED':'DRAFT',approve?old!.employeeName:emp.rows[0].name,amounts.baseSalaryMinor,amounts.additionalEarningsMinor,amounts.deductionsMinor,v.reason,a.id,old?.commissionReview??null,breakdown]);return map(q.rows[0]);
}
async function payrollBearer(tx:PoolClient,token:string){if(!token||token.length>256)fail(401,'NOT_AUTHENTICATED');await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[token]);}
export async function savePayroll(a:Actor,input:unknown,approve:boolean,token:string){
 return scopedHrPayrollTx(a,requireOwner,async tx=>{await payrollBearer(tx,token);return savePayrollTx(tx,a,input,approve);});
}
export async function readPayrollMonth(a:Actor,input:unknown){
 const v=payrollMonthSchema.parse(input);
 return scopedTx(a.shopId,async tx=>{await requireOwner(tx,a,false);
 const q=await tx.query(`SELECT e.id AS employee_key,e.name AS current_name,e.status AS employee_status,e.base_salary_minor AS current_base,e.join_date::text AS join_date,s.base_minor AS effective_base,to_char(s.effective_month,'YYYY-MM') AS salary_effective_month,r.* FROM public.hr_employees e LEFT JOIN LATERAL(SELECT base_minor,effective_month FROM public.hr_salary_plan_revisions WHERE shop_id=e.shop_id AND employee_id=e.id AND effective_month<=$2::date ORDER BY effective_month DESC,revision DESC LIMIT 1) s ON true LEFT JOIN LATERAL(SELECT ${cols} FROM public.hr_payroll_revisions WHERE shop_id=e.shop_id AND employee_id=e.id AND period=$2::date ORDER BY revision DESC LIMIT 1) r ON true WHERE e.shop_id=$1 AND ($3::uuid IS NULL OR e.id>$3::uuid) AND e.join_date<($2::date+interval '1 month') ORDER BY e.id LIMIT 51`,[a.shopId,v.period+'-01',v.afterEmployeeId??null]);
 const rows=q.rows.slice(0,50).map(e=>({employeeId:e.employee_key,employeeName:e.current_name,employeeStatus:e.employee_status,joinDate:e.join_date,currentBaseMinor:e.current_base===null?null:Number(e.current_base),effectiveBaseMinor:e.effective_base===null?null:Number(e.effective_base),salaryEffectiveMonth:e.salary_effective_month,record:e.id?map(e):null}));
 return {shopId:a.shopId,period:v.period,rows,nextEmployeeId:q.rows.length>50?rows.at(-1)!.employeeId:null};
 },{readOnly:true});
}
export async function savePayrollBatch(a:Actor,input:unknown,token:string){
 const v=payrollBatchSchema.parse(input);const items=[...v.items].sort((x,y)=>x.employeeId.toLowerCase().localeCompare(y.employeeId.toLowerCase()));
 return scopedHrPayrollTx(a,requireOwner,async tx=>{
 await payrollBearer(tx,token);
 // Acquire all employee locks in a consistent order before checking replay or writing.
 for(const item of items)await tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text),hashtext($2::uuid::text))',[a.shopId,item.employeeId]);
 const existing=await tx.query('SELECT count(*)::int AS n FROM public.hr_payroll_revisions WHERE shop_id=$1 AND request_id=ANY($2::uuid[])',[a.shopId,items.map(i=>i.requestId)]);
 if(existing.rows[0].n!==0&&existing.rows[0].n!==items.length)fail(409,'PAYROLL_BATCH_MIXED_REPLAY');
 const records=[];for(const item of items)records.push(await savePayrollTx(tx,a,item,v.mode==='APPROVE'));
 return {shopId:a.shopId,period:v.period,mode:v.mode,records,replayed:existing.rows[0].n===items.length};
 });
}
export async function readPayrollHistory(a:Actor,input:unknown){
 const v=payrollHistorySchema.parse(input);
 return scopedTx(a.shopId,async tx=>{
 await requireOwner(tx,a,false);
 const latest=await current(tx,a,v.employeeId,v.period);
 const q=await tx.query('SELECT '+cols+' FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2 AND period=$3::date AND ($4::integer IS NULL OR revision<$4) ORDER BY revision DESC LIMIT 101',[a.shopId,v.employeeId,v.period+'-01',v.beforeRevision??null]);
 const rows=q.rows.slice(0,100).map(r=>({...map(r),superseded:r.id!==latest?.id}));
 return {shopId:a.shopId,employeeId:v.employeeId,period:v.period,rows,nextBeforeRevision:q.rows.length>100?rows.at(-1)!.revision:null};
 },{isolation:'REPEATABLE READ',readOnly:true});
}
export async function reopenPayroll(a:Actor,input:unknown){
 const v=payrollCorrectionSchema.parse(input);
 return scopedHrPayrollTx(a,requireOwner,async tx=>{
 await tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text),hashtext($2::uuid::text))',[a.shopId,v.employeeId]);
 const prior=await tx.query('SELECT '+cols+' FROM public.hr_payroll_revisions WHERE shop_id=$1 AND request_id=$2',[a.shopId,v.requestId]);
 if(prior.rows[0]){
 const r=map(prior.rows[0]);if(r.employeeId!==v.employeeId||r.period!==v.period||r.revision!==v.expectedRevision+1||r.actorId!==a.id||r.status!=='DRAFT'||r.correctsId!==v.approvedId||r.reason!==v.reason)fail(409,'PAYROLL_CORRECTION_REQUEST_CONFLICT');return r;
 }
 const old=await current(tx,a,v.employeeId,v.period);
 if(!old||old.status!=='APPROVED'||old.id!==v.approvedId||old.revision!==v.expectedRevision)fail(409,'PAYROLL_CORRECTION_STALE');
 if((await tx.query('SELECT 1 FROM public.hr_payroll_expense_links l WHERE l.shop_id=$1 AND l.payroll_id=$2 AND NOT EXISTS(SELECT 1 FROM public.hr_legacy_payroll_reversals r WHERE r.shop_id=l.shop_id AND r.payroll_id=l.payroll_id)',[a.shopId,old.id])).rowCount)fail(409,'PAYROLL_CORRECTION_FINANCIALLY_LINKED');
 const q=await tx.query('INSERT INTO public.hr_payroll_revisions(shop_id,employee_id,period,revision,request_id,status,employee_name,base_minor,earnings_minor,deductions_minor,reason,actor_snapshot,corrects_id,commission_review,deduction_breakdown) VALUES($1,$2,$3::date,$4,$5,\'DRAFT\',$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING '+cols,[a.shopId,v.employeeId,v.period+'-01',v.expectedRevision+1,v.requestId,old.employeeName,old.baseSalaryMinor,old.additionalEarningsMinor,old.deductionsMinor,v.reason,a.id,old.id,old.commissionReview,old.deductionBreakdown]);return map(q.rows[0]);
 });
}
type CommissionInput=ReturnType<typeof payrollCommissionPreviewSchema.parse>;
async function commissionPreviewTx(tx:PoolClient,a:Actor,v:CommissionInput){
 try{return (await tx.query('SELECT public.g17_staff_commission_preview($1,$2,$3::date,$4,$5,$6) AS review',[a.shopId,v.employeeId,v.period+'-01',v.targetMinor,v.rateBps,v.basis])).rows[0].review;}
 catch(e){const code=(e as {code?:string})?.code;if(code==='42501')fail(403,'STAFF_COMMISSION_OWNER_REVOKED');if(code==='23514')fail(409,'STAFF_COMMISSION_SOURCE_NOT_READY');throw e;}
}
export async function previewStaffCommission(a:Actor,token:string,input:unknown){
 const v=payrollCommissionPreviewSchema.parse(input);
 return scopedHrPayrollTx(a,requireOwner,async tx=>{await payrollBearer(tx,token);return commissionPreviewTx(tx,a,v);});
}
export async function applyStaffCommission(a:Actor,token:string,input:unknown){
 const v=payrollCommissionApplySchema.parse(input);
 return scopedHrPayrollTx(a,requireOwner,async tx=>{
 await payrollBearer(tx,token);
 await tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text),hashtext($2::uuid::text))',[a.shopId,v.employeeId]);
 const prior=await tx.query('SELECT '+cols+' FROM public.hr_payroll_revisions WHERE shop_id=$1 AND request_id=$2',[a.shopId,v.requestId]);
 if(prior.rows[0]){
 const r=map(prior.rows[0]),c=r.commissionReview;
 const previous=await tx.query('SELECT id FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2 AND period=$3::date AND revision=$4',[a.shopId,v.employeeId,v.period+'-01',v.expectedRevision]);
 if(!r.commissionApplied||!c||r.employeeId!==v.employeeId||r.period!==v.period||r.revision!==v.expectedRevision+1||r.actorId!==a.id||r.status!=='DRAFT'||r.reason!==v.reason||previous.rows[0]?.id!==v.draftId||c.previewDigest!==v.previewDigest||c.targetMinor!==String(v.targetMinor)||c.rateBps!==v.rateBps||c.basis!==v.basis||r.additionalEarningsMinor!==v.otherEarningsMinor+Number(c.commissionMinor))fail(409,'STAFF_COMMISSION_REQUEST_CONFLICT');return r;
 }
 const old=await current(tx,a,v.employeeId,v.period);
 if(!old||old.status!=='DRAFT'||old.id!==v.draftId||old.revision!==v.expectedRevision)fail(409,'STAFF_COMMISSION_DRAFT_STALE');
 const snapshot=await commissionPreviewTx(tx,a,v);
 if(snapshot.previewDigest!==v.previewDigest)fail(409,'STAFF_COMMISSION_SOURCE_STALE');
 const earnings=v.otherEarningsMinor+Number(snapshot.commissionMinor);
 if(!Number.isSafeInteger(earnings)||earnings>1000000000000||old.deductionsMinor>old.baseSalaryMinor+earnings)fail(409,'STAFF_COMMISSION_EARNINGS_MISMATCH');
 const q=await tx.query("INSERT INTO public.hr_payroll_revisions(shop_id,employee_id,period,revision,request_id,status,employee_name,base_minor,earnings_minor,deductions_minor,reason,actor_snapshot,commission_review,commission_applied,deduction_breakdown) VALUES($1,$2,$3::date,$4,$5,'DRAFT',$6,$7,$8,$9,$10,$11,$12,true,$13) RETURNING "+cols,[a.shopId,v.employeeId,v.period+'-01',v.expectedRevision+1,v.requestId,old.employeeName,old.baseSalaryMinor,earnings,old.deductionsMinor,v.reason,a.id,snapshot,old.deductionBreakdown]);
 return map(q.rows[0]);
 });
}
