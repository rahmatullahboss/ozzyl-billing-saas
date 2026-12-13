import {readHrFinance,reviewHrFinance,confirmHrFinance,readHrFinanceReport,readLegacyReversal,reviewLegacyReversal,confirmLegacyReversal} from './classified-finance-repository.js';
import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,cookieName,sessionTokenHash} from '../auth.js';
import {readPayroll,savePayroll,readPayrollMonth,savePayrollBatch,reopenPayroll,readPayrollHistory,previewStaffCommission,applyStaffCommission} from './payroll-repository.js';
import {readPayrollExpense,linkPayrollExpense,payPayrollExpense} from './payroll-expense-repository.js';
import {reviewPayrollGl,confirmPayrollGl} from './payroll-gl-repository.js';
import {readSalaryPlan,saveSalaryPlan} from './salary-plan-repository.js';
const params=z.strictObject({shopId:z.string().uuid()});
async function actor(request:FastifyRequest,shopId:string,write:boolean){
 if(!await actorFromRequest(request))throw Object.assign(Error('NOT_AUTHENTICATED'),{statusCode:401,code:'NOT_AUTHENTICATED'});
 const m=await shopActor(request,shopId);if(!m||m.role!=='OWNER'||(write&&!activeSubscription(m)))throw Object.assign(Error('FORBIDDEN'),{statusCode:403,code:'FORBIDDEN'});
 return {...m,sessionTokenHash:sessionTokenHash(request.cookies[cookieName]??'')};
}
async function guarded(reply:FastifyReply,run:()=>Promise<unknown>){
 reply.header('cache-control','no-store');
 try{return await run();}catch(e){if(e instanceof ZodError)return reply.code(422).send({code:'VALIDATION_ERROR'});
 const err=e as {code?:string;statusCode?:number};
 if(err?.code==='23505'||err?.code==='23514'||err?.code==='23503'||err?.code==='40001')return reply.code(409).send({code:'PAYROLL_EVIDENCE_CONFLICT'});
 if(err?.statusCode&&[401,403,404,409,422,503].includes(err.statusCode))return reply.code(err.statusCode).send({code:err.code});throw e;}
}
export function registerHrPayrollRoutes(app:FastifyInstance){
 const path='/api/shops/:shopId/hr/payroll';
 app.get(path+'/legacy-reversal',(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return readLegacyReversal(await actor(request,shopId,true),request.cookies[cookieName]??'',request.query);}));
 app.post(path+'/legacy-reversal/review',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return reviewLegacyReversal(await actor(request,shopId,true),request.cookies[cookieName]??'',request.body);}));
 app.put(path+'/legacy-reversal',{config:{rateLimit:{max:12,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return confirmLegacyReversal(await actor(request,shopId,true),request.cookies[cookieName]??'',request.body);}));
 app.get(path+'/finance-report',(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return readHrFinanceReport(await actor(request,shopId,true),request.cookies[cookieName]??'',request.query);}));
 app.get(path+'/classified-finance',(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return readHrFinance(await actor(request,shopId,true),request.cookies[cookieName]??'',request.query);}));
 app.post(path+'/classified-finance/review',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return reviewHrFinance(await actor(request,shopId,true),request.cookies[cookieName]??'',request.body);}));
 app.put(path+'/classified-finance',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return confirmHrFinance(await actor(request,shopId,true),request.cookies[cookieName]??'',request.body);}));
 app.get(path+'/salary-plan',(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return readSalaryPlan(await actor(request,shopId,false),request.query);}));
 app.put(path+'/salary-plan',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return saveSalaryPlan(await actor(request,shopId,true),request.cookies[cookieName]??'',request.body);}));
 app.post(path+'/commission/preview',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return previewStaffCommission(await actor(request,shopId,true),request.cookies[cookieName]??'',request.body);}));
 app.put(path+'/commission',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return applyStaffCommission(await actor(request,shopId,true),request.cookies[cookieName]??'',request.body);}));
 app.get(path+'/gl',(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return reviewPayrollGl(await actor(request,shopId,true),request.cookies[cookieName]??'',request.query);}));
 app.put(path+'/gl',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return confirmPayrollGl(await actor(request,shopId,true),request.cookies[cookieName]??'',request.body);}));
 app.get(path+'/history',(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return readPayrollHistory(await actor(request,shopId,false),request.query);}));
 app.put(path+'/correction',{config:{rateLimit:{max:12,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return reopenPayroll(await actor(request,shopId,true),request.body);}));
 app.get(path+'/month',(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return readPayrollMonth(await actor(request,shopId,false),request.query);}));
 app.put(path+'/batch',{config:{rateLimit:{max:12,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return savePayrollBatch(await actor(request,shopId,true),request.body,request.cookies[cookieName]??'');}));
 app.get(path+'/expense',(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return readPayrollExpense(await actor(request,shopId,false),request.query);}));
 app.put(path+'/expense',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return linkPayrollExpense(await actor(request,shopId,true),request.body);}));
 app.put(path+'/expense/payment',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return payPayrollExpense(await actor(request,shopId,true),request.body);}));
 app.get(path,(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return readPayroll(await actor(request,shopId,false),request.query);}));
 for(const approve of [false,true])app.put(path+(approve?'/approve':''),{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{const {shopId}=params.parse(request.params);return savePayroll(await actor(request,shopId,true),request.body,approve,request.cookies[cookieName]??'');}));
}
