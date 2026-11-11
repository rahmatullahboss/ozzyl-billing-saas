import type {UnitCode} from './quantity-units.js';

export type CogsUnknownReason=
  'LEGACY_NO_IMMUTABLE_SNAPSHOT'|'UNVERIFIED_OPENING'|'MIXED_UNKNOWN_STOCK'|
  'MISSING_RECEIPT_PROVENANCE'|'MISSING_COST_EVIDENCE'|'NONTRACKED_OR_SERVICE'|
  'INCOMPLETE_LINE_COVERAGE'|'STALE_SOURCE_VERSION';
export type CogsSource={kind:'VERIFIED_RECEIPT'|'APPROVED_OPENING';referenceId:string;sourceVersion:string};
export type CogsValuation={
  shopId:string;productId:string;unitCode:UnitCode;
  /** Monotonic version serialized with product stock locks, NOT catalog editable revision. */
  version:string;
  onHandBaseUnits:string;
  knownAssetMinor:string;
  /** Presence of any unknown units prohibits a historical WAC claim. */
  unknownBaseUnits:string;
  verifiedSources:readonly CogsSource[];
};
export type CogsRatio={numeratorMinor:string;denominatorBaseUnits:string}|null;
export type CogsOriginalLine={
  invoiceLineId:string;productId:string;originalQuantity:string;
  originalUnitCode:UnitCode;productUnitCode:UnitCode;
  /** Immutable stock exit quantity, in canonical base units (not the entire reserved quantity). */
  recognizedBaseUnits:string;
};
export type CogsCostSnapshot={
  shopId:string;invoiceId:string;invoiceLineId:string;productId:string;
  recognition:'IMMEDIATE_SALE'|'PHYSICAL_HANDOVER';
  /** Unique stock SALE/handover-line reference, no costs at reservation time. */
  stockExitEventId:string;
  recognizedBaseUnits:string;unitCode:UnitCode;costMethod:'MOVING_WAC_V1';
  costMinor:string|null;unknownCostReason:CogsUnknownReason|null;
  sourceValuationVersion:string;sourceEvidence:readonly CogsSource[];
  wacBefore:CogsRatio;wacAfter:CogsRatio;
  /** Recording immutable cost is A00's future integration only, never a posting here. */
  immutable:true;
};
export type CogsReplay={eventKey:string;canonicalHash:string;
  prior?:{eventKey:string;canonicalHash:string;plan:unknown}};
export type CogsDisposition={releasedReservedBaseUnits:string;physicallyReturnedBaseUnits:string;
  restockedBaseUnits:string;damagedBaseUnits:string};
export type CogsCompensation={
  kind:'VOID'|'CUSTOMER_RETURN';shopId:string;invoiceId:string;invoiceLineId:string;
  compensationEventId:string;originalStockExitEventId:string;
  reversedBaseUnits:string;reversedCostMinor:string|null;
  restockCostMinor:string|null;damageLossMinor:string|null;
  releasedReservedBaseUnits:string;inventoryAssetDeltaMinor:string|null;
  refundMode:'NONE'|'RECORDED_ONLY'|'PAYOUT_CONFIRMED_EXTERNALLY';
  /** Deliberately no payable, expense, bank, cash, GL or refund postings. */
  financialPosting:null;immutable:true;
};
export type CogsSnapshotCoverage='KNOWN'|'UNKNOWN';
