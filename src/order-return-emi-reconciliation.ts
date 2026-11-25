/**
 * Canonical tracked return ↔ already signed showroom EMI reconciliation.
 *
 * This is NOT a second refund, stock or EMI writer. Invoke after the existing
 * return writer, under the exact same invoice-locked shop transaction, before
 * COMMIT. Any mismatch rolls the whole original return back. The dedicated
 * exchange engine also calls these same existing EMI writers, separately.
 */
import type {PoolClient} from 'pg';
import type {z} from 'zod';
import type {originalReturnEmiReconciliation} from './order-delivery-schema.js';
import {orderFail} from './order-delivery-repository.js';
import {invoiceEmiEvidence,rescheduleEmiPlan,cancelEmiPlan,readEmiPlan} from './showroom-emi-repository.js';

export type OriginalReturnEmiIntent=z.infer<typeof originalReturnEmiReconciliation>;

/** Shop-owner read-side context. No return-amount estimation is trusted here. */
export async function readOriginalReturnEmiContextTx(
  tx:PoolClient,shop:string,invoiceId:string
){
  const schema=await tx.query<{ready:boolean}>(
    "SELECT to_regclass('public.showroom_emi_plans') IS NOT NULL AS ready");
  if(schema.rows[0]?.ready!==true)return {schemaReady:false as const,active:false as const};
  const rows=await tx.query<{id:string}>(`SELECT id FROM showroom_emi_plans
    WHERE shop_id=$1 AND invoice_id=$2 AND status='ACTIVE'
    ORDER BY id LIMIT 2`,[shop,invoiceId]);
  if(rows.rows.length>1)orderFail('EMI_RETURN_MULTIPLE_ACTIVE_PLANS',
    'Original invoice has ambiguous active EMI agreements',409);
  if(!rows.rows.length)return {schemaReady:true as const,active:false as const};
  const plan=await readEmiPlan(tx,shop,rows.rows[0].id);
  if(plan.invoiceId!==invoiceId||plan.planStatus!=='ACTIVE')
    orderFail('EMI_RETURN_PLAN_NOT_ACTIVE',
      'Original signed EMI agreement changed',409);
  return {schemaReady:true as const,active:true as const,
    planId:plan.planId,revisionNo:plan.revisionNo,
    remainingDueMinor:plan.finances.remainingDueMinor,
    effectiveStatus:plan.effectiveStatus,
    terms:plan.current.terms};
}

export async function reconcileOriginalReturnEmiInTx(
  tx:PoolClient,shop:string,invoiceId:string,actorId:string,
  intent:OriginalReturnEmiIntent|undefined
){
  // Original Postgres deployments without Showroom EMI must continue to
  // process ordinary returns without changing the return engine.
  const schema=await tx.query<{ready:boolean}>(
    "SELECT to_regclass('public.showroom_emi_plans') IS NOT NULL AS ready");
  if(schema.rows[0]?.ready!==true){
    if(intent)orderFail('EMI_RETURN_SCHEMA_UNAVAILABLE',
      'Signed installment reconciliation schema is not installed',409);
    return null;
  }
  // Return writer already holds invoices(shop,id) FOR UPDATE. The canonical
  // reschedule/cancel methods take that same lock BEFORE the plan lock. Match
  // their serialization order to prevent collection-vs-return races.
  const plans=await tx.query<{id:string;current_revision:number}>(`
    SELECT id,current_revision FROM showroom_emi_plans
    WHERE shop_id=$1 AND invoice_id=$2 AND status='ACTIVE'
    ORDER BY id LIMIT 2 FOR UPDATE`,[shop,invoiceId]);
  if(plans.rows.length>1)
    orderFail('EMI_RETURN_MULTIPLE_ACTIVE_PLANS',
      'Original invoice has ambiguous active EMI agreements',409);
  const active=plans.rows[0];
  if(!active){
    if(intent)orderFail('EMI_RETURN_PLAN_NOT_ACTIVE',
      'No active signed agreement exists on this invoice',409);
    return null;
  }
  if(!intent||intent.ownerConfirmed!==true)
    orderFail('EMI_RETURN_OWNER_RECONCILIATION_REQUIRED',
      'Return requires an owner-signed EMI revision in the same transaction',409);
  if(intent.planId!==active.id||intent.expectedRevision!==Number(active.current_revision))
    orderFail('EMI_RETURN_STALE_AGREEMENT',
      'Original EMI agreement was revised; review latest signed terms',409);
  const before=await invoiceEmiEvidence(tx,shop,invoiceId);
  // The invoice-locked return has already calculated the authoritative due.
  // Never sign a different amount than the owner explicitly confirmed.
  if(before.remainingDueMinor!==intent.expectedRemainingDueMinor)
    orderFail('EMI_RETURN_STALE_APPROVED_DUE',
      'Remaining due changed; refresh the return quote and approve the exact amount again',409);
  if(before.remainingDueMinor>0){
    if(intent.action!=='RESCHEDULE'||before.invoiceStatus!=='POSTED')
      orderFail('EMI_RETURN_SIGNED_RESCHEDULE_REQUIRED',
        'Owner must sign the remaining original receivable before returning',409);
    const plan=await rescheduleEmiPlan(tx,shop,active.id,actorId,intent.terms);
    if(plan.planId!==active.id||plan.planStatus!=='ACTIVE'||
      plan.revisionNo!==intent.expectedRevision+1||
      plan.current.principalMinor!==before.remainingDueMinor||
      plan.finances.remainingDueMinor!==before.remainingDueMinor)
      orderFail('EMI_RETURN_REVISION_RECEIPT_MISMATCH',
        'Original signed EMI principal does not match returned invoice',409);
    return {planId:active.id,action:'RESCHEDULED' as const,
      revisionNo:plan.revisionNo,remainingDueMinor:before.remainingDueMinor,
      eventCount:1,ownerApproved:true as const};
  }
  if(intent.action!=='CANCEL')
    orderFail('EMI_RETURN_SIGNED_CANCELLATION_REQUIRED',
      'Owner must confirm cancellation of the fully settled original EMI',409);
  const plan=await cancelEmiPlan(tx,shop,active.id,actorId,intent.reason);
  if(plan.planId!==active.id||plan.planStatus!=='CANCELLED'||
    plan.finances.remainingDueMinor!==0)
    orderFail('EMI_RETURN_CANCELLATION_RECEIPT_MISMATCH',
      'The original signed EMI cancellation did not reconcile',409);
  return {planId:active.id,action:'CANCELLED' as const,
    revisionNo:plan.revisionNo,remainingDueMinor:0,eventCount:1,
    ownerApproved:true as const};
}
