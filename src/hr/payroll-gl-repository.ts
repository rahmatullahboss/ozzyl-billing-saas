import {z} from 'zod';
import {type ShopActor} from '../auth.js';
import {HttpError} from '../http-error.js';
import {scopedHrPayrollTx} from './payroll-writer.js';
import {requireOwner} from './payroll-repository.js';
type Actor=ShopActor&{sessionTokenHash:string};
const uuid=z.string().uuid();
const readSchema=z.strictObject({payrollId:uuid,paymentId:uuid.optional()});
const writeSchema=readSchema.extend({requestId:uuid,reviewDigest:z.string().regex(/^[0-9a-f]{64}$/),reason:z.string().trim().min(8).max(300),confirmedSourceAndOpeningOverlap:z.literal(true)});
function sqlError(e:unknown):never{
 const code=(e as {code?:string})?.code;
 if(code==='42501')throw new HttpError(403,'GL_PAYROLL_OWNER_REVOKED','মালিকের অনুমতি পরিবর্তিত হয়েছে');
 if(code==='40001'||code==='23514'||code==='23505'||code==='23503')throw new HttpError(409,'GL_PAYROLL_REVIEW_CONFLICT','উৎস, mapping অথবা হিসাবের সময়কাল পুনরায় যাচাই করুন');
 throw e;
}
async function withOwner<T>(a:Actor,token:string,callback:(tx:import('pg').PoolClient)=>Promise<T>){
 if(!token||token.length>256)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন প্রয়োজন');
 return scopedHrPayrollTx(a,requireOwner,async tx=>{
  await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[token]);
  try{return await callback(tx);}catch(e){sqlError(e);}
 });
}
export async function reviewPayrollGl(a:Actor,token:string,input:unknown){
 const v=readSchema.parse(input);
 return withOwner(a,token,async tx=>(await tx.query('SELECT public.g17_payroll_gl_review($1,$2,$3) AS review',[a.shopId,v.payrollId,v.paymentId??null])).rows[0].review);
}
export async function confirmPayrollGl(a:Actor,token:string,input:unknown){
 const v=writeSchema.parse(input);
 return withOwner(a,token,async tx=>(await tx.query('SELECT public.g17_payroll_gl_confirm($1,$2,$3,$4,$5,$6) AS receipt',[a.shopId,v.payrollId,v.paymentId??null,v.requestId,v.reviewDigest,v.reason])).rows[0].receipt);
}
