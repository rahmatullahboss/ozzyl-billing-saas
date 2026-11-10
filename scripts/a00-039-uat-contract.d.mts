/** Type declarations for fail-closed physical merchant UAT evidence contracts. */
export declare const PRODUCT_SOURCE_SHA: string;
export declare const UAT_IDS: readonly string[];
export type MerchantUatResult={
  status:'HOLD_MERCHANT_UAT_EVIDENCE_INVALID'|
    'EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW';
  failures:string[];
  count:number;
  certifiedPhysicalHardware?:false;
  productionGo?:false;
};
export declare function inspect039MerchantUat(
  data:unknown,
  options?:{now?:number}
):MerchantUatResult;
