import type {PoolClient,QueryResult} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {g16PrincipalTx,g16Fail,type G16Principal} from './g16-common.js';

const input=z.strictObject({paymentId:z.uuid(),amountMinor:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
 reason:z.string().trim().min(8).max(300),targetMethod:z.enum(['CASH','MANUAL_BANK','MANUAL_MOBILE']).optional()});
export const correctionReviewInput=input;
export const correctionWithdrawInput=z.strictObject({reason:z.string().trim().min(8).max(300)});
export const correctionRecordInput=input.extend({snapshotDigest:z.string().regex(/^[a-f0-9]{64}$/),reviewOnly:z.literal(true)});
type Input=z.infer<typeof input>;
type Invoice={id:string;status:string;paid:string;total:string;credit:string;refund:string;collected:string;coverage:boolean;updatedAt:string;branchId:string|null;trackedOrder:boolean;cashierUserId:string;createdAt:string};
type Payment={id:string;method:string;amount:string;allocated:string;corrected:string;correctionReviewId:string|null;correctionPairedId:string|null;branchId:string|null;receivedAt:string|null;reference:string|null;receivedBy:string|null};

/** Owner evidence review only. No adjustment of payment, return, invoice,
 * drawer, provider, financial totals or stock. The later approved correction
 * writer must reconcile all original payment and refund history again. */
