import {z} from 'zod';
import {scopedTx} from '../db.js';
import {scopedHrPayrollTx} from './payroll-writer.js';
import {requireOwner} from './payroll-repository.js';
import {hrEmployeeUuid,hrBaseSalaryMinor} from './employee-schema.js';
import {payrollPeriod} from './payroll-schema.js';
type Actor={shopId:string;id:string;role:string;active:boolean;sessionTokenHash:string};
const readSchema=z.strictObject({employeeId:hrEmployeeUuid,period:payrollPeriod});
const writeSchema=readSchema.extend({baseSalaryMinor:hrBaseSalaryMinor,expectedRevision:z.number().int().min(0).max(2147483646),requestId:hrEmployeeUuid,reason:z.string().trim().min(8).max(300)});
function fail(statusCode:number,code:string):never{throw Object.assign(Error(code),{statusCode,code});}
const cols="id,shop_id,employee_id,to_char(effective_month,'YYYY-MM') AS effective_month,revision,request_id,base_minor,reason,actor_snapshot,created_at";
function map(r:any){return {id:r.id,shopId:r.shop_id,employeeId:r.employee_id,effectiveMonth:r.effective_month,revision:r.revision,requestId:r.request_id,baseSalaryMinor:Number(r.base_minor),reason:r.reason,actorId:r.actor_snapshot,createdAt:r.created_at};}
export async function readSalaryPlan(a:Actor,input:unknown){
 const v=readSchema.parse(input);
 return scopedTx(a.shopId,async tx=>{
 await requireOwner(tx,a,false);
 const emp=await tx.query('SELECT id,join_date::text AS join_date FROM public.hr_employees WHERE shop_id=$1 AND id=$2',[a.shopId,v.employeeId]);
 if(!emp.rows[0])fail(404,'EMPLOYEE_NOT_FOUND');
 const effective=(await tx.query('SELECT '+cols+' FROM public.hr_salary_plan_revisions WHERE shop_id=$1 AND employee_id=$2 AND effective_month<=$3::date ORDER BY effective_month DESC,revision DESC LIMIT 1',[a.shopId,v.employeeId,v.period+'-01'])).rows[0];
 const history=(await tx.query('SELECT '+cols+' FROM public.hr_salary_plan_revisions WHERE shop_id=$1 AND employee_id=$2 ORDER BY effective_month DESC,revision DESC LIMIT 51',[a.shopId,v.employeeId])).rows;
 const next=(await tx.query('SELECT min(effective_month)::text AS month FROM public.hr_salary_plan_revisions WHERE shop_id=$1 AND employee_id=$2 AND effective_month>$3::date',[a.shopId,v.employeeId,v.period+'-01'])).rows[0].month;
 const locked=(await tx.query("SELECT 1 FROM public.hr_payroll_revisions WHERE shop_id=$1 AND employee_id=$2 AND status='APPROVED' AND period>=$3::date AND ($4::date IS NULL OR period<$4::date) LIMIT 1",[a.shopId,v.employeeId,v.period+'-01',next])).rowCount;
 const eligible=String(emp.rows[0].join_date).slice(0,7)<=v.period;
 return {shopId:a.shopId,...v,effective:eligible&&effective?map(effective):null,expectedRevision:effective?.effective_month===v.period?effective.revision:0,canChange:eligible&&!locked,nextEffectiveMonth:next?String(next).slice(0,7):null,history:history.slice(0,50).map(map),historyTruncated:history.length>50};
 },{isolation:'REPEATABLE READ',readOnly:true});
}
export async function saveSalaryPlan(a:Actor,token:string,input:unknown){
 const v=writeSchema.parse(input);
 if(!token||token.length>256)fail(401,'NOT_AUTHENTICATED');
 return scopedHrPayrollTx(a,requireOwner,async tx=>{
 await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[token]);
 try{return (await tx.query('SELECT public.g17_hr_salary_plan_put($1,$2,$3::date,$4,$5,$6,$7) AS record',[a.shopId,v.employeeId,v.period+'-01',v.baseSalaryMinor,v.expectedRevision,v.requestId,v.reason])).rows[0].record;}
 catch(e){const code=(e as {code?:string})?.code;if(code==='42501')fail(403,'SALARY_PLAN_OWNER_REVOKED');if(code==='40001'||code==='23514'||code==='23505')fail(409,'SALARY_PLAN_CONFLICT');throw e;}
 });
}
