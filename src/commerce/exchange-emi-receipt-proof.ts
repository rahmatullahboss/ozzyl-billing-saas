/**
 * Read-only G10 receipt integrity for the original signed EMI event.
 *
 * The idempotency response is a cache, NOT financial or EMI authority.
 * Verify its fields against the original exchange allocation and transaction-
 * written audit events before telling the owner that an exchange committed.
 */
import type {PoolClient} from 'pg';

export class ExchangeEmiReceiptProofError extends Error{
  readonly statusCode=409;
  readonly code='G10_EMI_RECEIPT_AUDIT_MISMATCH';
  constructor(){super('Original exchange EMI receipt has no matching canonical audit');}
}
type Receipt={
  originalInvoiceId:string;
  originalReturnEventId:string;
  replacementInvoiceId:string;
  internalCreditAppliedMinor:string;
  emi?:unknown;
};
type Allocation={id:string;allocated_minor:string;actor_user_id:string};
const fail=():never=>{throw new ExchangeEmiReceiptProofError();};
const optionalPlan=(x:unknown):x is string|null=>
  x===null||(typeof x==='string'&&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x));
const money=(x:unknown):x is string=>
  typeof x==='string'&&/^(0|[1-9][0-9]*)$/.test(x)&&BigInt(x)<=BigInt(Number.MAX_SAFE_INTEGER);

export async function verifyExchangeEmiReceiptTx(
  tx:Pick<PoolClient,'query'>,
  shopId:string,
  receipt:Receipt,
  allocation:Allocation
):Promise<void>{
  // Do not allow EMI fields to disappear from a cached response if the
  // immutable commit audit still has them. Older receipts have neither.
  const audit=await tx.query<{matches:boolean}>(`
    SELECT detail->'emi'=$6::jsonb AS matches
    FROM audit_events
    WHERE shop_id=$1 AND action='EXCHANGE_ATOMIC_POSTED'
      AND target_id=$2 AND detail->>'returnEventId'=$3
      AND detail->>'replacementInvoiceId'=$4 AND user_id=$5
      AND detail ? 'emi'`,
  [shopId,receipt.originalInvoiceId,receipt.originalReturnEventId,
    receipt.replacementInvoiceId,allocation.actor_user_id,
    JSON.stringify(receipt.emi??null)]);
  if(receipt.emi===undefined){
    if(audit.rowCount)fail();
    return;
  }
  if(audit.rowCount!==1||audit.rows[0]?.matches!==true)fail();
  const value=receipt.emi;
  if(!value||typeof value!=='object'||Array.isArray(value))fail();
  const emi=value as Record<string,unknown>;
  if(emi.allocationId!==allocation.id||
     emi.originalInvoiceId!==receipt.originalInvoiceId||
     emi.replacementInvoiceId!==receipt.replacementInvoiceId||
     !money(emi.internalCreditMinor)||
     emi.internalCreditMinor!==allocation.allocated_minor||
     !money(emi.originalRemainingDueMinor)||
     !money(emi.replacementRemainingDueMinor)||
     emi.externalPaymentTransferExecuted!==false||
     !optionalPlan(emi.originalEmiPlanId)||
     !optionalPlan(emi.replacementEmiPlanId)||
     !['NONE','RESCHEDULED','CANCELLED'].includes(String(emi.originalAgreementAction))||
     (emi.originalEmiPlanId===null&&emi.originalAgreementAction!=='NONE')||
     (emi.originalEmiPlanId!==null&&emi.originalAgreementAction==='NONE'))
    fail();
  if(emi.originalEmiPlanId===null&&emi.replacementEmiPlanId===null)return;

  // The original EMI writer appends exactly one signed reconciliation audit
  // if it cancelled/rescheduled the old plan or created the replacement plan.
  // A cached receipt with a fabricated plan ID must not be considered posted.
  const expected={
    allocationId:allocation.id,originalInvoiceId:receipt.originalInvoiceId,
    replacementInvoiceId:receipt.replacementInvoiceId,
    originalEmiPlanId:emi.originalEmiPlanId,
    originalAgreementAction:emi.originalAgreementAction,
    replacementEmiPlanId:emi.replacementEmiPlanId,
    originalRemainingDueMinor:emi.originalRemainingDueMinor,
    replacementRemainingDueMinor:emi.replacementRemainingDueMinor,
    internalCreditMinor:emi.internalCreditMinor,noExternalPaymentTransfer:true
  };
  const planAudit=await tx.query<{matches:boolean}>(`
    SELECT detail=$5::jsonb AS matches FROM audit_events
    WHERE shop_id=$1 AND user_id=$2
      AND action='EXCHANGE_EMI_RECONCILED' AND target_id=$3
      AND detail->>'allocationId'=$4`,
  [shopId,allocation.actor_user_id,receipt.originalInvoiceId,
    allocation.id,JSON.stringify(expected)]);
  if(planAudit.rowCount!==1||planAudit.rows[0]?.matches!==true)fail();
}
