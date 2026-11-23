/**
 * POS-EMI-01: owner-scoped interest-free installment agreement repository.
 * All money comes from canonical invoice_payments / return / refund evidence.
 * This module NEVER writes invoice_payments, invoices, stock, or refund_records.
 *
 * Call inside scopedTx(shopId) after recheckOrderActor. Mutations lock the
 * invoice FIRST; the canonical collection writer uses the same lock order.
 */
import type {PoolClient} from 'pg';
import {reconcileShowroomEmi} from '../shared/showroom-emi-reconcile.js';
import {HttpError} from './http-error.js';
import {createEmiAgingAccumulator} from './showroom-emi-report.js';
import {
  buildShowroomEmiSchedule,
  type ShowroomEmiFrequency,type ShowroomEmiPlan
} from '../shared/showroom-emi-schedule.js';

export type EmiTx=Pick<PoolClient,'query'>;
export interface EmiTerms {frequency:ShowroomEmiFrequency;firstDueOn:string;installmentCount:number}
export interface CreateEmiInput extends EmiTerms {reason?:string}
export interface RescheduleEmiInput extends EmiTerms {reason:string}
export interface EmiCollectionEvidence {
  invoiceId:string;invoiceStatus:string;invoiceTotalMinor:number;invoicePaidMinor:number;
  paymentsSumMinor:number;returnCreditMinor:number;refundMinor:number;
  adjustedTotalMinor:number;netPaidMinor:number;remainingDueMinor:number;
}
export interface EmiRow {
  installmentNo:number;dueOn:string;dueMinor:number;
  paidMinor:number;remainingMinor:number;status:string;paymentState:'PAID'|'PARTIAL'|'UNPAID';
  overdueDays:number;
}
export interface EmiDetail {
  planId:string;invoiceId:string;revisionNo:number;
  original:{invoiceTotalMinor:number;paidMinor:number;financedMinor:number;terms:EmiTerms};
  current:{terms:EmiTerms;principalMinor:number;paidBaselineMinor:number};
  planStatus:'ACTIVE'|'CANCELLED';effectiveStatus:'ACTIVE'|'CANCELLED'|'VOIDED'|'RETURNED'|'SETTLED'|'REVIEW_REQUIRED';
  finances:EmiCollectionEvidence;
  installments:EmiRow[];overdueMinor:number;remainingMinor:number;reminderEligible:boolean;
}
export function emiFail(code:string,message:string,status=409):never{
  throw new HttpError(status,code,message);
}
function minor(value:unknown,label:string):number{
  const n=Number(value);
  if(!Number.isSafeInteger(n)||n<0)emiFail('EMI_FINANCIAL_DRIFT',label+' is not a safe nonnegative poisha integer');
  return n;
}
function dateOnly(value:unknown):string{
  if(value instanceof Date)return value.toISOString().slice(0,10);
  return String(value).slice(0,10);
}
function dhakaToday():string{return new Date(Date.now()+6*3600_000).toISOString().slice(0,10);}
function checkTerms(input:EmiTerms,total:number,paid:number):ShowroomEmiPlan{
  try{return buildShowroomEmiSchedule({
    invoiceTotalMinor:total,alreadyPaidMinor:paid,
    frequency:input.frequency,firstDueOn:input.firstDueOn,installmentCount:input.installmentCount
  });}
  catch(e){if(e instanceof RangeError)emiFail('EMI_INVALID_TERMS',e.message,422);throw e;}
}

