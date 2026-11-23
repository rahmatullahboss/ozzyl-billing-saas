/**
 * POS-EMI-02: owner-only read model, scoped to immutable shop + invoice.
 * No financial writer and no client-side balance calculations.
 */
import type {EmiTx,EmiDetail} from './showroom-emi-repository.js';
import {readEmiPlan,emiFail,invoiceEmiEvidence} from './showroom-emi-repository.js';
export type EmiListQuery={limit?:number;offset?:number;q?:string};
export type EmiContact={customerId:string|null;name:string;phone:string;invoiceNumber:string};
export type EmiListItem=EmiDetail&{customer:EmiContact};
const signedMinor=(v:unknown):bigint=>{
  if(!/^(0|[1-9]\d*|-[1-9]\d*)$/.test(String(v)))
    emiFail('EMI_HISTORY_DRIFT','Invalid signed historical amount');
  const amount=BigInt(String(v));
  if(amount>BigInt(Number.MAX_SAFE_INTEGER)||amount < -BigInt(Number.MAX_SAFE_INTEGER))
    emiFail('EMI_HISTORY_DRIFT','Unsafe signed historical amount');
  return amount;
};
const asMinor=(v:unknown):number=>{
  if(!/^(0|[1-9]\d*)$/.test(String(v)))emiFail('EMI_HISTORY_DRIFT','Invalid historical amount');
  const n=BigInt(String(v));
  if(n>BigInt(Number.MAX_SAFE_INTEGER))emiFail('EMI_HISTORY_DRIFT','Unsafe historical amount');
  return Number(n);
};
function contact(row:Record<string,unknown>):EmiContact{
  return {customerId:row.customer_id?String(row.customer_id):null,
    name:String(row.customer_name??''),phone:String(row.customer_phone??''),
    invoiceNumber:String(row.invoice_no??'').padStart(6,'0')};
}
export async function findOwnerEmiPlans(tx:EmiTx,shopId:string,options:EmiListQuery={}){
  const limit=options.limit??25,offset=options.offset??0,q=(options.q??'').trim();
  if(!Number.isSafeInteger(limit)||limit<1||limit>100||
      !Number.isSafeInteger(offset)||offset<0||q.length>120)
    emiFail('EMI_SEARCH_INVALID','Invalid EMI search or page',422);
  // strpos() treats % and _ literally. Exact invoice numbers are zero-padded.
  const from='FROM showroom_emi_plans p JOIN invoices i '+
    'ON i.shop_id=p.shop_id AND i.id=p.invoice_id '+
    "WHERE p.shop_id=$1 AND ($2='' OR "+
    "strpos(lower(coalesce(i.customer_name,'')),lower($2))>0 OR "+
    "strpos(lower(coalesce(i.customer_phone,'')),lower($2))>0 OR "+
    "strpos(lpad(i.invoice_no::text,6,'0'),$2)>0)";
  const count=await tx.query('SELECT COUNT(*)::text AS total '+from,[shopId,q]);
  const entries=await tx.query('SELECT p.id,i.customer_id,i.customer_name,i.customer_phone,i.invoice_no '+
    from+' ORDER BY p.created_at DESC,p.id DESC LIMIT $3 OFFSET $4',[shopId,q,limit,offset]);
  const total=asMinor(count.rows[0]?.total??0);
  const items:EmiListItem[]=[];
  for(const entry of entries.rows){
    const detail=await readEmiPlan(tx,shopId,entry.id);
    items.push({...detail,customer:contact(entry)});
  }
  return {items,limit,offset,total,hasNext:offset+items.length<total,query:q};
}
export async function findInvoiceEmiPlans(tx:EmiTx,shopId:string,invoiceId:string){
  const rows=await tx.query('SELECT p.id,i.customer_id,i.customer_name,i.customer_phone,i.invoice_no '+
    'FROM showroom_emi_plans p JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id '+
    'WHERE p.shop_id=$1 AND p.invoice_id=$2 '+
    "ORDER BY CASE WHEN p.status='ACTIVE' THEN 0 ELSE 1 END,p.created_at DESC,p.id DESC LIMIT 20",
    [shopId,invoiceId]);
  const items:EmiListItem[]=[];
  for(const entry of rows.rows)
    items.push({...await readEmiPlan(tx,shopId,entry.id),customer:contact(entry)});
  return {items};
}
export type EmiHistory={planId:string;revisions:Array<{
  revisionNo:number;frequency:'WEEKLY'|'MONTHLY';firstDueOn:string;
  installmentCount:number;principalMinor:number;paidBaselineMinor:number;
  reason:string;createdAt:string;
  installments:Array<{installmentNo:number;dueOn:string;dueMinor:number}>;
}>;events:Array<{action:string;reason:string;createdAt:string}>};
export async function readOwnerEmiHistory(tx:EmiTx,shopId:string,planId:string):Promise<EmiHistory>{
  const plan=await tx.query('SELECT id FROM showroom_emi_plans WHERE shop_id=$1 AND id=$2',
    [shopId,planId]);
  if(plan.rowCount!==1)emiFail('EMI_NOT_FOUND','EMI agreement not found',404);
  const revisions=await tx.query("SELECT revision_no,frequency,to_char(first_due_on,'YYYY-MM-DD') AS first_due_on,"+
    'installment_count,principal_minor::text,paid_baseline_minor::text,reason,created_at '+
    'FROM showroom_emi_revisions WHERE shop_id=$1 AND plan_id=$2 ORDER BY revision_no',[shopId,planId]);
  const installments=await tx.query("SELECT revision_no,installment_no,to_char(due_on,'YYYY-MM-DD') AS due_on,"+
    'due_minor::text FROM showroom_emi_installments '+
    'WHERE shop_id=$1 AND plan_id=$2 ORDER BY revision_no,installment_no',[shopId,planId]);
  const events=await tx.query('SELECT action,reason,created_at FROM showroom_emi_events '+
    'WHERE shop_id=$1 AND plan_id=$2 ORDER BY created_at,id',[shopId,planId]);
  const byRevision=new Map<number,EmiHistory['revisions'][number]>();
  for(const row of revisions.rows){
    const r:EmiHistory['revisions'][number]={
      revisionNo:Number(row.revision_no),frequency:row.frequency,firstDueOn:row.first_due_on,
      installmentCount:Number(row.installment_count),principalMinor:asMinor(row.principal_minor),
      paidBaselineMinor:asMinor(row.paid_baseline_minor),reason:String(row.reason),
      createdAt:new Date(row.created_at).toISOString(),installments:[]
    };
    byRevision.set(r.revisionNo,r);
  }
  for(const row of installments.rows){
    const rev=byRevision.get(Number(row.revision_no));
    if(!rev)emiFail('EMI_HISTORY_DRIFT','Schedule revision missing');
    rev.installments.push({
      installmentNo:Number(row.installment_no),dueOn:row.due_on,dueMinor:asMinor(row.due_minor)
    });
  }
  for(const rev of byRevision.values()){
    if(rev.installments.length!==rev.installmentCount||
      rev.installments.reduce((sum,x)=>sum+BigInt(x.dueMinor),0n)!==BigInt(rev.principalMinor))
      emiFail('EMI_HISTORY_DRIFT','Original schedule does not reconcile');
  }
  return {planId,revisions:[...byRevision.values()],
    events:events.rows.map(r=>({action:String(r.action),reason:String(r.reason),
      createdAt:new Date(r.created_at).toISOString()}))};
}
/**
 * Owner-only canonical payment / return / refund / exchange readback for EMI.
 * Never counts an EXCHANGE_CREDIT as cash. No new money/history writer.
 */
