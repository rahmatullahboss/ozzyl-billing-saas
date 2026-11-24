/**
 * POS-EMI / G10: reconcile an already posted ORIGINAL exchange inside the
 * SAME PoolClient as its return, replacement invoice and money writers.
 *
 * This is NOT a stock, invoice, refund, collection or credit writer.
 * A00 must certify the restricted G10 allocation and G16 original writers
 * before a route can use it for ACTIVE shops.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import {recheckOrderActor} from '../order-delivery-repository.js';
import {requireShopCommerceCapability} from '../commerce-shop-capability-authority.js';
import {
  cancelEmiPlan,createEmiPlan,invoiceEmiEvidence,rescheduleEmiPlan,
  type EmiTerms
} from '../showroom-emi-repository.js';

export type ExchangeEmiSignedTerms=EmiTerms&{reason:string};
export type ExchangeEmiCommand={
  originalInvoiceId:string;
  replacementInvoiceId:string;
  originalReschedule?:ExchangeEmiSignedTerms;
  replacementAgreement?:ExchangeEmiSignedTerms;
};
export class ExchangeEmiError extends Error{
  readonly statusCode=409;
  constructor(readonly code:string){super(code);}
}
const deny=(code:string):never=>{throw new ExchangeEmiError(code);};
const exact=(v:unknown):bigint=>{
  const str=String(v);
  if(!/^(0|[1-9][0-9]*)$/.test(str))deny('G10_EMI_ALLOCATION_INVALID');
  const n=BigInt(str);
  if(n>BigInt(Number.MAX_SAFE_INTEGER))deny('G10_EMI_ALLOCATION_OVERFLOW');
  return n;
};
type Allocation={
  id:string;allocated_minor:string;refund_minor:string;payment_minor:string;
  return_credit_minor:string;actor_user_id:string
};
async function activePlan(tx:PoolClient,shop:string,invoice:string){
  const plans=await tx.query<{id:string}>(
    "SELECT id FROM showroom_emi_plans WHERE shop_id=$1 AND invoice_id=$2 AND status='ACTIVE' "+
    'ORDER BY created_at DESC,id DESC LIMIT 2',[shop,invoice]);
  if(plans.rows.length>1)deny('G10_EMI_MULTIPLE_ACTIVE_PLANS');
  return plans.rows[0]?.id??null;
}
/** Prove the original EMI writer appended its immutable event IN THIS TX,
 * not an older plan/audit or a synthetic returned DTO. */
async function assertNewEmiEventTx(tx:PoolClient,shop:string,invoice:string,
  plan:string,actor:string,action:'CREATED'|'RESCHEDULED'|'CANCELLED'){
  const q=await tx.query<{n:number}>(`SELECT COUNT(*)::int AS n
    FROM showroom_emi_events
    WHERE shop_id=$1 AND invoice_id=$2 AND plan_id=$3
      AND actor_user_id=$4 AND action=$5
      AND xmin=pg_current_xact_id()::xid`,
  [shop,invoice,plan,actor,action]);
  if(q.rows[0]?.n!==1)deny('G10_EMI_ORIGINAL_EVENT_RECEIPT_MISSING');
}

/**
 * Call after the canonical exchange allocation has been inserted, before
 * committing the outer exchange idempotency response.
 * Caller must have locked the old invoice first; this rechecks both invoices,
 * the exact allocation, original refund and replacement payment and applies
 * only original EMI plan/event writers. Any error rolls back ALL preceding
 * physical and financial work through the caller's outer transaction.
 */
