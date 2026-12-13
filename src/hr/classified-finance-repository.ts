import {z} from 'zod';
import type {ShopActor} from '../auth.js';
import {HttpError} from '../http-error.js';
import {scopedHrPayrollTx} from './payroll-writer.js';
import {requireOwner} from './payroll-repository.js';
type Actor=ShopActor&{sessionTokenHash:string};
const uuid=z.string().uuid();
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const t=Date.parse(v+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;});
const method=z.enum(['CASH','MANUAL_BANK','MANUAL_MOBILE']);
const read=z.strictObject({employeeId:uuid,payrollId:uuid.optional()});
const command=z.strictObject({employeeId:uuid,kind:z.enum(['ACCRUAL','ADVANCE_ISSUE','SALARY_PAYMENT','TAX_REMIT','STAT_REMIT','REVERSE']),payrollId:uuid.optional(),originalEventId:uuid.optional(),effectiveDay:day,amountMinor:z.number().int().safe().min(1).max(1000000000000).optional(),method:method.optional(),reference:z.string().trim().min(1).max(160).optional()});
const confirm=command.extend({requestId:uuid,reviewDigest:z.string().regex(/^[0-9a-f]{64}$/),reason:z.string().trim().min(8).max(300),confirmedSourceAndOpeningOverlap:z.literal(true)});
function args(a:Actor,v:z.infer<typeof command>){return [a.shopId,v.employeeId,v.kind,v.payrollId??null,v.originalEventId??null,v.effectiveDay,v.amountMinor??null,v.method??null,v.reference??null];}
async function withOwner<T>(a:Actor,token:string,callback:(tx:import('pg').PoolClient)=>Promise<T>){
 if(!token||token.length>256)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন প্রয়োজন');
 return scopedHrPayrollTx(a,requireOwner,async tx=>{
  await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[token]);
  try{return await callback(tx);}catch(e){const code=(e as {code?:string}).code;
   if(code==='42501')throw new HttpError(403,'HR_FINANCE_OWNER_REVOKED','Owner authorization required');
   if(['40001','23514','23505','23503'].includes(code??''))throw new HttpError(409,'HR_FINANCE_REVIEW_CONFLICT','Review source, balance, reference, mapping and accounting date');
   throw e;}
 });
}
export async function readHrFinance(a:Actor,token:string,input:unknown){const v=read.parse(input);return withOwner(a,token,async tx=>(await tx.query('SELECT public.g17_hr_finance_snapshot($1,$2,$3) AS result',[a.shopId,v.employeeId,v.payrollId??null])).rows[0].result);}
export async function reviewHrFinance(a:Actor,token:string,input:unknown){const v=command.parse(input);return withOwner(a,token,async tx=>(await tx.query('SELECT public.g17_hr_finance_review($1,$2,$3,$4,$5,$6::date,$7,$8,$9) AS result',args(a,v))).rows[0].result);}
export async function confirmHrFinance(a:Actor,token:string,input:unknown){const v=confirm.parse(input);return withOwner(a,token,async tx=>(await tx.query('SELECT public.g17_hr_finance_confirm($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$12,$13) AS result',[...args(a,v),v.requestId,v.reviewDigest,v.reason,v.confirmedSourceAndOpeningOverlap])).rows[0].result);}

const periodReport=z.strictObject({from:day,to:day}).refine(v=>v.from<=v.to&&(Date.parse(v.to)-Date.parse(v.from))<=366*86400000);
export async function readHrFinanceReport(a:Actor,token:string,input:unknown){const v=periodReport.parse(input);return withOwner(a,token,async tx=>(await tx.query('SELECT public.g17_hr_finance_period_report($1,$2::date,$3::date) AS result',[a.shopId,v.from,v.to])).rows[0].result);}

const legacyRead=z.strictObject({payrollId:uuid});
const legacyCommand=legacyRead.extend({effectiveDay:day,returns:z.array(z.strictObject({paymentId:uuid,method,amountMinor:z.string().regex(/^[1-9]\d{0,12}$/),reference:z.string().trim().min(1).max(160)})).max(100)});
const legacyConfirm=legacyCommand.extend({requestId:uuid,reviewDigest:z.string().regex(/^[0-9a-f]{64}$/),reason:z.string().trim().min(8).max(300),confirmedActualReturn:z.literal(true)});
export async function readLegacyReversal(a:Actor,token:string,input:unknown){const v=legacyRead.parse(input);return withOwner(a,token,async tx=>(await tx.query('SELECT public.g17_hr_legacy_reversal_status($1,$2) AS result',[a.shopId,v.payrollId])).rows[0].result);}
export async function reviewLegacyReversal(a:Actor,token:string,input:unknown){const v=legacyCommand.parse(input);return withOwner(a,token,async tx=>(await tx.query('SELECT public.g17_hr_legacy_reversal_review($1,$2,$3::date,$4::jsonb) AS result',[a.shopId,v.payrollId,v.effectiveDay,JSON.stringify(v.returns)])).rows[0].result);}
export async function confirmLegacyReversal(a:Actor,token:string,input:unknown){const v=legacyConfirm.parse(input);return withOwner(a,token,async tx=>(await tx.query('SELECT public.g17_hr_legacy_reversal_confirm($1,$2,$3::date,$4::jsonb,$5,$6,$7,$8) AS result',[a.shopId,v.payrollId,v.effectiveDay,JSON.stringify(v.returns),v.requestId,v.reviewDigest,v.reason,v.confirmedActualReturn])).rows[0].result);}