/** Lock invoice before changing any terms or consulting mutable payment evidence. */
export async function invoiceEmiEvidence(
  tx:EmiTx,shopId:string,invoiceId:string,lock=false
):Promise<EmiCollectionEvidence&{trackedOrder:boolean;deliveryStage:string}>{
  const r=await tx.query(`SELECT i.id,i.total_minor::text,i.paid_minor::text,i.status,
   i.tracked_order,i.delivery_stage,
   (SELECT COALESCE(SUM(p.amount_minor),0)::text FROM invoice_payments p
      WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id) AS payment_sum,
   (SELECT COALESCE(SUM(x.credit_minor),0)::text FROM invoice_order_returns x
      WHERE x.shop_id=i.shop_id AND x.invoice_id=i.id) AS legacy_credit,
   (SELECT COALESCE(SUM(x.credit_minor),0)::text FROM invoice_order_partial_returns x
      WHERE x.shop_id=i.shop_id AND x.invoice_id=i.id) AS partial_credit,
   (SELECT COALESCE(SUM(r.amount_minor),0)::text FROM refund_records r
      WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id) AS refund_sum
   FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`+(lock?' FOR UPDATE OF i':''),[shopId,invoiceId]);
  if(r.rowCount!==1)emiFail('EMI_INVOICE_NOT_FOUND','Invoice not found in this shop',404);
  const x=r.rows[0];
  const total=minor(x.total_minor,'invoice total');
  const paid=minor(x.paid_minor,'invoice paid');
  const paymentSum=minor(x.payment_sum,'invoice payment sum');
  const credit=minor(minor(x.legacy_credit,'legacy return credit')+
    minor(x.partial_credit,'partial return credit'),'combined return credit');
  const refund=minor(x.refund_sum,'refund amount');
  const adjusted=total-credit,net=paid-refund;
  if(paymentSum!==paid||adjusted<0||net<0||net>adjusted)
    emiFail('EMI_FINANCIAL_DRIFT','Canonical collection / return / refund evidence does not reconcile');
  return {
    invoiceId,invoiceStatus:x.status,trackedOrder:!!x.tracked_order,deliveryStage:x.delivery_stage,
    invoiceTotalMinor:total,invoicePaidMinor:paid,paymentsSumMinor:paymentSum,
    returnCreditMinor:credit,refundMinor:refund,adjustedTotalMinor:adjusted,
    netPaidMinor:net,remainingDueMinor:adjusted-net
  };
}
function ensureNewPlanEligible(f:EmiCollectionEvidence&{trackedOrder:boolean;deliveryStage:string}){
  if(f.invoiceStatus!=='POSTED'||!f.trackedOrder||f.deliveryStage==='CANCELLED')
    emiFail('EMI_NOT_ELIGIBLE','Only posted tracked invoices may start EMI');
  if(f.returnCreditMinor||f.refundMinor)
    emiFail('EMI_RETURNED_INVOICE','Resolve existing returns before making an EMI agreement');
  if(f.remainingDueMinor===0)emiFail('EMI_NOT_DUE','Invoice is already fully paid');
}
async function appendEvent(tx:EmiTx,shop:string,plan:string,invoice:string,actor:string,
  action:'CREATED'|'RESCHEDULED'|'CANCELLED',reason:string,detail:object){
  await tx.query(`INSERT INTO showroom_emi_events
   (shop_id,plan_id,invoice_id,actor_user_id,action,reason,detail)
   VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
   [shop,plan,invoice,actor,action,reason,JSON.stringify(detail)]);
  await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
   VALUES($1,$2,$3,$4,$5::jsonb)`,[shop,actor,'SHOWROOM_EMI_'+action,invoice,JSON.stringify({planId:plan,...detail})]);
}
async function insertRevision(tx:EmiTx,shop:string,plan:string,revision:number,actor:string,
  terms:EmiTerms,principal:number,baseline:number,reason:string,installments:ShowroomEmiPlan['installments']){
  await tx.query(`INSERT INTO showroom_emi_revisions
   (shop_id,plan_id,revision_no,frequency,first_due_on,installment_count,
    principal_minor,paid_baseline_minor,created_by,reason)
   VALUES($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10)`,
   [shop,plan,revision,terms.frequency,terms.firstDueOn,terms.installmentCount,principal,baseline,actor,reason]);
  for(const x of installments){
    await tx.query(`INSERT INTO showroom_emi_installments
     (shop_id,plan_id,revision_no,installment_no,due_on,due_minor)
     VALUES($1,$2,$3,$4,$5::date,$6)`,
     [shop,plan,revision,x.installmentNo,x.dueOn,x.dueMinor]);
  }
}
export async function previewEmiPlan(tx:EmiTx,shop:string,invoice:string,terms:EmiTerms){
  const evidence=await invoiceEmiEvidence(tx,shop,invoice);
  ensureNewPlanEligible(evidence);
  const schedule=checkTerms(terms,evidence.invoiceTotalMinor,evidence.invoicePaidMinor);
  return {invoiceId:invoice,terms,finances:evidence,schedule};
}
export async function createEmiPlan(tx:EmiTx,shop:string,invoice:string,actor:string,input:CreateEmiInput){
  const f=await invoiceEmiEvidence(tx,shop,invoice,true);
  ensureNewPlanEligible(f);
  const prior=await tx.query(`SELECT id FROM showroom_emi_plans WHERE shop_id=$1 AND invoice_id=$2
    AND status='ACTIVE' FOR UPDATE`,[shop,invoice]);
  if(prior.rowCount)emiFail('EMI_ALREADY_ACTIVE','Invoice already has an active installment agreement');
  const schedule=checkTerms(input,f.invoiceTotalMinor,f.invoicePaidMinor);
  const r=await tx.query(`INSERT INTO showroom_emi_plans
   (shop_id,invoice_id,original_total_minor,original_paid_minor,original_principal_minor,
    original_frequency,original_first_due_on,original_installment_count,created_by)
   VALUES($1,$2,$3,$4,$5,$6,$7::date,$8,$9) RETURNING id`,
   [shop,invoice,f.invoiceTotalMinor,f.invoicePaidMinor,schedule.financedMinor,
    input.frequency,input.firstDueOn,input.installmentCount,actor]);
  const planId=r.rows[0].id as string;
  const reason=input.reason?.trim()||'Original interest-free EMI agreement';
  if(reason.length<8||reason.length>300)emiFail('EMI_REASON','Reason must be 8..300 characters',422);
  await insertRevision(tx,shop,planId,1,actor,input,schedule.financedMinor,
    f.netPaidMinor,reason,schedule.installments);
  await appendEvent(tx,shop,planId,invoice,actor,'CREATED',reason,{terms:input,financedMinor:schedule.financedMinor});
  return readEmiPlan(tx,shop,planId);
}
type DbPlan={id:string;invoice_id:string;current_revision:number;status:'ACTIVE'|'CANCELLED';
  original_total_minor:string;original_paid_minor:string;original_principal_minor:string;
  original_frequency:ShowroomEmiFrequency;original_first_due_on:string;original_installment_count:number};