export type EmiMoneyHistory={
 invoiceId:string;
 payments:Array<{id:string;on:string|null;method:string;amountMinor:number}>;
 corrections:Array<{id:string;sourcePaymentId:string;reviewId:string;on:string|null;method:string;adjustmentMinor:number}>;
 returns:Array<{id:string;kind:'FULL'|'PARTIAL';at:string;creditMinor:number}>;
 refunds:Array<{id:string;at:string;method:string;amountMinor:number}>;
 originalExchange:null|{allocationId:string;replacementInvoiceId:string;internalCreditMinor:number};
 replacementExchange:null|{allocationId:string;originalInvoiceId:string;internalCreditMinor:number};
 totals:{paymentMinor:number;grossPaymentMinor:number;physicalCollectedMinor:number;
  recordedCorrectionMinor:number;netRecordedExternalMinor:number;noncashExchangeReceivedMinor:number;
  returnCreditMinor:number;refundMinor:number;physicalRefundMinor:number;
  noncashExchangeRefundMinor:number;remainingDueMinor:number};
};
export async function readOwnerEmiMoneyHistory(
 tx:EmiTx,shop:string,planId:string
):Promise<EmiMoneyHistory>{
 const plan=await tx.query<{invoice_id:string}>(
  'SELECT invoice_id FROM showroom_emi_plans WHERE shop_id=$1 AND id=$2',[shop,planId]);
 if(plan.rowCount!==1)emiFail('EMI_NOT_FOUND','EMI agreement not found',404);
 const invoice=plan.rows[0].invoice_id;
 const balance=await invoiceEmiEvidence(tx,shop,invoice);
 // A PoolClient is a single connection. Sequence its statements so the
 // read-only history remains compatible with pg 9 and scoped transactions.
 const payments=await tx.query(`SELECT id,method,amount_minor::text AS amount,
    to_jsonb(invoice_payments)->>'g16_correction_source_payment_id' AS correction_source,
    to_jsonb(invoice_payments)->>'g16_correction_review_id' AS correction_review,
    to_char(received_on,'YYYY-MM-DD') AS day
    FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2
    ORDER BY received_on NULLS LAST,received_at NULLS LAST,id`,[shop,invoice]);
 const returns=await tx.query(`SELECT id,'FULL' AS kind,credit_minor::text AS amount,recorded_at
    FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$2
    UNION ALL SELECT id,'PARTIAL' AS kind,credit_minor::text AS amount,recorded_at
    FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2
    ORDER BY recorded_at,id`,[shop,invoice]);
 const refunds=await tx.query(`SELECT id,method,amount_minor::text AS amount,recorded_at
    FROM refund_records WHERE shop_id=$1 AND invoice_id=$2
    ORDER BY recorded_at,id`,[shop,invoice]);
 const available=await tx.query<{available:boolean}>(
   "SELECT to_regclass('g10_exchange_allocations') IS NOT NULL AS available");
 const hasExchange=available.rows[0]?.available===true;
 const allocations=hasExchange
  ?await tx.query<{id:string;original_invoice_id:string;replacement_invoice_id:string;
   replacement_payment_id:string;original_refund_id:string;allocated_minor:string}>(`
    SELECT id,original_invoice_id,replacement_invoice_id,replacement_payment_id,
      original_refund_id,allocated_minor::text
    FROM g10_exchange_allocations
    WHERE shop_id=$1 AND (original_invoice_id=$2 OR replacement_invoice_id=$2)`,[shop,invoice])
  :{rows:[],rowCount:0};
 if(allocations.rows.length>1)emiFail('EMI_EXCHANGE_PROVENANCE_CONFLICT','Multiple exchange allocations for invoice');
 const total=(rows:ReadonlyArray<Record<string,unknown>>,predicate:(r:Record<string,unknown>)=>boolean=()=>true)=>
  rows.reduce((v,r)=>v+(predicate(r)?BigInt(asMinor(r.amount)):0n),0n);
 // Agent 3: the canonical invoice_payments journal can append a SIGNED
 // recorded-only correction. A negative number is not a cash refund, nor may
 // it be emitted as a receipt or treated as a positive collection. Verify the
 // exact original payment, immutable review and original posted audit before
 // reflecting the compensation in the customer's outstanding balance.
 const corrections=payments.rows.filter(x=>signedMinor(x.amount)<0n);
 const originalById=new Map(payments.rows.filter(x=>signedMinor(x.amount)>=0n)
   .map(x=>[String(x.id),x]));
 const reviewIds=corrections.map(x=>String(x.correction_review??''));
 const correctionIds=corrections.map(x=>String(x.id));
 const audited=corrections.length?await tx.query<{id:string;user_id:string;action:string;detail:Record<string,unknown>}>(`
   SELECT id,user_id,action,detail FROM audit_events
   WHERE shop_id=$1 AND target_id=$2 AND
    ((action='ORDER_PAYMENT_CORRECTION_POSTED' AND detail->>'compensatingPaymentId'=ANY($3::text[]))
     OR (action='ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED' AND id::text=ANY($4::text[])))
   ORDER BY created_at,id`,[shop,invoice,correctionIds,reviewIds]) :{rows:[]};
 const compensatedBySource=new Map<string,bigint>();
 const correctionHistory:EmiMoneyHistory['corrections']=[];
 for(const correction of corrections){
   const sourceId=String(correction.correction_source??''),reviewId=String(correction.correction_review??'');
   const source=originalById.get(sourceId),amount=-signedMinor(correction.amount);
   const audit=audited.rows.filter(e=>e.action==='ORDER_PAYMENT_CORRECTION_POSTED'&&
     e.detail?.compensatingPaymentId===correction.id);
   const review=audited.rows.filter(e=>e.action==='ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED'&&
     e.id===reviewId);
   if(!sourceId||!reviewId||!source||source.correction_source||source.correction_review||
     !['MANUAL_MOBILE','MANUAL_BANK'].includes(String(correction.method))||
     source.method!==correction.method||amount===0n||audit.length!==1||review.length!==1||
     audit[0].user_id!==review[0].user_id||
     audit[0].detail?.sourcePaymentId!==sourceId||
     audit[0].detail?.reviewId!==reviewId||
     audit[0].detail?.reversedRecordedMinor!==Number(amount)||
     audit[0].detail?.recordedOnly!==true||
     audit[0].detail?.externalReversalExecuted!==false||
     audit[0].detail?.physicalCashDisbursed!==false||
     review[0].detail?.paymentId!==sourceId||
     review[0].detail?.requestedMinor!==Number(amount))
     emiFail('EMI_CORRECTION_PROVENANCE_REQUIRED','Recorded correction lacks original audited payment evidence');
   const cumulative=(compensatedBySource.get(sourceId)??0n)+amount;
   if(cumulative>signedMinor(source.amount))
     emiFail('EMI_CORRECTION_SOURCE_EXCEEDED','Recorded correction exceeds original payment');
   compensatedBySource.set(sourceId,cumulative);
   correctionHistory.push({id:String(correction.id),sourcePaymentId:sourceId,reviewId,
     on:correction.day??null,method:String(correction.method),adjustmentMinor:Number(amount)});
 }
 if(payments.rows.some(x=>signedMinor(x.amount)>=0n&&
      (x.correction_source||x.correction_review)))
   emiFail('EMI_CORRECTION_PROVENANCE_REQUIRED','Positive payment cannot carry correction identity');
 const paymentTotal=payments.rows.reduce((n,x)=>n+signedMinor(x.amount),0n);
 const grossPayment=payments.rows.reduce((n,x)=>n+(signedMinor(x.amount)>0n?signedMinor(x.amount):0n),0n);
 const correctionTotal=corrections.reduce((n,x)=>n-signedMinor(x.amount),0n);
 const refundTotal=total(refunds.rows),returnTotal=total(returns.rows);
 const internalReceived=total(payments.rows,r=>r.method==='EXCHANGE_CREDIT');
 const internalRefund=total(refunds.rows,r=>r.method==='EXCHANGE_CREDIT');
 const a=allocations.rows[0];
 const originalExchange=a?.original_invoice_id===invoice
  ?{allocationId:a.id,replacementInvoiceId:a.replacement_invoice_id,internalCreditMinor:asMinor(a.allocated_minor)}:null;
 const replacementExchange=a?.replacement_invoice_id===invoice
  ?{allocationId:a.id,originalInvoiceId:a.original_invoice_id,internalCreditMinor:asMinor(a.allocated_minor)}:null;
 // A noncash payment/refund is valid only with original restricted G10
 // allocation identity. Mutable client labels are never financial evidence.
 if((internalReceived>0n&&(payments.rows.filter(x=>x.method==='EXCHANGE_CREDIT').length!==1||
      !replacementExchange||internalReceived!==BigInt(replacementExchange.internalCreditMinor)||
      payments.rows.find(x=>x.method==='EXCHANGE_CREDIT')?.id!==a?.replacement_payment_id))||
    (internalRefund>0n&&(refunds.rows.filter(x=>x.method==='EXCHANGE_CREDIT').length!==1||
      !originalExchange||internalRefund!==BigInt(originalExchange.internalCreditMinor)||
      refunds.rows.find(x=>x.method==='EXCHANGE_CREDIT')?.id!==a?.original_refund_id))||
    (originalExchange&&internalRefund!==BigInt(originalExchange.internalCreditMinor))||
    (replacementExchange&&internalReceived!==BigInt(replacementExchange.internalCreditMinor)))
    emiFail('EMI_EXCHANGE_PROVENANCE_REQUIRED','Noncash EMI amount requires original restricted exchange allocation');
 if(paymentTotal!==BigInt(balance.paymentsSumMinor)||
   refundTotal!==BigInt(balance.refundMinor)||
   returnTotal!==BigInt(balance.returnCreditMinor))
   emiFail('EMI_HISTORY_DRIFT','Canonical financial history does not match invoice');
 const safe=(v:bigint)=>asMinor(v.toString());
 return {invoiceId:invoice,
  payments:payments.rows.filter(x=>signedMinor(x.amount)>=0n).map(x=>({
    id:x.id,on:x.day??null,method:String(x.method),amountMinor:asMinor(x.amount)})),
  corrections:correctionHistory,
  returns:returns.rows.map(x=>({id:x.id,kind:x.kind as 'FULL'|'PARTIAL',
    at:new Date(x.recorded_at).toISOString(),creditMinor:asMinor(x.amount)})),
  refunds:refunds.rows.map(x=>({id:x.id,at:new Date(x.recorded_at).toISOString(),
    method:String(x.method),amountMinor:asMinor(x.amount)})),
  originalExchange,replacementExchange,
  totals:{paymentMinor:safe(paymentTotal),grossPaymentMinor:safe(grossPayment),
   physicalCollectedMinor:safe(grossPayment-internalReceived),
   recordedCorrectionMinor:safe(correctionTotal),
   netRecordedExternalMinor:safe(grossPayment-internalReceived-correctionTotal),
   noncashExchangeReceivedMinor:safe(internalReceived),
   returnCreditMinor:safe(returnTotal),
   refundMinor:safe(refundTotal),
   physicalRefundMinor:safe(refundTotal-internalRefund),
   noncashExchangeRefundMinor:safe(internalRefund),
   remainingDueMinor:balance.remainingDueMinor}
 };
}
