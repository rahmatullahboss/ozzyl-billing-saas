import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {scopedHrPayrollTx} from './payroll-writer.js';
import {payrollReadSchema,payrollDraftSchema,payrollApproveSchema} from './payroll-schema.js';
type Actor={shopId:string;id:string;role:string;active:boolean;sessionTokenHash:string};
function fail(statusCode:number,code:string):never{throw Object.assign(Error(code),{statusCode,code});}
async function requireOwner(tx:PoolClient,a:Actor,write:boolean){
 if(a.role!=='OWNER'||!a.active||!/^[a-f0-9]{64}$/.test(a.sessionTokenHash))fail(403,'PAYROLL_OWNER_REQUIRED');
 const r=await tx.query(`SELECT 1 FROM public.sessions s JOIN public.users u ON u.id=s.user_id JOIN public.memberships m ON m.user_id=s.user_id JOIN public.shops sh ON sh.id=m.shop_id
 WHERE s.token_hash=$1 AND s.user_id=$2 AND s.expires_at>clock_timestamp() AND u.email_verified_at IS NOT NULL AND m.shop_id=$3 AND m.role='OWNER' AND m.active=true AND m.invite_revoked_at IS NULL AND (NOT $4::boolean OR (sh.subscription_disabled_at IS NULL AND (sh.subscription_mode='ONGOING' OR sh.active_until>clock_timestamp()))) LIMIT 1`,[a.sessionTokenHash,a.id,a.shopId,write]);
 if(!r.rows[0])fail(403,'PAYROLL_OWNER_REVOKED');
}
const cols="id,shop_id,employee_id,to_char(period,'YYYY-MM') AS period,revision,request_id,status,employee_name,base_minor,earnings_minor,deductions_minor,reason,actor_snapshot,created_at";
function map(r:any){const base=Number(r.base_minor),earnings=Number(r.earnings_minor),deductions=Number(r.deductions_minor);return {id:r.id,shopId:r.shop_id,employeeId:r.employee_id,period:r.period,revision:r.revision,requestId:r.request_id,status:r.status,employeeName:r.employee_name,baseSalaryMinor:base,additionalEarningsMinor:earnings,deductionsMinor:deductions,grossMinor:base+earnings,netMinor:base+earnings-deductions,reason:r.reason,actorId:r.actor_snapshot,createdAt:r.created_at,postingAllowed:false as const,paid:false as const};}
async function current(tx:PoolClient,a:Actor,employeeId:string,period:string){const q=await tx.query('SELECT '+cols+' FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2 AND period=$3::date ORDER BY revision DESC LIMIT 1',[a.shopId,employeeId,period+'-01']);return q.rows[0]?map(q.rows[0]):null;}
export async function readPayroll(a:Actor,input:unknown){
 const v=payrollReadSchema.parse(input);
 return scopedTx(a.shopId,async tx=>{await requireOwner(tx,a,false);const e=await tx.query('SELECT id FROM public.hr_employees WHERE shop_id=$1 AND id=$2',[a.shopId,v.employeeId]);if(!e.rows[0])fail(404,'EMPLOYEE_NOT_FOUND');return {shopId:a.shopId,...v,record:await current(tx,a,v.employeeId,v.period)};},{readOnly:true});
}
export async function savePayroll(a:Actor,input:unknown,approve:boolean){
 const v=approve?payrollApproveSchema.parse(input):payrollDraftSchema.parse(input);
 const draft=approve?null:payrollDraftSchema.parse(input);
 return scopedHrPayrollTx(a,requireOwner,async tx=>{
 await tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text),hashtext($2::uuid::text))',[a.shopId,v.employeeId]);
 const prior=await tx.query('SELECT '+cols+' FROM public.hr_payroll_revisions WHERE shop_id=$1 AND request_id=$2',[a.shopId,v.requestId]);
 if(prior.rows[0]){
 const r=map(prior.rows[0]);if(r.employeeId!==v.employeeId||r.period!==v.period||r.revision!==v.expectedRevision+1||r.actorId!==a.id||r.status!==(approve?'APPROVED':'DRAFT')||r.reason!==v.reason||draft&&(r.baseSalaryMinor!==draft.baseSalaryMinor||r.additionalEarningsMinor!==draft.additionalEarningsMinor||r.deductionsMinor!==draft.deductionsMinor))fail(409,'PAYROLL_REQUEST_CONFLICT');return r;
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
 const q=await tx.query('INSERT INTO public.hr_payroll_revisions(shop_id,employee_id,period,revision,request_id,status,employee_name,base_minor,earnings_minor,deductions_minor,reason,actor_snapshot) VALUES($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING '+cols,[a.shopId,v.employeeId,v.period+'-01',v.expectedRevision+1,v.requestId,approve?'APPROVED':'DRAFT',approve?old!.employeeName:emp.rows[0].name,amounts.baseSalaryMinor,amounts.additionalEarningsMinor,amounts.deductionsMinor,v.reason,a.id]);return map(q.rows[0]);
 });
}