export async function getEmiInvoiceId(tx:EmiTx,shop:string,planId:string):Promise<string>{
  const plan=await getPlan(tx,shop,planId);
  if(plan.status!=='ACTIVE')emiFail('EMI_INACTIVE','Installment agreement is cancelled');
  return plan.invoice_id;
}
async function getPlan(tx:EmiTx,shop:string,planId:string,lock=false):Promise<DbPlan>{
  const r=await tx.query(`SELECT id,invoice_id,current_revision,status,original_total_minor::text,
    original_paid_minor::text,original_principal_minor::text,
    original_frequency,to_char(original_first_due_on,'YYYY-MM-DD') AS original_first_due_on,
    original_installment_count FROM showroom_emi_plans WHERE shop_id=$1 AND id=$2`+
    (lock?' FOR UPDATE':''),[shop,planId]);
  if(r.rowCount!==1)emiFail('EMI_NOT_FOUND','EMI agreement not found for shop',404);
  return r.rows[0] as DbPlan;
}
export async function readEmiPlan(tx:EmiTx,shop:string,planId:string,asOf=dhakaToday()):Promise<EmiDetail>{
  const plan=await getPlan(tx,shop,planId);
  const f=await invoiceEmiEvidence(tx,shop,plan.invoice_id);
  const rev=await tx.query(`SELECT frequency,to_char(first_due_on,'YYYY-MM-DD') AS first_due_on,
    installment_count,principal_minor::text,paid_baseline_minor::text
    FROM showroom_emi_revisions WHERE shop_id=$1 AND plan_id=$2 AND revision_no=$3`,
    [shop,planId,plan.current_revision]);
  if(rev.rowCount!==1)emiFail('EMI_HISTORY_MISSING','EMI revision missing');
  const sr=await tx.query(`SELECT installment_no,to_char(due_on,'YYYY-MM-DD') AS due_on,due_minor::text
    FROM showroom_emi_installments WHERE shop_id=$1 AND plan_id=$2 AND revision_no=$3
    ORDER BY installment_no`,[shop,planId,plan.current_revision]);
  const rv=rev.rows[0],principal=minor(rv.principal_minor,'revision principal');
  const base=minor(rv.paid_baseline_minor,'revision baseline');
  const initialRows=sr.rows.map(x=>({
    installmentNo:Number(x.installment_no),dueOn:String(x.due_on),dueMinor:minor(x.due_minor,'installment')
  }));
  if(initialRows.length!==Number(rv.installment_count)||
    initialRows.reduce((sum,x)=>sum+BigInt(x.dueMinor),0n)!==BigInt(principal))
    emiFail('EMI_SCHEDULE_DRIFT','Stored EMI schedule does not reconcile');
  // Allocation uses only canonical financial evidence, never mutable paid flags.
  // A signed original payment correction may reopen a due *larger* than the
  // immutable financed principal. Do NOT silently extend the signed schedule:
  // the owner must explicitly reschedule from the actual canonical receivable.
  let reconciliation:ReturnType<typeof reconcileShowroomEmi>|null=null;
  let reviewRequired=false;
  // A fully returned invoice has no collectible installment. Preserve the
  // original signed rows without fabricating historical payment allocation.
  let closedHistorical=f.adjustedTotalMinor===0&&f.returnCreditMinor>0;
  if(!closedHistorical)try{reconciliation=reconcileShowroomEmi(initialRows,{
    principalMinor:principal,baselinePaidMinor:base,
    netPaidMinor:f.netPaidMinor,remainingDueMinor:f.remainingDueMinor
  },asOf);}
  catch(e){
    if(!(e instanceof RangeError))throw e;
    // A physically returned, fully credited original EMI can refund its entire
    // old downpayment. The original baseline is immutable, but no active due
    // or paid installment may be inferred from the now-zero receivable.
    if(f.remainingDueMinor===0&&(plan.status==='CANCELLED'||
        f.invoiceStatus==='REFUNDED'||f.invoiceStatus==='VOIDED'||
        f.adjustedTotalMinor===0))closedHistorical=true;
    else if(f.netPaidMinor<base&&f.remainingDueMinor>principal&&
        f.invoiceStatus==='POSTED'&&plan.status==='ACTIVE')reviewRequired=true;
    else emiFail('EMI_REVIEW_REQUIRED',e.message,409);
  }
  // No falsely allocated installment, overdue notice or invented paid flag
  // while the signed agreement cannot represent the original invoice balance.
  const rows:EmiRow[]=reviewRequired||closedHistorical?initialRows.map(x=>({...x,paidMinor:0,
    remainingMinor:0,status:reviewRequired?'REVIEW_REQUIRED':plan.status==='CANCELLED'?'CANCELLED':'RETURNED',
    paymentState:'UNPAID' as const,overdueDays:0})):reconciliation!.installments;
  const remaining=reviewRequired?f.remainingDueMinor:closedHistorical?0:reconciliation!.remainingMinor;
  const overdue=reviewRequired||closedHistorical?0:reconciliation!.overdueMinor;
  const status:EmiDetail['effectiveStatus']=plan.status==='CANCELLED'?'CANCELLED':
    f.invoiceStatus==='VOIDED'?'VOIDED':f.invoiceStatus==='REFUNDED'||f.adjustedTotalMinor===0?'RETURNED':
    reviewRequired?'REVIEW_REQUIRED':f.remainingDueMinor===0?'SETTLED':'ACTIVE';
  return {
    planId,invoiceId:plan.invoice_id,revisionNo:Number(plan.current_revision),
    original:{invoiceTotalMinor:minor(plan.original_total_minor,'original total'),
      paidMinor:minor(plan.original_paid_minor,'original paid'),
      financedMinor:minor(plan.original_principal_minor,'original principal'),
      terms:{frequency:plan.original_frequency,firstDueOn:dateOnly(plan.original_first_due_on),
        installmentCount:Number(plan.original_installment_count)}},
    current:{terms:{frequency:rv.frequency,firstDueOn:rv.first_due_on,
        installmentCount:Number(rv.installment_count)},
      principalMinor:principal,paidBaselineMinor:base},
    planStatus:plan.status,effectiveStatus:status,finances:f,installments:rows,
    overdueMinor:status==='ACTIVE'?overdue:0,
    remainingMinor:status==='ACTIVE'||status==='REVIEW_REQUIRED'?remaining:0,
    reminderEligible:status==='ACTIVE'&&remaining>0
  };
}
/** An original signed correction may reopen a larger due than the owner-signed
 * installment schedule. No collection can bypass the mandatory new approval. */
