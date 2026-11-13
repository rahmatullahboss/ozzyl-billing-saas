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

/** Separate G11 coupon physical and merchant-finance evidence scope.
 * Only completeness is reviewed here: hardware certification and production
 * authorization are ALWAYS false pending independent human assessment.
 */
export declare const G11_COUPON_UAT_IDS:readonly string[];
export type G11CouponMerchantUatResult={
  status:'HOLD_G11_PHYSICAL_UAT_EVIDENCE_INVALID'|
    'G11_PHYSICAL_UAT_EVIDENCE_COMPLETE_PENDING_INDEPENDENT_REVIEW';
  failures:string[];
  casesVerified:number;
  physicalDeviceTypesGated?:number;
  androidPhysicalGateRequired?:boolean;
  evidenceCompletenessOnly?:true;
  certifiedPhysicalHardware:false;
  humanAuthenticityReviewed?:false;
  couponPostingAuthorized?:false;
  productionGo:false;
};
export declare function inspectG11CouponMerchantUat(
  data:unknown,
  options?:{now?:number;expectedSourceSha?:string;requireAndroid?:boolean}
):G11CouponMerchantUatResult;
