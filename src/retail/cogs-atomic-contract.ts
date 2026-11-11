import type {CogsValuation,CogsSource,CogsReplay,CogsCostSnapshot,CogsCompensation} from '../../shared/cogs-contract.js';
import type {CogsVerifiedEvidence} from '../../shared/cogs-wac.js';

/**
 * NOT wired to the application, no SQL and no concrete writes. This is the
 * future A00 integration seam inside the EXISTING checkout/receipt scopedTx.
 * Caller must already hold an authenticated OWNER or legitimate checkout
 * membership and SET LOCAL shop_id with FORCE RLS. Do not instantiate a new pool.
 */
export interface CogsAtomicReceiptReader {
  /** Verify immutable accepted receipt lines via tenant composite keys; reject PO drafts and edited catalog cost. */
  acceptedReceiptLine(shopId:string,receiptLineId:string):Promise<CogsVerifiedEvidence>;
  /** Verify an OWNER-approved opening-stock evidence row, NOT a manual catalog price. */
  approvedOpeningEvidence(shopId:string,approvalId:string):Promise<CogsVerifiedEvidence>;
}
export interface CogsAtomicStockReader extends CogsAtomicReceiptReader {
  /** Product locks must be taken in ascending product ID order, after canonical invoice/PO locks. */
  lockedValuation(shopId:string,productId:string):Promise<CogsValuation|null>;
  /** Unique (shop,event-kind,source-event-id) + hash, locked within same transaction. */
  priorCostEvent(shopId:string,kind:string,sourceEventId:string):Promise<CogsReplay['prior']|undefined>;
  /** Immutable original line exit snapshots; never use editable catalog purchase_price. */
  lineExitSnapshots(shopId:string,invoiceId:string,invoiceLineId:string):Promise<readonly CogsCostSnapshot[]>;
  /** Summed previous compensation quantity/cost under the same lock. */
  priorCompensations(shopId:string,stockExitEventId:string):Promise<readonly CogsCompensation[]>;
}
/**
 * A00 ONLY, after a dedicated reconciled forward SQL migration is applied.
 * These methods are intentionally DECLARATIONS, not implementations/calls.
 * Must persist valuation CAS version, cost snapshots, source provenance,
 * compensating events, idempotency response and audit in the ORIGINAL tx.
 */
export interface CogsFutureAtomicWriter extends CogsAtomicStockReader {
  persistAcceptedCogsPlan(input:{
    shopId:string;sourceEventId:string;eventKind:string;requestHash:string;
    expectedValuationVersions:Readonly<Record<string,string>>;
    resultingValuations:readonly CogsValuation[];
    saleSnapshots?:readonly CogsCostSnapshot[];
    compensations?:readonly CogsCompensation[];
    verifiedSources?:readonly CogsSource[];
    serializedResponse:string;
  }):Promise<{recorded:boolean;replayed:boolean}>;
}
/** Fail closed until A00 proves receipt/opening evidence and builds its schema. */
export function requireCogsVerifiedEvidence(evidence:CogsVerifiedEvidence|undefined):
  asserts evidence is CogsVerifiedEvidence{
  if(!evidence||!evidence.shopId||!evidence.productId||
    !evidence.source?.referenceId||!evidence.source.sourceVersion||
    !['ACCEPTED_GOODS_RECEIPT','OWNER_APPROVED_OPENING'].includes(evidence.verification))
    throw new RangeError('UNVERIFIED_COST_EVIDENCE');
}