export async function requireEmiCollectionAgreementTx(tx:EmiTx,shop:string,planId:string){
  const plan=await readEmiPlan(tx,shop,planId);
  if(plan.effectiveStatus==='REVIEW_REQUIRED')
    emiFail('EMI_OWNER_RESCHEDULE_REQUIRED','Owner must approve a new signed installment schedule before collecting');
  if(plan.effectiveStatus!=='ACTIVE')
    emiFail('EMI_INACTIVE','Installment agreement is not collectible');
  return plan;
}
export async function rescheduleEmiPlan(tx:EmiTx,shop:string,planId:string,actor:string,input:RescheduleEmiInput){
  if(input.reason.trim().length<8||input.reason.trim().length>300)
    emiFail('EMI_REASON','Owner must record a reschedule reason',422);
  // Query unlocked plan only to find invoice; invoice is ALWAYS the first write lock.
  const lookup=await getPlan(tx,shop,planId);
  const f=await invoiceEmiEvidence(tx,shop,lookup.invoice_id,true);
  const plan=await getPlan(tx,shop,planId,true);
  if(plan.status!=='ACTIVE'||f.invoiceStatus!=='POSTED'||f.deliveryStage==='CANCELLED')
    emiFail('EMI_INACTIVE','Cannot reschedule inactive, voided or cancelled invoice');
  if(f.remainingDueMinor<=0)emiFail('EMI_SETTLED','There is no remaining receivable to reschedule');
  const schedule=checkTerms(input,f.remainingDueMinor,0);
  const next=Number(plan.current_revision)+1;
  await insertRevision(tx,shop,planId,next,actor,input,schedule.financedMinor,
    f.netPaidMinor,input.reason.trim(),schedule.installments);
  const updated=await tx.query(`UPDATE showroom_emi_plans SET current_revision=$3
    WHERE shop_id=$1 AND id=$2 AND status='ACTIVE' AND current_revision=$4`,
    [shop,planId,next,plan.current_revision]);
  if(updated.rowCount!==1)emiFail('EMI_CONCURRENT_REVISION','Installment plan changed concurrently');
  await appendEvent(tx,shop,planId,plan.invoice_id,actor,'RESCHEDULED',input.reason.trim(),
    {oldRevision:plan.current_revision,newRevision:next,remainingDueMinor:f.remainingDueMinor});
  return readEmiPlan(tx,shop,planId);
}
export async function cancelEmiPlan(tx:EmiTx,shop:string,planId:string,actor:string,reason:string){
  if(reason.trim().length<8||reason.trim().length>300)
    emiFail('EMI_REASON','Owner must record a cancellation reason',422);
  const lookup=await getPlan(tx,shop,planId);
  await invoiceEmiEvidence(tx,shop,lookup.invoice_id,true);
  const plan=await getPlan(tx,shop,planId,true);
  if(plan.status!=='ACTIVE')emiFail('EMI_INACTIVE','Agreement already cancelled');
  await tx.query(`UPDATE showroom_emi_plans SET status='CANCELLED',cancelled_at=now(),
   cancelled_by=$3,cancellation_reason=$4 WHERE shop_id=$1 AND id=$2`,
   [shop,planId,actor,reason.trim()]);
  await appendEvent(tx,shop,planId,plan.invoice_id,actor,'CANCELLED',reason.trim(),
    {outstandingRemainsInCanonicalInvoice:true});
  return readEmiPlan(tx,shop,planId);
}
/** OWNER-only callers. Paginated IDs and details remain tenant-scoped. */
export async function listEmiPlans(tx:EmiTx,shop:string,opts:{limit?:number;offset?:number;asOf?:string}={}){
  const limit=Math.min(100,Math.max(1,opts.limit??25));
  const offset=Math.max(0,opts.offset??0);
  if(!Number.isSafeInteger(limit)||!Number.isSafeInteger(offset))
    emiFail('EMI_PAGE_INVALID','Invalid page',422);
  const r=await tx.query(`SELECT id FROM showroom_emi_plans WHERE shop_id=$1
    ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3`,[shop,limit,offset]);
  const rows:EmiDetail[]=[];
  for(const p of r.rows)rows.push(await readEmiPlan(tx,shop,p.id,opts.asOf));
  return {items:rows,limit,offset};
}
/**
 * Whole-shop report. Keyset pagination prevents the former first-100 clipping
 * and avoids duplicate/skipped pages when new plans are inserted at the head.
 * All calculated money still comes from readEmiPlan's canonical reconciliation.
 */
export async function emiAgingReport(tx:EmiTx,shop:string,asOf=dhakaToday()){
  const total=createEmiAgingAccumulator(asOf);
  let cursorAt:string|null=null,cursorId:string|null=null;
  for(;;){
    // Keep PostgreSQL's full microsecond timestamp; JS Date rounds to milliseconds
    // and can skip plans with the same transaction's created_at in keyset scans.
    const page:{rows:Array<{id:string;created_at_cursor:string}>}=await tx.query(`SELECT id,created_at::text AS created_at_cursor FROM showroom_emi_plans WHERE shop_id=$1
      AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid))
      ORDER BY created_at DESC,id DESC LIMIT 100`,[shop,cursorAt,cursorId]);
    if(!page.rows.length)break;
    for(const p of page.rows)total.add(await readEmiPlan(tx,shop,p.id,asOf));
    const last:{id:string;created_at_cursor:string}=page.rows[page.rows.length-1];
    cursorAt=last.created_at_cursor;cursorId=last.id;
    if(page.rows.length<100)break;
  }
  return total.finish();
}
