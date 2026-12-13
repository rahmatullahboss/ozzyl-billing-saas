import type {PoolClient} from 'pg';
import {HttpError} from '../http-error.js';
type Projection={shopId:string;from:string;to:string;legacyExpenseMinor:string;legacyPaidMinor:string;legacyPayrollReversalMinor:string;legacyPayrollReturnedMinor:string;classified:{salaryAccrualMinor:string;salaryPaidMinor:string;advanceDisbursedMinor:string;taxRemittedMinor:string;statutoryRemittedMinor:string};combinedExpenseMinor:string;combinedRecordedOutflowMinor:string;recordedOutflowByMethod:Record<string,string>;classifiedEventCount:number;glCertified:false;bankSettlementVerified:false};
const exact=(s:unknown):s is string=>typeof s==='string'&&/^(0|-?[1-9]\d*)$/.test(s);
const fail=()=>new HttpError(409,'HR_FINANCE_REPORT_UNVERIFIED','সমন্বিত Payroll হিসাব যাচাই করা যায়নি');
export async function hrFinanceProjectionTx(tx:PoolClient,shop:string,from:string,to:string):Promise<Projection|null>{
 // Budget plans can extend into the future. Only actual business dates as of
 // this snapshot are reported; no scheduled salary or advance is fabricated.
 const dates=(await tx.query<{end:string}>("SELECT to_char(LEAST($1::date,(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date),'YYYY-MM-DD') AS end",[to])).rows[0];
 if(!dates||dates.end<from)return null;
 const end=dates.end;
 const capability=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g17_hr_finance_period_report(uuid,date,date)') IS NOT NULL AND to_regclass('public.hr_legacy_payroll_reversals') IS NOT NULL AND has_function_privilege(current_user,'public.g17_hr_finance_period_report(uuid,date,date)','EXECUTE') AS ready")).rows[0]?.ready;
 if(!capability){const installed=(await tx.query<{installed:boolean}>("SELECT to_regclass('public.hr_classified_finance_events') IS NOT NULL AS installed")).rows[0]?.installed;if(installed)throw fail();return null;}
 const affected=(await tx.query<{present:boolean}>("SELECT EXISTS(SELECT 1 FROM public.hr_classified_finance_events WHERE shop_id=$1 AND effective_day BETWEEN $2::date AND $3::date) OR EXISTS(SELECT 1 FROM public.hr_legacy_payroll_reversals WHERE shop_id=$1 AND effective_day BETWEEN $2::date AND $3::date) AS present",[shop,from,end])).rows[0]?.present;
 if(!affected)return null;
 let r:Projection;
 try{r=(await tx.query('SELECT public.g17_hr_finance_period_report($1,$2::date,$3::date) AS report',[shop,from,end])).rows[0].report;}
 catch(e){if(['42501','23514'].includes((e as {code?:string}).code??''))throw fail();throw e;}
 if(!r||r.shopId!==shop||r.from!==from||r.to!==end||r.glCertified!==false||r.bankSettlementVerified!==false||!r.classified||!r.recordedOutflowByMethod)throw fail();
 const c=r.classified;
 const vals=[r.legacyExpenseMinor,r.legacyPaidMinor,r.legacyPayrollReversalMinor,r.legacyPayrollReturnedMinor,r.combinedExpenseMinor,r.combinedRecordedOutflowMinor,c.salaryAccrualMinor,c.salaryPaidMinor,c.advanceDisbursedMinor,c.taxRemittedMinor,c.statutoryRemittedMinor,...Object.values(r.recordedOutflowByMethod)];
 if(!vals.every(exact))throw fail();
 const sum=(values:string[])=>values.reduce((n,x)=>n+BigInt(x),0n);
 if(sum([r.legacyExpenseMinor,c.salaryAccrualMinor])-BigInt(r.legacyPayrollReversalMinor)!==BigInt(r.combinedExpenseMinor)
 ||sum([r.legacyPaidMinor,c.salaryPaidMinor,c.advanceDisbursedMinor,c.taxRemittedMinor,c.statutoryRemittedMinor])-BigInt(r.legacyPayrollReturnedMinor)!==BigInt(r.combinedRecordedOutflowMinor)
 ||sum(Object.values(r.recordedOutflowByMethod))!==BigInt(r.combinedRecordedOutflowMinor))throw fail();
 return r;
}
