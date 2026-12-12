/** Informational checks ONLY. Never use this helper as a pharmacy authorization gate. */
export type PharmacyReadinessFacts={
 deploymentFlag:boolean;globalApproved:boolean;g16Active:boolean;
 referenceRows:number;reviewedOtcProducts:number;independentlyApprovedOperators:number;
 provenancedSellableLots:number;
};
export type PharmacyCheckId=
 'DEPLOYMENT_FLAG'|'GLOBAL_APPROVAL'|'APPROVED_HMS_SOURCE'|'REFERENCE_CATALOG'|
 'VERIFIED_OTC_PRODUCTS'|'INDEPENDENT_OPERATOR'|'LOCATION_STOCK'|'G16_AUTHORITY';
export type PharmacyReadinessCheck={
 id:PharmacyCheckId;state:'PASS'|'BLOCKED'|'EXTERNAL_REVIEW_REQUIRED';
};
function safeCount(v:number):boolean{return Number.isSafeInteger(v)&&v>=0&&v<=100000000;}
export function pharmacyReadiness(f:PharmacyReadinessFacts){
 if(![f.referenceRows,f.reviewedOtcProducts,f.independentlyApprovedOperators,f.provenancedSellableLots].every(safeCount))
  throw Error('PHARMACY_READINESS_INVALID_EVIDENCE');
 const checks:PharmacyReadinessCheck[]=[
  {id:'DEPLOYMENT_FLAG',state:f.deploymentFlag?'PASS':'BLOCKED'},
  {id:'GLOBAL_APPROVAL',state:f.globalApproved?'PASS':'BLOCKED'},
  {id:'APPROVED_HMS_SOURCE',state:'EXTERNAL_REVIEW_REQUIRED'},
  {id:'REFERENCE_CATALOG',state:f.referenceRows>0?'PASS':'BLOCKED'},
  {id:'VERIFIED_OTC_PRODUCTS',state:f.reviewedOtcProducts>0?'PASS':'BLOCKED'},
  {id:'INDEPENDENT_OPERATOR',state:f.independentlyApprovedOperators>0?'PASS':'BLOCKED'},
  {id:'G16_AUTHORITY',state:f.g16Active?'PASS':'BLOCKED'},
  {id:'LOCATION_STOCK',state:f.provenancedSellableLots>0?'PASS':'BLOCKED'}
 ];
 return {
  mode:'READ_ONLY_ACTIVATION_DIAGNOSTICS' as const,
  activationAuthorized:false as const,
  saleAllowed:false as const,
  noWrites:true as const,
  checks,
  counts:{referenceRows:f.referenceRows,reviewedOtcProducts:f.reviewedOtcProducts,
   independentlyApprovedOperators:f.independentlyApprovedOperators,
   provenancedSellableLots:f.provenancedSellableLots}
 };
}
