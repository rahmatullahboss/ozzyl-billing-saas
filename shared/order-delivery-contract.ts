/**
 * Ozzyl Billing — due collection and delayed delivery shared contract.
 * Phase-0 planning contract, 2026-11-06. Agent 00 owns this file.
 * No runtime API is changed simply by importing these interfaces.
 *
 * Existing POST /bills stays fully paid + immediately fulfilled unless
 * an explicitly versioned tracked order route is used.
 */
export const ORDER_PAYMENT_METHODS=['CASH','MANUAL_MOBILE','MANUAL_BANK'] as const;
export type OrderPaymentMethod=typeof ORDER_PAYMENT_METHODS[number];
export type OrderPaymentStatus='UNPAID'|'PARTIAL'|'PAID';
export type OrderDeliveryStatus='NOT_REQUIRED'|'NOT_DELIVERED'|'PARTIAL'|'DELIVERED';
export type OrderHandoverMethod='TAKE_NOW'|'PICKUP_LATER'|'SHIP_LATER';
export type OrderFulfillmentStage='PENDING'|'READY'|'PARTIAL'|'FULFILLED'|'CANCELLED';
export type OrderIsoDate=string; // YYYY-MM-DD, Asia/Dhaka, strict calendar validated
export type OrderLineQuantity=string; // up to 3 decimals, as in existing invoice lines

