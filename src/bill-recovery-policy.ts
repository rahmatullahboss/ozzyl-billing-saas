/**
 * Checkout recovery reports only durable observed financial evidence.
 * Missing idempotency rows can mean an in-flight/unacknowledged COMMIT:
 * never call that state FAILED or authorize a new request key.
 */
export type BillRecoveryRow = {
  response_json: unknown;
  request_hash: string;
} | null | undefined;
export type PersistedBill = {
  id: string;
  status: string;
} | null | undefined;
export type BillRecoveryResult =
  | {state:'COMMITTED';billId:string;currentBillStatus:string;retryPolicy:'NO_NEW_POST'}
  | {state:'UNRESOLVED';retryPolicy:'ORIGINAL_KEY_AND_IDENTICAL_BODY_ONLY'};
export function resolveBillRecoveryEvidence(
  ledger:BillRecoveryRow,bill:PersistedBill
):BillRecoveryResult {
  if(ledger && /^[a-f0-9]{64}$/.test(ledger.request_hash) &&
     ledger.response_json && typeof ledger.response_json==='object' &&
     !Array.isArray(ledger.response_json) && bill &&
     typeof bill.id==='string' && typeof bill.status==='string') {
    const response=ledger.response_json as Record<string,unknown>;
    if(typeof response.id==='string' && response.id===bill.id &&
       typeof response.status==='string' && response.status==='POSTED')
      return {state:'COMMITTED',billId:bill.id,
        currentBillStatus:bill.status,retryPolicy:'NO_NEW_POST'};
  }
  return {state:'UNRESOLVED',retryPolicy:'ORIGINAL_KEY_AND_IDENTICAL_BODY_ONLY'};
}
