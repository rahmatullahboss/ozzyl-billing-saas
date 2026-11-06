import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import {z} from 'zod';
import type {ShopActor} from './auth.js';
import {makeCsv} from './csv.js';
import {
  expenseUuid,expenseCategoryInput,expenseCategoryUpdate,expenseCreateInput,
  expensePaymentInput,expenseMetadataInput,expenseVoidInput,
  expenseListQuery,expenseReportQuery,validateExpenseRange
} from './expense-schema.js';
import {
  expenseFail,expenseRead,expenseWrite,idempotent,listCategories,initializeCategories,
  createCategory,updateCategory,expenseDetail,createExpense,recordPayment,
  updateExpense,voidExpense,listExpenses,expenseReport,expenseExport
} from './expense-repository.js';

export interface ExpenseRouteDeps {
  requireShop:(request:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
  requireActive:(actor:ShopActor)=>void;
}
const shopParams=z.object({shopId:expenseUuid});
const categoryParams=shopParams.extend({categoryId:expenseUuid});
const expenseParams=shopParams.extend({expenseId:expenseUuid});
function requestKey(request:FastifyRequest){
  const key=request.headers['idempotency-key'];
  if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
    expenseFail('IDEMPOTENCY_REQUIRED','নিরাপদ Idempotency-Key দিন',422);
  return key;
}
function databaseError(error:unknown):never{
  const code=(error as {code?:string})?.code;
  if(code==='23505')expenseFail('DUPLICATE_CATEGORY','এই নামে ক্যাটাগরি আগেই আছে',409);
  if(code==='23503')expenseFail('INVALID_REFERENCE','দোকানের তথ্য মেলেনি',422);
  if(code==='23514'||code==='22003'||code==='22008')expenseFail('INVALID_EXPENSE','খরচের তথ্য সঠিক নয়',422);
  throw error;
}
async function mutation<T extends object>(
  actor:ShopActor,key:string,operation:string,body:unknown,
  action:(tx:import('pg').PoolClient)=>Promise<T>
):Promise<T&{replayed:boolean}>{
  try {
    return await expenseWrite(actor,tx=>idempotent(tx,actor.shopId,key,operation,body,()=>action(tx)));
  }catch(error){return databaseError(error);}
}
async function owner(req:FastifyRequest,shopId:string,deps:ExpenseRouteDeps,write=false){
  const actor=await deps.requireShop(req,shopId,true);
  // This checks membership server side even if a caller submits a shopId from another shop.
  if(actor.shopId!==shopId||actor.role!=='OWNER')expenseFail('FORBIDDEN','মালিকের অনুমতি নেই',403);
  if(write)deps.requireActive(actor);
  return actor;
}
export function registerExpenseRoutes(app:FastifyInstance,deps:ExpenseRouteDeps):void{
  app.get('/api/shops/:shopId/expense-categories',async req=>{
    const {shopId}=shopParams.parse(req.params),actor=await owner(req,shopId,deps);
    return expenseRead(actor,tx=>listCategories(tx,shopId));
  });
  app.post('/api/shops/:shopId/expense-categories/initialize',async req=>{
    const {shopId}=shopParams.parse(req.params),actor=await owner(req,shopId,deps,true);
    const key=requestKey(req);
    const empty=z.strictObject({}).parse(req.body??{});
    return mutation(actor,key,'categories_initialize',empty,tx=>initializeCategories(tx,shopId,actor.id));
  });
  app.post('/api/shops/:shopId/expense-categories',async(req,reply)=>{
    const {shopId}=shopParams.parse(req.params),actor=await owner(req,shopId,deps,true);
    const key=requestKey(req),body=expenseCategoryInput.parse(req.body);
    const result=await mutation(actor,key,'category_create',body,tx=>createCategory(tx,shopId,actor.id,body.name));
    return reply.code(result.replayed?200:201).send(result);
  });
  app.patch('/api/shops/:shopId/expense-categories/:categoryId',async req=>{
    const {shopId,categoryId}=categoryParams.parse(req.params),actor=await owner(req,shopId,deps,true);
    const key=requestKey(req),body=expenseCategoryUpdate.parse(req.body);
    return mutation(actor,key,'category_update:'+categoryId,body,tx=>updateCategory(tx,shopId,actor.id,categoryId,body));
  });
  app.get('/api/shops/:shopId/expenses',async req=>{
    const {shopId}=shopParams.parse(req.params),actor=await owner(req,shopId,deps);
    const query=expenseListQuery.parse(req.query);
    validateExpenseRange(query.from,query.to);
    return expenseRead(actor,tx=>listExpenses(tx,shopId,query));
  });
  app.post('/api/shops/:shopId/expenses',async(req,reply)=>{
    const {shopId}=shopParams.parse(req.params),actor=await owner(req,shopId,deps,true);
    const key=requestKey(req),body=expenseCreateInput.parse(req.body);
    const result=await mutation(actor,key,'expense_create',body,tx=>createExpense(tx,shopId,actor.id,body));
    return reply.code(result.replayed?200:201).send(result);
  });
  app.get('/api/shops/:shopId/expenses/:expenseId',async req=>{
    const {shopId,expenseId}=expenseParams.parse(req.params),actor=await owner(req,shopId,deps);
    return expenseRead(actor,async tx=>{
      const found=await expenseDetail(tx,shopId,expenseId);
      if(!found)expenseFail('NOT_FOUND','খরচ পাওয়া যায়নি',404);
      return found;
    });
  });
  app.patch('/api/shops/:shopId/expenses/:expenseId',async req=>{
    const {shopId,expenseId}=expenseParams.parse(req.params),actor=await owner(req,shopId,deps,true);
    const key=requestKey(req),body=expenseMetadataInput.parse(req.body);
    return mutation(actor,key,'expense_update:'+expenseId,body,tx=>updateExpense(tx,shopId,actor.id,expenseId,body));
  });
  app.post('/api/shops/:shopId/expenses/:expenseId/payments',async req=>{
    const {shopId,expenseId}=expenseParams.parse(req.params),actor=await owner(req,shopId,deps,true);
    const key=requestKey(req),body=expensePaymentInput.parse(req.body);
    return mutation(actor,key,'expense_payment:'+expenseId,body,tx=>recordPayment(tx,shopId,actor.id,expenseId,body));
  });
  app.post('/api/shops/:shopId/expenses/:expenseId/void',async req=>{
    const {shopId,expenseId}=expenseParams.parse(req.params),actor=await owner(req,shopId,deps,true);
    const key=requestKey(req),body=expenseVoidInput.parse(req.body);
    return mutation(actor,key,'expense_void:'+expenseId,body,tx=>voidExpense(tx,shopId,actor.id,expenseId,body.reason));
  });
  app.get('/api/shops/:shopId/expense-reports',async req=>{
    const {shopId}=shopParams.parse(req.params),actor=await owner(req,shopId,deps);
    const {from,to}=expenseReportQuery.parse(req.query);
    validateExpenseRange(from,to);
    return expenseRead(actor,tx=>expenseReport(tx,shopId,from,to));
  });
  app.get('/api/shops/:shopId/expense-reports/export.csv',async(req,reply:FastifyReply)=>{
    const {shopId}=shopParams.parse(req.params),actor=await owner(req,shopId,deps);
    const {from,to}=expenseReportQuery.parse(req.query);
    validateExpenseRange(from,to);
    const rows=await expenseRead(actor,tx=>expenseExport(tx,shopId,from,to));
    const csv=makeCsv([
      ['Expense ID','Spent On (Asia/Dhaka)','Category','Title','Paid To','Status','Payment Status','Incurred (poisha)','Paid so far (poisha)','Due (poisha)','Note'],
      ...rows.map(r=>[r.id,r.spentOn,r.categoryName,r.title,r.paidTo??'',r.status,r.paymentStatus,r.amountMinor,r.paidMinor,r.dueMinor,r.note??''])
    ]);
    return reply.header('content-type','text/csv; charset=utf-8')
      .header('content-disposition','attachment; filename="ozzyl-expenses-'+from+'-to-'+to+'.csv"')
      .header('cache-control','private, no-store').send(csv);
  });
}
