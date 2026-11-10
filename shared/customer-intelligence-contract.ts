/** RI-03: read-only Owner intelligence; monetary values are decimal poisha strings. */
export type CustomerIntelligenceSegment='top'|'repeat'|'oneTime'|'zeroPurchase';
export type CustomerIntelligenceWindow=30|60|90|null;
export type CustomerIntelligenceQuery={
  segment:CustomerIntelligenceSegment;windowDays:CustomerIntelligenceWindow;page:number;limit:number;
};
export type CustomerIntelligenceRow={
  id:string;name:string;active:boolean;segment:'repeat'|'oneTime'|'zeroPurchase';
  qualifiedInvoiceCount:string;firstPurchaseAt:string|null;lastPurchaseAt:string|null;
  adjustedBilledMinor:string;averageBilledMinor:string;
  windowInvoiceCount:string;windowAdjustedBilledMinor:string;rank:string;
};
export type CustomerIntelligenceResponse={
  segment:CustomerIntelligenceSegment;windowDays:CustomerIntelligenceWindow;
  segmentBasis:'ALL_TIME_POSTED_ONLY';windowBasis:'DHAKA_SALE_DATE_AS_OF_CURRENT_CREDIT';
  page:number;limit:number;total:string;customers:CustomerIntelligenceRow[];
  coverage:{
    unlinkedInvoiceCount:string;unlinkedRefundEventCount:string;
    invalidPostedCreditInvoiceCount:string;complete:boolean;
    note:string|null;
  };
};
