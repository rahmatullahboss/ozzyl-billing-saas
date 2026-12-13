import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {scopedTx} from './db.js';
import {HttpError} from './http-error.js';
import type {ShopActor} from './auth.js';
import type {ExpenseCategoryDto,ExpenseDetailResponse,ExpenseDto,ExpensePaymentDto,ExpenseAuditDto,ExpenseListResponse,ExpenseReportResponse,ExpensePaymentStatus,CreateExpenseInput,ExpenseInitialPaymentInput,UpdateExpenseMetadataInput} from '../shared/expense-contract.js';

type Tx=PoolClient;
export const EXPENSE_DEFAULT_CATEGORIES=['দোকান ভাড়া','বিদ্যুৎ বিল','ইন্টারনেট ও ফোন','কর্মচারী খরচ','পরিবহন','দোকান রক্ষণাবেক্ষণ','ইনভেন্টরি ক্রয়','অন্যান্য'] as const;
export function expenseFail(code:string,message:string,status=409):never{throw new HttpError(status,code,message);}
const dateOrIso=(x:unknown)=>x instanceof Date?x.toISOString():String(x);
function num(x:unknown):number{const n=Number(x);if(!Number.isSafeInteger(n)||n<0)expenseFail('AMOUNT_OVERFLOW','টাকার অঙ্ক নিরাপদ সীমা অতিক্রম করেছে',422);return n;}
function categoryDto(r:any):ExpenseCategoryDto{return {id:r.id,name:r.name,active:r.active,createdAt:dateOrIso(r.created_at)};}
function expenseDto(r:any):ExpenseDto&{payrollReversed?:boolean}{
  const amount=num(r.amount_minor),paid=num(r.paid_minor);
  const paymentStatus:ExpensePaymentStatus=paid===0?'UNPAID':paid===amount?'PAID':'PARTIAL';
  return {id:r.id,categoryId:r.category_id,categoryName:r.category_name,title:r.title,
    paidTo:r.paid_to,note:r.note,amountMinor:amount,paidMinor:paid,dueMinor:amount-paid,paymentStatus,
    spentOn:r.spent_on,status:r.status,createdByUserId:r.created_by,createdByName:r.created_by_name,
    createdAt:dateOrIso(r.created_at),updatedAt:dateOrIso(r.updated_at),
    ...(r.payroll_reversed===true?{payrollReversed:true}:{}),voidedAt:r.voided_at?dateOrIso(r.voided_at):null,voidReason:r.void_reason};
}
const expenseSelect="SELECT e.*,to_char(e.spent_on,'YYYY-MM-DD') AS spent_on,c.name AS category_name,u.display_name AS created_by_name,EXISTS(SELECT 1 FROM public.hr_legacy_payroll_reversals r WHERE r.shop_id=e.shop_id AND r.expense_id=e.id) AS payroll_reversed "+
  'FROM expenses e JOIN expense_categories c ON c.shop_id=e.shop_id AND c.id=e.category_id JOIN users u ON u.id=e.created_by';