export async function previewPaymentCorrectionTx(tx:PoolClient,p:G16Principal,invoiceId:string,body:Input,lock=false){
 const shop=p.actor.shopId;
 await g16PrincipalTx(tx,p,true);
 const authority=await tx.query<{ready:boolean}>(`SELECT EXISTS(SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE')
 AND to_regclass('public.g16_refund_payment_allocations') IS NOT NULL AS ready`,[shop]);
 if(!authority.rows[0]?.ready)g16Fail('G16_CORRECTION_REVIEW_NOT_READY');
 // Acquire the invoice lock in a separate statement before reading totals.
 // At READ COMMITTED the subsequent query sees concurrent committed payments.
 if(lock){
  const locked=await tx.query('SELECT id FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shop,invoiceId]);
  if(!locked.rowCount)g16Fail('G16_CORRECTION_INVOICE_NOT_FOUND',404);
 }
 const i=(await tx.query<Invoice>(`
 SELECT i.id,i.status,i.paid_minor::text paid,i.total_minor::text total,i.issue_branch_id AS "branchId",
 i.tracked_order AS "trackedOrder",i.cashier_user_id AS "cashierUserId",i.created_at::text AS "createdAt",
 i.updated_at::text AS "updatedAt",
 (COALESCE((SELECT sum(r.credit_minor) FROM invoice_order_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)
 +COALESCE((SELECT sum(r.credit_minor) FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0))::text credit,
 COALESCE((SELECT sum(f.amount_minor) FROM refund_records f WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id),0)::text refund,
 COALESCE((SELECT sum(p.amount_minor) FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id),0)::text collected,
 NOT EXISTS(SELECT 1 FROM refund_records f WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id
  AND f.amount_minor<>(SELECT COALESCE(sum(a.amount_minor),0) FROM g16_refund_payment_allocations a WHERE a.shop_id=f.shop_id AND a.refund_id=f.id))
 AND NOT EXISTS(SELECT 1 FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id
   AND (p.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE') OR p.collected_branch_id IS NULL OR p.received_at IS NULL OR p.received_by IS NULL))
 AS coverage
 FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shop,invoiceId])).rows[0];
 if(!i)g16Fail('G16_CORRECTION_INVOICE_NOT_FOUND',404);
 const source=(await tx.query<Payment>(`
 SELECT p.id,p.method,p.amount_minor::text amount,p.collected_branch_id AS "branchId",p.received_at::text AS "receivedAt",
  p.received_by AS "receivedBy",p.reference,
  COALESCE((SELECT sum(a.amount_minor) FROM g16_refund_payment_allocations a WHERE a.shop_id=p.shop_id AND a.payment_id=p.id),0)::text allocated,
  COALESCE((SELECT SUM(-c.amount_minor) FROM invoice_payments c WHERE c.shop_id=p.shop_id AND c.invoice_id=p.invoice_id AND (to_jsonb(c)->>'g16_correction_source_payment_id')=p.id::text),0)::text corrected,
  to_jsonb(p)->>'g16_correction_review_id' AS "correctionReviewId",
  to_jsonb(p)->>'g16_correction_paired_payment_id' AS "correctionPairedId"
 FROM invoice_payments p WHERE p.shop_id=$1 AND p.invoice_id=$2 AND p.id=$3`,[shop,invoiceId,body.paymentId])).rows[0];
 if(!source)g16Fail('G16_CORRECTION_PAYMENT_NOT_FOUND',404);
 if(BigInt(source.amount)<=0n||source.correctionReviewId||(source.method==='CASH'&&source.correctionPairedId))g16Fail('G16_CORRECTION_SOURCE_INVALID',422);
 const total=BigInt(i.total),paid=BigInt(i.paid),credit=BigInt(i.credit),refund=BigInt(i.refund),
  net=paid-refund,due=total-credit-net,remaining=BigInt(source.amount)-BigInt(source.allocated)-BigInt(source.corrected),requested=BigInt(body.amountMinor);
 if(i.status!=='POSTED'||!i.branchId||!i.coverage||i.paid!==i.collected||remaining<0n||net<0n||due<0n||refund>credit||credit>total)
  g16Fail('G16_CORRECTION_ORIGINAL_HISTORY_UNSAFE');
 if(requested>remaining||requested>net)g16Fail('G16_CORRECTION_EXCEEDS_ORIGINAL_PAYMENT',422);
 // An immediate POS sale is already fulfilled/fully paid: allow only equal-value
 // recorded CASH↔manual method reclassification, never create an uncollectable debt.
 if(!i.trackedOrder&&(!body.targetMethod||
   (source.method!=='CASH'&&body.targetMethod!=='CASH')||paid!==total||refund!==0n||credit!==0n||
   source.branchId!==i.branchId||source.receivedBy!==i.cashierUserId||!source.receivedAt||
   new Date(source.receivedAt).getTime()<new Date(i.createdAt).getTime()))
   g16Fail('G16_RETAIL_CASH_METHOD_ONLY',409);
 if(body.targetMethod&&(!['CASH','MANUAL_BANK','MANUAL_MOBILE'].includes(source.method)||body.targetMethod===source.method))
  g16Fail('G16_RECLASS_METHOD_UNSAFE',422);
 const review={invoiceId,invoiceType:i.trackedOrder?'TRACKED' as const:'IMMEDIATE_RETAIL' as const,paymentId:source.id,sourceMethod:source.method,sourceBranchId:source.branchId,sourceRecordedAt:source.receivedAt,
  originalPaymentMinor:source.amount,remainingSourceMinor:String(remaining),requestedMinor:body.amountMinor,currentDueMinor:String(due),
  hypotheticalDueMinor:String(body.targetMethod?due:due+requested),hypotheticalNetCollectedMinor:String(body.targetMethod?net:net-requested),
  ...(body.targetMethod?{targetMethod:body.targetMethod}:{}),
  currentCreditMinor:i.credit,currentRefundMinor:i.refund,reason:body.reason,
  postingAllowed:false as const,reviewOnly:true as const,physicalCashDisbursed:false as const,externalReversalExecuted:false as const};
 const snapshotDigest=createHash('sha256').update(JSON.stringify({shop,actor:p.actor.id,i,source,review})).digest('hex');
 return {...review,snapshotDigest};
}
export async function recordPaymentCorrectionReviewTx(tx:PoolClient,p:G16Principal,invoiceId:string,body:z.infer<typeof correctionRecordInput>){
 const review=await previewPaymentCorrectionTx(tx,p,invoiceId,body,true);
 if(review.snapshotDigest!==body.snapshotDigest)g16Fail('G16_CORRECTION_STALE_REVIEW');
 const old=await tx.query<{id:string}>("SELECT id FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED' AND detail->>'snapshotDigest'=$3 LIMIT 1",[p.actor.shopId,invoiceId,review.snapshotDigest]);
 if(old.rows.length)g16Fail('G16_CORRECTION_REVIEW_ALREADY_EXISTS');
 const saved=await tx.query<{id:string;createdAt:Date}>(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
 VALUES($1,$2,'ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED',$3,$4::jsonb) RETURNING id,created_at AS "createdAt"`,
 [p.actor.shopId,p.actor.id,invoiceId,JSON.stringify(review)]);
 return {...review,reviewId:saved.rows[0].id,recordedAt:saved.rows[0].createdAt.toISOString(),status:'PENDING_CANONICAL_WRITER' as const};
}
/** Withdraw only an original pending review, never a payment or money event. */
export async function withdrawPaymentCorrectionReviewTx(tx:PoolClient,p:G16Principal,invoiceId:string,reviewId:string,body:z.infer<typeof correctionWithdrawInput>){
 const shop=p.actor.shopId;
 await g16PrincipalTx(tx,p,true);
 const locked=await tx.query('SELECT id FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shop,invoiceId]);
 if(!locked.rowCount)g16Fail('G16_CORRECTION_INVOICE_NOT_FOUND',404);
 const original=(await tx.query('SELECT id,detail FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND id=$3 AND action=\'ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED\'',[shop,invoiceId,reviewId])).rows[0];
 if(!original)g16Fail('G16_CORRECTION_REVIEW_NOT_FOUND',404);
 const prior=await tx.query("SELECT id FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='ORDER_PAYMENT_CORRECTION_REVIEW_WITHDRAWN' AND detail->>'reviewId'=$3 LIMIT 1",[shop,invoiceId,reviewId]);
 if(prior.rowCount)g16Fail('G16_CORRECTION_ALREADY_WITHDRAWN');
 const posted=await tx.query("SELECT id FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2 AND (to_jsonb(invoice_payments)->>'g16_correction_review_id')=$3",[shop,invoiceId,reviewId]);
 if(posted.rowCount)g16Fail('G16_CORRECTION_ALREADY_POSTED');
 const detail={reviewId,reason:body.reason,snapshotDigest:original.detail.snapshotDigest,postingAllowed:false,reviewOnly:true,physicalCashDisbursed:false,externalReversalExecuted:false};
 const saved=await tx.query<{id:string;createdAt:Date}>(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
 VALUES($1,$2,'ORDER_PAYMENT_CORRECTION_REVIEW_WITHDRAWN',$3,$4::jsonb) RETURNING id,created_at AS "createdAt"`,[shop,p.actor.id,invoiceId,JSON.stringify(detail)]);
 return {...detail,invoiceId,withdrawalId:saved.rows[0].id,withdrawnAt:saved.rows[0].createdAt.toISOString(),status:'WITHDRAWN' as const};
}
export async function listPaymentCorrectionReviewsTx(tx:PoolClient,p:G16Principal,invoiceId:string){
 await g16PrincipalTx(tx,p,true);
 const found=await tx.query('SELECT id FROM invoices WHERE shop_id=$1 AND id=$2',[p.actor.shopId,invoiceId]);
 if(!found.rowCount)g16Fail('G16_CORRECTION_INVOICE_NOT_FOUND',404);
 const rows=await tx.query(`SELECT a.id AS "reviewId",a.created_at AS "recordedAt",a.user_id AS "actorId",a.detail,
 w.id AS "withdrawalId",w.created_at AS "withdrawnAt",w.detail->>'reason' AS "withdrawalReason",
  COALESCE(to_jsonb(c)->>'g16_cash_correction_shift_id',
    to_jsonb(rc)->>'g16_cash_correction_shift_id') AS "cashCorrectionShiftId",
  c.id AS "compensatingPaymentId",c.received_at AS "postedAt",
  rc.id AS "reclassifiedPaymentId"
 FROM audit_events a LEFT JOIN LATERAL (
  SELECT id,created_at,detail FROM audit_events x WHERE x.shop_id=a.shop_id AND x.target_id=a.target_id
   AND x.action='ORDER_PAYMENT_CORRECTION_REVIEW_WITHDRAWN' AND x.detail->>'reviewId'=a.id::text
  ORDER BY x.created_at,x.id LIMIT 1
 ) w ON true
 LEFT JOIN invoice_payments c ON c.shop_id=a.shop_id AND c.invoice_id=a.target_id AND (to_jsonb(c)->>'g16_correction_review_id')=a.id::text
 LEFT JOIN invoice_payments rc ON rc.shop_id=a.shop_id AND rc.invoice_id=a.target_id AND (to_jsonb(rc)->>'g16_correction_paired_payment_id')=c.id::text
 WHERE a.shop_id=$1 AND a.target_id=$2 AND a.action='ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED'
 ORDER BY a.created_at DESC,a.id DESC LIMIT 51`,[p.actor.shopId,invoiceId]);
 return {reviews:rows.rows.slice(0,50).map(r=>({...r.detail,reviewId:r.reviewId,recordedAt:r.recordedAt,actorId:r.actorId,status:r.compensatingPaymentId&&r.cashCorrectionShiftId&&r.reclassifiedPaymentId?'POSTED_CASH_METHOD_RECLASSIFICATION':r.compensatingPaymentId&&r.cashCorrectionShiftId?'POSTED_CASH_CORRECTION':r.compensatingPaymentId&&r.reclassifiedPaymentId?'POSTED_NONCASH_METHOD_RECLASSIFICATION':r.compensatingPaymentId?'POSTED_NONCASH_CORRECTION':r.withdrawalId?'WITHDRAWN':'PENDING_CANONICAL_WRITER',postingAllowed:false,...(r.compensatingPaymentId?{compensatingPaymentId:r.compensatingPaymentId,postedAt:r.postedAt}:{}),...(r.reclassifiedPaymentId?{reclassifiedPaymentId:r.reclassifiedPaymentId}:{}),...(r.withdrawalId?{withdrawalId:r.withdrawalId,withdrawnAt:r.withdrawnAt,withdrawalReason:r.withdrawalReason}:{})})),hasMore:rows.rows.length>50};
}

/** Post a non-cash correction in the original invoice_payments journal. Never
 * assert physical disbursement, external refund, or provider settlement. */
export async function postOriginalNonCashPaymentCorrectionTx(
 tx:PoolClient,p:G16Principal,invoiceId:string,reviewId:string,expectedDigest:string
){
 await g16PrincipalTx(tx,p,true);
 const shop=p.actor.shopId;
 const orig=(await tx.query<{user_id:string;detail:{paymentId:string;requestedMinor:number;reason:string;snapshotDigest:string}}>(
  "SELECT user_id,detail FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND id=$3 AND action='ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED'",
  [shop,invoiceId,reviewId])).rows[0];
 if(!orig||orig.user_id!==p.actor.id||orig.detail.snapshotDigest!==expectedDigest||('targetMethod' in orig.detail))
  g16Fail('G16_CORRECTION_REVIEW_NOT_FOUND_OR_STALE',409);
 const review=await previewPaymentCorrectionTx(tx,p,invoiceId,{
  paymentId:orig.detail.paymentId,amountMinor:orig.detail.requestedMinor,reason:orig.detail.reason
 },true);
 if(review.snapshotDigest!==expectedDigest)g16Fail('G16_CORRECTION_STALE_REVIEW');
 if(!['MANUAL_BANK','MANUAL_MOBILE'].includes(review.sourceMethod))
  g16Fail('G16_CORRECTION_CASH_REQUIRES_PHYSICAL_RECONCILIATION',409);
 const exists=await tx.query<{ready:boolean}>(`SELECT to_regprocedure(
 'public.g16_post_original_non_cash_payment_correction(uuid,uuid,uuid,uuid,uuid,text,bigint,text)') IS NOT NULL AS ready`);
 if(!exists.rows[0]?.ready)g16Fail('G16_CORRECTION_POSTING_SCHEMA_NOT_ADMITTED',409);
 const posted=await tx.query<{payment_id:string;posted_at:Date;net_paid_minor:string}>(`
  SELECT payment_id,posted_at,net_paid_minor::text FROM public.g16_post_original_non_cash_payment_correction(
   $1,$2,$3,$4,$5,$6,$7,$8)`,[shop,invoiceId,review.paymentId,reviewId,p.actor.id,
   p.sessionHash,review.requestedMinor,review.snapshotDigest]);
 const row=posted.rows[0];if(!row?.payment_id||!row.posted_at)g16Fail('G16_CORRECTION_POSTING_RECEIPT_MISSING');
 return {invoiceId,reviewId,sourcePaymentId:review.paymentId,compensatingPaymentId:row.payment_id,
  sourceMethod:review.sourceMethod,sourceBranchId:review.sourceBranchId,
  reversedRecordedMinor:review.requestedMinor,netPaidMinor:row.net_paid_minor,
  postedAt:row.posted_at instanceof Date?row.posted_at.toISOString():String(row.posted_at),
  status:'POSTED_NONCASH_CORRECTION' as const,reviewOnly:false as const,
  recordedOnly:true as const,physicalCashDisbursed:false as const,externalReversalExecuted:false as const};
}

/** Canonical manual method reclassification, as an equal and opposite pair of
 * signed collection events in invoice_payments. Total paid/due stays unchanged.
 * Never crosses CASH or claims any actual external settlement. */
export async function postOriginalManualMethodReclassificationTx(
 tx:PoolClient,p:G16Principal,invoiceId:string,reviewId:string,expectedDigest:string
){
 await g16PrincipalTx(tx,p,true);
 const shop=p.actor.shopId;
 const orig=(await tx.query<{user_id:string;detail:{paymentId:string;requestedMinor:number;reason:string;snapshotDigest:string;targetMethod?:'MANUAL_BANK'|'MANUAL_MOBILE'}}>(
  "SELECT user_id,detail FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND id=$3 AND action='ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED'",
  [shop,invoiceId,reviewId])).rows[0];
 const target=orig?.detail.targetMethod;
 if(!orig||orig.user_id!==p.actor.id||orig.detail.snapshotDigest!==expectedDigest||!target)
  g16Fail('G16_RECLASS_REVIEW_NOT_FOUND_OR_STALE',409);
 const review=await previewPaymentCorrectionTx(tx,p,invoiceId,{
  paymentId:orig.detail.paymentId,amountMinor:orig.detail.requestedMinor,
  reason:orig.detail.reason,targetMethod:target
 },true);
 if(review.snapshotDigest!==expectedDigest)g16Fail('G16_RECLASS_STALE_REVIEW',409);
 if(!['MANUAL_BANK','MANUAL_MOBILE'].includes(review.sourceMethod)||!['MANUAL_BANK','MANUAL_MOBILE'].includes(target??'')||review.sourceMethod===target)
  g16Fail('G16_RECLASS_METHOD_UNSAFE',409);
 const exists=await tx.query<{ready:boolean}>(`SELECT to_regprocedure(
  'public.g16_post_original_manual_method_reclassification(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text)') IS NOT NULL AS ready`);
 if(!exists.rows[0]?.ready)g16Fail('G16_RECLASS_POSTING_SCHEMA_NOT_ADMITTED',409);
 const posted=await tx.query<{reversal_payment_id:string;reclassified_payment_id:string;posted_at:Date;net_paid_minor:string}>(`
  SELECT reversal_payment_id,reclassified_payment_id,posted_at,net_paid_minor::text
  FROM public.g16_post_original_manual_method_reclassification($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
  [shop,invoiceId,review.paymentId,reviewId,p.actor.id,p.sessionHash,
   review.requestedMinor,target,review.snapshotDigest]);
 const row=posted.rows[0];
 if(!row?.reversal_payment_id||!row?.reclassified_payment_id||!row.posted_at)
  g16Fail('G16_RECLASS_POSTING_RECEIPT_MISSING');
 return {invoiceId,reviewId,sourcePaymentId:review.paymentId,
  compensatingPaymentId:row.reversal_payment_id,reclassifiedPaymentId:row.reclassified_payment_id,
  sourceMethod:review.sourceMethod,targetMethod:target,sourceBranchId:review.sourceBranchId,
  reclassifiedRecordedMinor:review.requestedMinor,netPaidMinor:row.net_paid_minor,
  postedAt:row.posted_at instanceof Date?row.posted_at.toISOString():String(row.posted_at),
  status:'POSTED_NONCASH_METHOD_RECLASSIFICATION' as const,reviewOnly:false as const,
  recordedOnly:true as const,physicalCashDisbursed:false as const,externalReversalExecuted:false as const};
}


/** Corrections touching the original physical drawer: owner-confirmed COUNT,
 * source-linked cash de-attribution (never a refund payout), or a freshly
 * attributed physical CASH receipt. Same original invoice/payment journal.
 * Pending migration: function-not-admitted is a firm 409, never a fallback. */
export async function postOriginalCashPaymentAdjustmentTx(
 tx:PoolClient,p:G16Principal,invoiceId:string,reviewId:string,expectedDigest:string,
 shiftId:string,observedCashMinor:string,confirmedCashReconciliation:true
){
 await g16PrincipalTx(tx,p,true);
 const shop=p.actor.shopId;
 const orig=(await tx.query<{user_id:string;detail:{paymentId:string;requestedMinor:number;reason:string;snapshotDigest:string;targetMethod?:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE'}}>(
  "SELECT user_id,detail FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND id=$3 AND action='ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED'",
  [shop,invoiceId,reviewId])).rows[0];
 if(!orig||orig.user_id!==p.actor.id||orig.detail.snapshotDigest!==expectedDigest)
  g16Fail('G16_CASH_CORRECTION_REVIEW_NOT_FOUND_OR_STALE',409);
 const review=await previewPaymentCorrectionTx(tx,p,invoiceId,{
  paymentId:orig.detail.paymentId,amountMinor:orig.detail.requestedMinor,
  reason:orig.detail.reason,...(orig.detail.targetMethod?{targetMethod:orig.detail.targetMethod}:{})
 },true);
 if(review.snapshotDigest!==expectedDigest)g16Fail('G16_CASH_CORRECTION_STALE_REVIEW');
 if(review.sourceMethod!=='CASH'&&review.targetMethod!=='CASH')
  g16Fail('G16_CASH_CORRECTION_METHOD_UNSAFE',422);
 if(!/^(0|[1-9]\d*)$/.test(observedCashMinor)||
  BigInt(observedCashMinor)>BigInt(Number.MAX_SAFE_INTEGER)||confirmedCashReconciliation!==true)
  g16Fail('G16_CASH_CORRECTION_COUNTED_CASH_REQUIRED',422);
 const exists=await tx.query<{ready:boolean}>(`SELECT to_regprocedure(
 'public.g16_post_original_cash_payment_adjustment(uuid,uuid,uuid,uuid,uuid,text,bigint,text,uuid,bigint,boolean)') IS NOT NULL AS ready`);
 if(!exists.rows[0]?.ready)g16Fail('G16_CASH_CORRECTION_SCHEMA_NOT_ADMITTED',409);
 let posted:QueryResult<{reversal_payment_id:string;replacement_payment_id:string|null;drawer_event_id:string;posted_at:Date;net_paid_minor:string}>;
 try{
  posted=await tx.query<{reversal_payment_id:string;replacement_payment_id:string|null;drawer_event_id:string;posted_at:Date;net_paid_minor:string}>(`
   SELECT reversal_payment_id,replacement_payment_id,drawer_event_id,posted_at,net_paid_minor::text
   FROM public.g16_post_original_cash_payment_adjustment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
   [shop,invoiceId,review.paymentId,reviewId,p.actor.id,p.sessionHash,review.requestedMinor,
    review.snapshotDigest,shiftId,observedCashMinor,confirmedCashReconciliation]);
 }catch(e){
  const code=(e as {code?:string}).code,msg=(e as {message?:string}).message??'';
  if((code==='23514'||code==='42501')&&/^G16_CASH_CORRECTION_[A-Z_]+$/.test(msg))
   g16Fail(msg,code==='42501'?403:409);
  throw e;
 }
 const row=posted.rows[0];
 if(!row?.reversal_payment_id||!row.drawer_event_id||!row.posted_at||
   (Boolean(review.targetMethod)!==Boolean(row.replacement_payment_id)))
  g16Fail('G16_CASH_CORRECTION_POSTING_RECEIPT_MISSING');
 return {invoiceId,reviewId,sourcePaymentId:review.paymentId,
  compensatingPaymentId:row.reversal_payment_id,...(row.replacement_payment_id?{reclassifiedPaymentId:row.replacement_payment_id}:{}),
  drawerEventId:row.drawer_event_id,cashShiftId:shiftId,
  sourceMethod:review.sourceMethod,...(review.targetMethod?{targetMethod:review.targetMethod}:{}),
  sourceBranchId:review.sourceBranchId,recordedCorrectionMinor:review.requestedMinor,
  cashDrawerExpectedAfterMinor:observedCashMinor,netPaidMinor:row.net_paid_minor,
  postedAt:row.posted_at instanceof Date?row.posted_at.toISOString():String(row.posted_at),
  status:review.targetMethod?'POSTED_CASH_METHOD_RECLASSIFICATION' as const:'POSTED_CASH_CORRECTION' as const,
  recordedOnly:true as const,physicalCashDisbursed:false as const,externalReversalExecuted:false as const};
}