export async function reconcileExchangeEmiInTx(
  tx:PoolClient,actor:ShopActor,input:ExchangeEmiCommand
){
  if(actor.role!=='OWNER')deny('G10_EMI_OWNER_REQUIRED');
  await recheckOrderActor(tx,actor,true,true);
  const shop=actor.shopId;
  if(input.originalInvoiceId===input.replacementInvoiceId)
    deny('G10_EMI_IDENTICAL_INVOICE');
  const original=await invoiceEmiEvidence(tx,shop,input.originalInvoiceId,true);
  const replacement=await invoiceEmiEvidence(tx,shop,input.replacementInvoiceId,true);
  if(!original.trackedOrder||!replacement.trackedOrder||
     !['POSTED','REFUNDED'].includes(original.invoiceStatus)||
     replacement.invoiceStatus!=='POSTED')
    deny('G10_EMI_ORIGINAL_INVOICES_REQUIRED');
  const proved=await tx.query<Allocation>(
    'SELECT a.id,a.allocated_minor::text, a.actor_user_id, '+
    'f.amount_minor::text AS refund_minor,p.amount_minor::text AS payment_minor, '+
    'r.credit_minor::text AS return_credit_minor '+
    'FROM g10_exchange_allocations a '+
    'JOIN invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.original_return_id '+
    'AND r.invoice_id=a.original_invoice_id AND r.actor_user_id=a.actor_user_id '+
    'JOIN refund_records f ON f.shop_id=a.shop_id AND f.id=a.original_refund_id '+
    "AND f.invoice_id=a.original_invoice_id AND f.partial_return_id=r.id AND f.method='EXCHANGE_CREDIT' "+
    'JOIN invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.replacement_payment_id '+
    "AND p.invoice_id=a.replacement_invoice_id AND p.method='EXCHANGE_CREDIT' "+
    // Immutable original allocation is INSERT+SELECT only for the dedicated
    // executor. FOR SHARE would require UPDATE privilege and wrongly deny it;
    // the outer transaction already holds the original invoice FOR UPDATE.
    'WHERE a.shop_id=$1 AND a.original_invoice_id=$2 AND a.replacement_invoice_id=$3',
    [shop,input.originalInvoiceId,input.replacementInvoiceId]);
  if(proved.rows.length!==1||proved.rows[0].actor_user_id!==actor.id)
    deny('G10_EMI_CANONICAL_EXCHANGE_PROOF_REQUIRED');
  const proof=proved.rows[0],applied=exact(proof.allocated_minor);
  if(applied===0n||applied!==exact(proof.refund_minor)||
     applied!==exact(proof.payment_minor)||
     applied>exact(proof.return_credit_minor))
    deny('G10_EMI_CANONICAL_EXCHANGE_AMOUNT_MISMATCH');
  // The original G10/079 migration can be installed WITHOUT optional
  // showroom EMI. Absence of that relation means no database EMI agreement
  // could have been created; permit unfinanced legacy exchange only.
  // A signed owner EMI request MUST NOT silently downgrade to ordinary due.
  const readiness=await tx.query<{installed:boolean}>(
    "SELECT to_regclass('showroom_emi_plans') IS NOT NULL AS installed");
  const installed=readiness.rows[0]?.installed===true;
  if(!installed&&(input.originalReschedule||input.replacementAgreement))
    deny('G10_EMI_SCHEMA_UNAVAILABLE');
  // Exact immutable credit must already be reflected in the original money
  // aggregates. EMI must not invent a payment to clear the original plan.
  const originalPlanId=installed?await activePlan(tx,shop,input.originalInvoiceId):null;
  const replacementPlanId=installed?await activePlan(tx,shop,input.replacementInvoiceId):null;
  if(replacementPlanId)deny('G10_EMI_REPLACEMENT_ALREADY_AGREED');
  if(input.originalReschedule&&!originalPlanId)
    deny('G10_EMI_ORIGINAL_PLAN_NOT_ACTIVE');
  if(input.originalReschedule&&original.remainingDueMinor===0)
    deny('G10_EMI_ORIGINAL_ALREADY_SETTLED');
  if(originalPlanId&&original.remainingDueMinor>0&&!input.originalReschedule)
    deny('G10_EMI_ORIGINAL_RESCHEDULE_REQUIRED');
  if(originalPlanId&&replacement.remainingDueMinor>0&&!input.replacementAgreement)
    deny('G10_EMI_REPLACEMENT_AGREEMENT_REQUIRED');
  if(input.replacementAgreement&&replacement.remainingDueMinor===0)
    deny('G10_EMI_REPLACEMENT_ALREADY_SETTLED');
  // No new signed plan without the original INSTALLMENTS capability.
  if(input.replacementAgreement)
    await requireShopCommerceCapability(tx,shop,'INSTALLMENTS');
  const reason='Exchange allocation '+proof.id+'; original invoice '+input.originalInvoiceId;
  let originalAgreementAction:'CANCELLED'|'RESCHEDULED'|'NONE'='NONE';
  const finalOriginalPlanId:string|null=originalPlanId;
  if(originalPlanId){
    // The same invoice row is already locked. Capture the existing signed
    // revision without reinterpreting the now-returned old schedule as a
    // current principal (which may legitimately need owner reconciliation).
    const before=await tx.query<{current_revision:number}>(`
      SELECT current_revision FROM showroom_emi_plans
      WHERE shop_id=$1 AND id=$2 AND invoice_id=$3 AND status='ACTIVE'`,
    [shop,originalPlanId,input.originalInvoiceId]);
    if(before.rowCount!==1||
       !Number.isSafeInteger(Number(before.rows[0].current_revision))||
       Number(before.rows[0].current_revision)<1)
      deny('G10_EMI_ORIGINAL_PLAN_CHANGED');
    const originalRevision=Number(before.rows[0].current_revision);
    if(original.remainingDueMinor===0){
      const cancelled=await cancelEmiPlan(tx,shop,originalPlanId,actor.id,reason);
      if(cancelled.planId!==originalPlanId||
         cancelled.invoiceId!==input.originalInvoiceId||
         cancelled.planStatus!=='CANCELLED'||
         cancelled.revisionNo!==originalRevision||
         cancelled.finances.remainingDueMinor!==0)
        deny('G10_EMI_ORIGINAL_CANCELLATION_RECEIPT_MISMATCH');
      await assertNewEmiEventTx(tx,shop,input.originalInvoiceId,
        originalPlanId,actor.id,'CANCELLED');
      originalAgreementAction='CANCELLED';
    }else{
      const revised=await rescheduleEmiPlan(tx,shop,originalPlanId,
        actor.id,input.originalReschedule!);
      const terms=input.originalReschedule!;
      if(revised.planId!==originalPlanId||
         revised.invoiceId!==input.originalInvoiceId||
         revised.planStatus!=='ACTIVE'||
         revised.revisionNo!==originalRevision+1||
         revised.current.principalMinor!==original.remainingDueMinor||
         revised.current.paidBaselineMinor!==original.netPaidMinor||
         revised.finances.remainingDueMinor!==original.remainingDueMinor||
         revised.current.terms.frequency!==terms.frequency||
         revised.current.terms.firstDueOn!==terms.firstDueOn||
         revised.current.terms.installmentCount!==terms.installmentCount)
        deny('G10_EMI_ORIGINAL_REVISION_RECEIPT_MISMATCH');
      await assertNewEmiEventTx(tx,shop,input.originalInvoiceId,
        originalPlanId,actor.id,'RESCHEDULED');
      originalAgreementAction='RESCHEDULED';
    }
  }
  let newPlanId:string|null=null;
  if(input.replacementAgreement){
    const fresh=await createEmiPlan(tx,shop,input.replacementInvoiceId,
      actor.id,input.replacementAgreement);
    const terms=input.replacementAgreement;
    if(fresh.invoiceId!==input.replacementInvoiceId||
       fresh.planStatus!=='ACTIVE'||fresh.revisionNo!==1||
       fresh.current.principalMinor!==replacement.remainingDueMinor||
       fresh.current.paidBaselineMinor!==replacement.netPaidMinor||
       fresh.finances.remainingDueMinor!==replacement.remainingDueMinor||
       fresh.original.invoiceTotalMinor!==replacement.invoiceTotalMinor||
       fresh.original.paidMinor!==replacement.invoicePaidMinor||
       fresh.current.terms.frequency!==terms.frequency||
       fresh.current.terms.firstDueOn!==terms.firstDueOn||
       fresh.current.terms.installmentCount!==terms.installmentCount)
      deny('G10_EMI_REPLACEMENT_AGREEMENT_RECEIPT_MISMATCH');
    await assertNewEmiEventTx(tx,shop,input.replacementInvoiceId,
      fresh.planId,actor.id,'CREATED');
    newPlanId=fresh.planId;
  }
  if(originalPlanId||newPlanId){
    await tx.query(
      "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) "+
      'VALUES($1,$2,$3,$4,$5::jsonb)',
      [shop,actor.id,'EXCHANGE_EMI_RECONCILED',input.originalInvoiceId,JSON.stringify({
        allocationId:proof.id,originalInvoiceId:input.originalInvoiceId,
        replacementInvoiceId:input.replacementInvoiceId,
        originalEmiPlanId:finalOriginalPlanId,originalAgreementAction,
        replacementEmiPlanId:newPlanId,
        originalRemainingDueMinor:String(original.remainingDueMinor),
        replacementRemainingDueMinor:String(replacement.remainingDueMinor),
        internalCreditMinor:applied.toString(),noExternalPaymentTransfer:true
      })]);
  }
  return {allocationId:proof.id,originalInvoiceId:input.originalInvoiceId,
    replacementInvoiceId:input.replacementInvoiceId,
    originalEmiPlanId:finalOriginalPlanId,originalAgreementAction,
    replacementEmiPlanId:newPlanId,
    originalRemainingDueMinor:String(original.remainingDueMinor),
    replacementRemainingDueMinor:String(replacement.remainingDueMinor),
    internalCreditMinor:applied.toString(),externalPaymentTransferExecuted:false as const};
}