export interface OrderCustomerInput {
  id?:string; // selected customer in this shop
  address?:string|null;
  name:string; // 1-120 chars
  phone:string; // normalized Bangladesh mobile +8801... or business-configured supported number
  note?:string|null;
}
export interface OrderLineInput {
  description:string;
  quantity:OrderLineQuantity;
  unitPriceMinor:number;
  productId?:string;
  sellingUnitId?:string;
  sellingPriceMode?:'RETAIL'|'WHOLESALE';
  bundleRecipeId?:string;
  bundleRecipeVersion?:string;
  bundleQuantity?:string;
  scaleBarcode?:string;
  requiresDelivery:boolean; // false for services / no tangible handover
  serialNumbers?:string[]; // exact physical units; server requires them only when tracking is ON
  physicalPackIds?:string[]; // exact intact Box/Carton IDs, resolved server-side
}
export interface OrderPaymentInput {
  /** Actual financial event branch; required only for G16 ACTIVE shops. */
  branchId?:string;
  /** Required only for an ACTIVE cash collection; the real OPEN drawer. */
  cashShiftId?:string;
  amountMinor:number; // positive integer poisha
  method:OrderPaymentMethod;
  receivedOn:OrderIsoDate;
  reference?:string|null;
}
export interface CreateTrackedOrderInput {
  /** Verified original issuing branch; never derived from a later collection. */
  branchId?:string;
  /** Explicit SALEABLE location for G16 ACTIVE checkout. */
  sourceLocationId?:string;
  /** Explicit original line sources. Cross-branch requires admitted owner-controlled delayed ordinary PCS. 1-based line numbers. */
  lineSources?:{lineNo:number;sourceLocationId:string}[];
  /** Checkout-row split into immutable original invoice sub-lines, not multiple claims on one persisted line. */
  lineAllocations?:{lineNo:number;allocations:{sourceLocationId:string;quantity:string}[]}[];
  customer:OrderCustomerInput;
  lines:OrderLineInput[];
  handoverMethod:OrderHandoverMethod;
  expectedDeliveryOn?:OrderIsoDate|null;
  paymentDueOn?:OrderIsoDate|null; // independent of expectedDeliveryOn
  reservationExpiresOn?:OrderIsoDate; // explicit owner policy, valid through this Dhaka calendar day
  autoReleaseReservation?:true; // explicit opt-in for ordinary unpaid PCS only
  initialPayments:OrderPaymentInput[]; // 0..3; total <= bill amount after discount
  discount?:{mode:'FIXED';amountMinor:number}|{mode:'PERCENT';rateBps:number};
  deliveryNote?:string|null;
  // TAKE_NOW fully delivers all physical lines; later modes reserve
  // tracked stock and start as NOT_DELIVERED.
}
export type SealedPackInvoiceGroup={physicalId:string;kind:'BOX'|'CARTON';factor:number;serialKeys:string[];boxIds:string[]};
export interface TrackedOrderLineDto {
  sealedPackGroups?:SealedPackInvoiceGroup[];
  originalSerials?:import('./serial-invoice-print.js').OriginalInvoiceSerial[];
  originalBatches?:import('./pharmacy-invoice-print.js').OriginalInvoiceBatch[];
  id:string;
  description:string;
  productId:string|null;
  sourceLocationId?:string;
  unitCode?:import('./quantity-units.js').UnitCode;
  sellingUnitId?:string|null;
  sellingUnitCode?:string|null;
  sellingFactor?:string|null;
  sellingUnitVersion?:number|null;
  sellingQuantity?:string|null;
  sellingUnitPriceMinor?:string|null;
  sellingPriceTier?:'RETAIL'|'WHOLESALE'|null;
  baseStockUnits?:string|null;
  quantity:OrderLineQuantity;
  deliveredQuantity:OrderLineQuantity;
  reservedPieces:number;
  requiresDelivery:boolean;
  unitPriceMinor:number;
  lineTotalMinor:number;
}
export interface TrackedOrderDto {
  invoiceId:string;
  invoiceNumber:string;
  shopId:string;
  status:'POSTED'|'VOIDED'|'REFUNDED';
  customerName:string;
  customerPhone:string;
  handoverMethod:OrderHandoverMethod;
  expectedDeliveryOn:OrderIsoDate|null;
  paymentDueOn:OrderIsoDate|null;
  reservationExpiresOn?:OrderIsoDate;
  autoReleaseReservation?:true;
  reservationExpiryDue?:boolean;
  /** Current read-only eligibility; original cancellation revalidates under lock. */
  reservationExpiryEligible?:boolean;
  deliveryStage:OrderFulfillmentStage;
  deliveryStatus:OrderDeliveryStatus;
  paymentStatus:OrderPaymentStatus;
  totalMinor:number;
  discountMinor:number;
  discountMode:'NONE'|'FIXED'|'PERCENT';
  discountRateBps:number;
  receivedMinor:number; // original gross collected amount; historical event is immutable
  dueMinor:number;
  // Additive tracked return accounting; absent on pre-return deployments.
  creditAdjustmentMinor?:number;
  refundedMinor?:number; // manually recorded refund, not provider reversal
  netReceivedMinor?:number;
  adjustedTotalMinor?:number;
  lineItems:TrackedOrderLineDto[];
  deliveryNote:string|null;
  createdAt:string;
  updatedAt:string;
}
export interface TrackedOrderPaymentDto {
  id:string;
  invoiceId:string;
  amountMinor:number;
  method:OrderPaymentMethod;
  receivedOn:OrderIsoDate;
  receivedAt:string;
  reference:string|null;
  receivedByUserId:string;
  recordedAt:string;
}
export interface TrackedOrderHandoverLineInput {
  invoiceLineId:string;
  quantity:OrderLineQuantity;
  serialNumbers?:string[];
  physicalPackIds?:string[];
}
export interface TrackedOrderHandoverInput {
  items:TrackedOrderHandoverLineInput[];
  handedOverOn:OrderIsoDate;
  /** Optional original collection, committed atomically with physical handover. */
  payment?:OrderPaymentInput;
  recipientName?:string|null;
  recipientPhone?:string|null;
  note?:string|null;
}
export interface TrackedOrderHandoverDto {
  id:string;
  invoiceId:string;
  items:TrackedOrderHandoverLineInput[];
  handedOverOn:OrderIsoDate;
  recordedAt:string;
  actorUserId:string;
  recipientName:string|null;
  note:string|null;
}
export type RefundPaymentAllocation={paymentId:string;amountMinor:number};
export type RefundAllocationEvidence={
  available:boolean;historyComplete:boolean;unallocatedRefundMinor:string;
  sources:Array<{paymentId:string;method:string;collectedBranchId:string;receivedAt:string;remainingMinor:string}>;
  history:Array<RefundPaymentAllocation&{refundId:string;actorUserId:string;recordedAt:string}>;
};
export interface TrackedOrderDetailResponse {
  /** Original physical branches per line for an admitted cross-branch order. */
  /** Original checkout-row provenance for split physical sub-lines. */
  g16SourceAllocationGroups?:{inputLineNo:number;productId:string;quantity:string;unitPriceMinor:number;parts:{invoiceLineId:string;sourceLocationId:string;quantity:string}[]}[];
  g16HandoverLineSources?:{invoiceLineId:string;locationId:string;locationName:string;branchId:string;branchName:string}[];
  g16RefundAllocation?:RefundAllocationEvidence;
  /** Read-only original receiving-shelf eligibility. Posting revalidates all evidence. */
  g16PartialReturnEnabled?:boolean;
  g16FullReturnLocation?:{id:string;name:string;branchId:string}|null;
  g16PartialReturnLocation?:{id:string;name:string;branchId:string}|null;
  g16FullReturnLineLocations?:{invoiceLineId:string;id:string;name:string;branchId:string}[];
  order:TrackedOrderDto;
  payments:TrackedOrderPaymentDto[];
  handovers:TrackedOrderHandoverDto[];
  audit:Array<{
    id:string;action:string;actorUserId:string;createdAt:string;reason:string|null;reservationExpired?:boolean;expiresOn?:string
  }>;
}
export interface TrackedOrderListResponse {
  items:TrackedOrderDto[];
  page:number;limit:number;total:number;hasNext:boolean;
}
export interface TrackedOrderFinancialSummary {
  from:OrderIsoDate;to:OrderIsoDate;generatedAt:string;
  invoicedMinor:number; // bills issued in range
  receivedMinor:number; // payment events in range, including later-refunded invoices
  // Historic issue-day gross / return-day separate recorded outflows, additive fields.
  grossIssuedMinor?:number;
  creditAdjustedMinor?:number;
  refundRecordedMinor?:number;
  recordedNetFlowMinor?:number; // signed; negative possible on refund-only days
  recordedOnly?:true; // never means verified external bank/gateway reversal
  outstandingMinor:number; // currently outstanding active bills
  overdueOutstandingMinor:number;
  awaitingDeliveryCount:number;
  overdueDeliveryCount:number;
  partiallyDeliveredCount:number;
  deliveredWithDueCount:number;
}
export interface StockAvailabilityDto {
  productId:string;
  physicalPieces:number; // stock_on_hand
  reservedPieces:number;
  availablePieces:number; // physical - reserved (never negative)
}
/** All mutation routes require idempotency-key of 16..100 allowed chars. */
export const TRACKED_ORDER_ROUTE_SUFFIXES={
  orders:'/orders',
  order:'/orders/:invoiceId',
  collect:'/orders/:invoiceId/payments',
  deliver:'/orders/:invoiceId/handovers',
  ready:'/orders/:invoiceId/ready',
  cancel:'/orders/:invoiceId/cancel',
  returns:'/orders/:invoiceId/returns',
  dashboard:'/order-tracking/summary',
  report:'/order-tracking/report',
  export:'/order-tracking/export.csv'
} as const;