export async function recheckOwner(tx:Tx,actor:ShopActor,write:boolean){
  // Writes hold the membership/shop share locks while posting money.
  // Read-only report snapshots must not request row locks in PostgreSQL.
  const sql='SELECT m.role,m.active,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM shops s JOIN memberships m ON m.shop_id=s.id WHERE s.id=$1 AND m.user_id=$2'+(write?' FOR SHARE OF s,m':'');
  const r=await tx.query(sql,[actor.shopId,actor.id]);
  if(!r.rowCount||!r.rows[0].active||r.rows[0].role!=='OWNER')expenseFail('FORBIDDEN','দোকানের মালিকের অনুমতি নেই',403);
  if(write&&(r.rows[0].subscription_disabled_at||(r.rows[0].subscription_mode!=='ONGOING'&&new Date(r.rows[0].active_until).getTime()<=Date.now())))
    expenseFail('SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে',403);
}
export async function expenseWrite<T>(actor:ShopActor,fn:(tx:Tx)=>Promise<T>):Promise<T>{
  return scopedTx(actor.shopId,async tx=>{await recheckOwner(tx,actor,true);return fn(tx);});
}
export async function expenseRead<T>(actor:ShopActor,fn:(tx:Tx)=>Promise<T>):Promise<T>{
  return scopedTx(actor.shopId,async tx=>{await recheckOwner(tx,actor,false);return fn(tx);},{isolation:'REPEATABLE READ',readOnly:true});
}
export async function idempotent<T extends object>(tx:Tx,shopId:string,key:string,operation:string,payload:unknown,fn:()=>Promise<T>):Promise<T&{replayed:boolean}>{
  // Deliberately ONE shared action for all expense operations. Reusing a key on another endpoint conflicts.
  const action='expense_v1', hash=createHash('sha256').update(JSON.stringify({operation,payload})).digest('hex');
  const ins=await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING idem_key',[shopId,action,key,hash]);
  const r=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shopId,action,key]);
  if(!r.rowCount||r.rows[0].request_hash!==hash)expenseFail('IDEMPOTENCY_MISMATCH','একই রিকোয়েস্ট আইডিতে ভিন্ন অনুরোধ',409);
  if(!ins.rowCount){
    if(r.rows[0].response_json!==null)return {...r.rows[0].response_json,replayed:true};
    expenseFail('IDEMPOTENCY_IN_PROGRESS','আগের অনুরোধ অসম্পূর্ণ',409);
  }
  const output=await fn();
  await tx.query('UPDATE idempotency_keys SET response_json=$4 WHERE shop_id=$1 AND action=$2 AND idem_key=$3',[shopId,action,key,JSON.stringify(output)]);
  return {...output,replayed:false};
}
async function audit(tx:Tx,shop:string,user:string,action:string,target:string|null,detail:unknown){
  await tx.query('INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5)',[shop,user,action,target,JSON.stringify(detail)]);
}
async function ensureActiveCategory(tx:Tx,shop:string,id:string){
  const r=await tx.query('SELECT 1 FROM expense_categories WHERE shop_id=$1 AND id=$2 AND active=true',[shop,id]);
  if(!r.rowCount)expenseFail('CATEGORY_UNAVAILABLE','ক্যাটাগরি পাওয়া যায়নি বা আর্কাইভ করা',422);
}
export async function listCategories(tx:Tx,shop:string){
  const r=await tx.query('SELECT id,name,active,created_at FROM expense_categories WHERE shop_id=$1 ORDER BY active DESC,lower(name),id',[shop]);
  return {categories:r.rows.map(categoryDto)};
}
export async function initializeCategories(tx:Tx,shop:string,user:string){
  for(const name of EXPENSE_DEFAULT_CATEGORIES){
    const r=await tx.query('INSERT INTO expense_categories(shop_id,name,created_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',[shop,name,user]);
    if(r.rowCount)await audit(tx,shop,user,'EXPENSE_CATEGORY_CREATED',r.rows[0].id,{name,isDefault:true});
  }
  return listCategories(tx,shop);
}
export async function createCategory(tx:Tx,shop:string,user:string,name:string){
  const r=await tx.query('INSERT INTO expense_categories(shop_id,name,created_by) VALUES($1,$2,$3) RETURNING id,name,active,created_at',[shop,name,user]);
  await audit(tx,shop,user,'EXPENSE_CATEGORY_CREATED',r.rows[0].id,{name});
  return {category:categoryDto(r.rows[0])};
}
export async function updateCategory(tx:Tx,shop:string,user:string,id:string,input:{name?:string;active?:boolean}){
  const old=await tx.query('SELECT name,active FROM expense_categories WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shop,id]);
  if(!old.rowCount)expenseFail('NOT_FOUND','ক্যাটাগরি পাওয়া যায়নি',404);
  const name=input.name??old.rows[0].name,active=input.active??old.rows[0].active;
  const r=await tx.query('UPDATE expense_categories SET name=$3,active=$4,updated_at=now() WHERE shop_id=$1 AND id=$2 RETURNING id,name,active,created_at',[shop,id,name,active]);
  await audit(tx,shop,user,'EXPENSE_CATEGORY_UPDATED',id,{before:old.rows[0],after:{name,active}});
  return {category:categoryDto(r.rows[0])};
}
export async function expenseDetail(tx:Tx,shop:string,id:string):Promise<ExpenseDetailResponse|null>{
  const r=await tx.query(expenseSelect+' WHERE e.shop_id=$1 AND e.id=$2',[shop,id]);
  if(!r.rowCount)return null;
  const payments=await tx.query("SELECT p.*,to_char(p.paid_on,'YYYY-MM-DD') AS paid_on,u.display_name AS recorded_by_name FROM expense_payments p JOIN users u ON u.id=p.recorded_by WHERE p.shop_id=$1 AND p.expense_id=$2 ORDER BY p.created_at,p.id",[shop,id]);
  const audits=await tx.query("SELECT id,user_id,action,detail,created_at FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action LIKE 'EXPENSE_%' ORDER BY created_at,id",[shop,id]);
  return {expense:expenseDto(r.rows[0]),
    payments:payments.rows.map((x:any):ExpensePaymentDto=>({id:x.id,expenseId:x.expense_id,amountMinor:num(x.amount_minor),method:x.method,reference:x.reference,paidOn:x.paid_on,recordedByUserId:x.recorded_by,recordedByName:x.recorded_by_name,createdAt:dateOrIso(x.created_at)})),
    audit:audits.rows.map((x:any):ExpenseAuditDto=>({id:x.id,actorUserId:x.user_id,action:x.action,reason:x.detail?.reason??null,detail:x.detail,createdAt:dateOrIso(x.created_at)}))};
}
async function requiredDetail(tx:Tx,shop:string,id:string){
  const detail=await expenseDetail(tx,shop,id);
  if(!detail)expenseFail('NOT_FOUND','খরচ পাওয়া যায়নি',404);
  return detail;
}
export async function createExpense(tx:Tx,shop:string,user:string,input:CreateExpenseInput){
  await ensureActiveCategory(tx,shop,input.categoryId);
  const paid=input.initialPayment?.amountMinor??0;
  const r=await tx.query('INSERT INTO expenses(shop_id,category_id,title,paid_to,note,amount_minor,paid_minor,spent_on,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',[shop,input.categoryId,input.title,input.paidTo??null,input.note??null,input.amountMinor,paid,input.spentOn,user]);
  const id=r.rows[0].id;
  if(input.initialPayment)await tx.query('INSERT INTO expense_payments(shop_id,expense_id,amount_minor,method,reference,paid_on,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[shop,id,paid,input.initialPayment.method,input.initialPayment.reference??null,input.initialPayment.paidOn,user]);
  await audit(tx,shop,user,'EXPENSE_CREATED',id,{amountMinor:input.amountMinor,spentOn:input.spentOn,initialPayment:input.initialPayment??null});
  return requiredDetail(tx,shop,id);
}
export async function recordPayment(tx:Tx,shop:string,user:string,id:string,input:ExpenseInitialPaymentInput){
  const r=await tx.query('SELECT amount_minor::text,paid_minor::text,status FROM expenses WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shop,id]);
  if(!r.rowCount)expenseFail('NOT_FOUND','খরচ পাওয়া যায়নি',404);
  if(r.rows[0].status!=='ACTIVE')expenseFail('EXPENSE_VOIDED','বাতিল খরচে পেমেন্ট সম্ভব নয়',409);
  if(BigInt(input.amountMinor)>BigInt(r.rows[0].amount_minor)-BigInt(r.rows[0].paid_minor))
    expenseFail('PAYMENT_EXCEEDS_DUE','বকেয়ার বেশি পেমেন্ট করা যায় না',409);
  const p=await tx.query('INSERT INTO expense_payments(shop_id,expense_id,amount_minor,method,reference,paid_on,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[shop,id,input.amountMinor,input.method,input.reference??null,input.paidOn,user]);
  await tx.query('UPDATE expenses SET paid_minor=paid_minor+$3,updated_at=now() WHERE shop_id=$1 AND id=$2',[shop,id,input.amountMinor]);
  await audit(tx,shop,user,'EXPENSE_PAYMENT_RECORDED',id,{paymentId:p.rows[0].id,amountMinor:input.amountMinor,paidOn:input.paidOn,method:input.method});
  return requiredDetail(tx,shop,id);
}
export async function updateExpense(tx:Tx,shop:string,user:string,id:string,input:UpdateExpenseMetadataInput){
  const old=await tx.query('SELECT category_id,title,paid_to,note,status FROM expenses WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shop,id]);
  if(!old.rowCount)expenseFail('NOT_FOUND','খরচ পাওয়া যায়নি',404);
  if(old.rows[0].status!=='ACTIVE')expenseFail('EXPENSE_VOIDED','বাতিল খরচ সংশোধন সম্ভব নয়',409);
  // An archived category remains valid on old expenses; only a new assignment must be active.
  if(input.categoryId!==old.rows[0].category_id)await ensureActiveCategory(tx,shop,input.categoryId);
  const after={categoryId:input.categoryId,title:input.title,paidTo:input.paidTo??null,note:input.note??null};
  await tx.query('UPDATE expenses SET category_id=$3,title=$4,paid_to=$5,note=$6,updated_at=now() WHERE shop_id=$1 AND id=$2',[shop,id,after.categoryId,after.title,after.paidTo,after.note]);
  await audit(tx,shop,user,'EXPENSE_METADATA_UPDATED',id,{reason:input.reason,before:old.rows[0],after});
  return requiredDetail(tx,shop,id);
}
export async function voidExpense(tx:Tx,shop:string,user:string,id:string,reason:string){
  const r=await tx.query('SELECT status,paid_minor::text FROM expenses WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shop,id]);
  if(!r.rowCount)expenseFail('NOT_FOUND','খরচ পাওয়া যায়নি',404);
  if(r.rows[0].status!=='ACTIVE')expenseFail('EXPENSE_ALREADY_VOIDED','খরচ আগেই বাতিল',409);
  if(BigInt(r.rows[0].paid_minor)!==0n)expenseFail('PAID_EXPENSE_CANNOT_VOID','পেমেন্ট হওয়া খরচ বাতিল সম্ভব নয়',409);
  await tx.query("UPDATE expenses SET status='VOIDED',voided_at=now(),voided_by=$3,void_reason=$4,updated_at=now() WHERE shop_id=$1 AND id=$2",[shop,id,user,reason]);
  await audit(tx,shop,user,'EXPENSE_VOIDED',id,{reason});
  return requiredDetail(tx,shop,id);
}
export type ExpenseFilters={from?:string;to?:string;q?:string;categoryId?:string;paymentStatus?:string;status?:string;page:number;limit:number};
export async function listExpenses(tx:Tx,shop:string,f:ExpenseFilters):Promise<ExpenseListResponse>{
  const where=['e.shop_id=$1'],params:unknown[]=[shop];
  const add=(clause:string,value:unknown)=>{params.push(value);where.push(clause.replace('?', '$'+params.length));};
  if(f.from)add('e.spent_on>=?::date',f.from);
  if(f.to)add('e.spent_on<=?::date',f.to);
  if(f.categoryId)add('e.category_id=?::uuid',f.categoryId);
  if(f.status)add('e.status=?',f.status);
  if(f.paymentStatus)where.push(f.paymentStatus==='UNPAID'?'e.paid_minor=0':f.paymentStatus==='PAID'?'e.paid_minor=e.amount_minor':'e.paid_minor>0 AND e.paid_minor<e.amount_minor');
  if(f.q){
    const safe=f.q.replace(/[\\%_]/g,'\\$&');
    params.push('%'+safe+'%');
    const n='$'+params.length;
    where.push("(e.title ILIKE "+n+" ESCAPE '\\' OR COALESCE(e.paid_to,'') ILIKE "+n+" ESCAPE '\\' OR COALESCE(e.note,'') ILIKE "+n+" ESCAPE '\\')");
  }
  const filter=where.map(x=>'('+x+')').join(' AND ');
  const count=await tx.query('SELECT count(*)::bigint AS total FROM expenses e WHERE '+filter,params);
  const total=num(count.rows[0].total);
  params.push(f.limit,(f.page-1)*f.limit);
  const r=await tx.query(expenseSelect+' WHERE '+filter+' ORDER BY e.spent_on DESC,e.created_at DESC,e.id DESC LIMIT $'+(params.length-1)+' OFFSET $'+params.length,params);
  return {items:r.rows.map(expenseDto),page:f.page,limit:f.limit,total,hasNext:f.page*f.limit<total};
}
export async function expenseReport(tx:Tx,shop:string,from:string,to:string):Promise<ExpenseReportResponse>{
  const args=[shop,from,to];
  const a=await tx.query("SELECT COUNT(*)::bigint AS count,COALESCE(SUM(amount_minor),0)::text AS incurred,COALESCE(SUM(amount_minor-paid_minor) FILTER(WHERE NOT EXISTS(SELECT 1 FROM public.hr_legacy_payroll_reversals r WHERE r.shop_id=expenses.shop_id AND r.expense_id=expenses.id)),0)::text AS due FROM expenses WHERE shop_id=$1 AND status='ACTIVE' AND spent_on BETWEEN $2::date AND $3::date",args);
  const p=await tx.query("SELECT COALESCE(SUM(p.amount_minor),0)::text AS paid FROM expense_payments p JOIN expenses e ON e.shop_id=p.shop_id AND e.id=p.expense_id WHERE p.shop_id=$1 AND e.status='ACTIVE' AND p.paid_on BETWEEN $2::date AND $3::date",args);
  const all=await tx.query("SELECT COALESCE(SUM(amount_minor-paid_minor),0)::text AS due FROM expenses WHERE shop_id=$1 AND status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM public.hr_legacy_payroll_reversals r WHERE r.shop_id=expenses.shop_id AND r.expense_id=expenses.id)",[shop]);
  const cats=await tx.query("SELECT c.name AS key,COUNT(*)::bigint AS count,COALESCE(SUM(e.amount_minor),0)::text AS incurred FROM expenses e JOIN expense_categories c ON c.shop_id=e.shop_id AND c.id=e.category_id WHERE e.shop_id=$1 AND e.status='ACTIVE' AND e.spent_on BETWEEN $2::date AND $3::date GROUP BY c.id,c.name ORDER BY incurred DESC,c.name",args);
  const methods=await tx.query("SELECT p.method,COUNT(*)::bigint AS count,COALESCE(SUM(p.amount_minor),0)::text AS paid FROM expense_payments p JOIN expenses e ON e.shop_id=p.shop_id AND e.id=p.expense_id WHERE p.shop_id=$1 AND e.status='ACTIVE' AND p.paid_on BETWEEN $2::date AND $3::date GROUP BY p.method ORDER BY p.method",args);
  const days=await tx.query("WITH i AS (SELECT spent_on AS date,SUM(amount_minor) AS incurred FROM expenses WHERE shop_id=$1 AND status='ACTIVE' AND spent_on BETWEEN $2::date AND $3::date GROUP BY spent_on), p AS (SELECT ep.paid_on AS date,SUM(ep.amount_minor) AS paid FROM expense_payments ep JOIN expenses e ON e.shop_id=ep.shop_id AND e.id=ep.expense_id WHERE ep.shop_id=$1 AND e.status='ACTIVE' AND ep.paid_on BETWEEN $2::date AND $3::date GROUP BY ep.paid_on) SELECT to_char(COALESCE(i.date,p.date),'YYYY-MM-DD') AS date,COALESCE(i.incurred,0)::text AS incurred,COALESCE(p.paid,0)::text AS paid FROM i FULL JOIN p ON p.date=i.date ORDER BY date",args);
  return {from,to,generatedAt:new Date().toISOString(),incurredMinor:num(a.rows[0].incurred),paidMinor:num(p.rows[0].paid),outstandingOnPeriodExpensesMinor:num(a.rows[0].due),outstandingAllTimeMinor:num(all.rows[0].due),expenseCount:num(a.rows[0].count),byCategory:cats.rows.map(x=>({key:x.key,count:num(x.count),incurredMinor:num(x.incurred)})),byPaymentMethod:methods.rows.map(x=>({method:x.method,count:num(x.count),paidMinor:num(x.paid)})),daily:days.rows.map(x=>({date:x.date,incurredMinor:num(x.incurred),paidMinor:num(x.paid)}))};
}
export async function expenseExport(tx:Tx,shop:string,from:string,to:string):Promise<ExpenseDto[]>{
  const r=await tx.query(expenseSelect+' WHERE e.shop_id=$1 AND e.spent_on BETWEEN $2::date AND $3::date ORDER BY e.spent_on DESC,e.created_at DESC,e.id DESC LIMIT 10001',[shop,from,to]);
  if(r.rows.length>10000)expenseFail('EXPORT_TOO_LARGE','১০,০০০ খরচের বেশি; সময়সীমা ছোট করুন',422);
  return r.rows.map(expenseDto);
}
