/** Physical merchant UAT validation contract.
 * Checks document consistency, never certifies that a real device was tested.
 * The physical witness + A00 human review must be done independently.
 */
export const PRODUCT_SOURCE_SHA='793b38b99362e08629e9afe7e7357e5c5c49d308';
export const UAT_IDS=Object.freeze([
 'HW01','HW02','HW03','HW04','HW05','HW06',
 'CASH01','CASH02','CASH03','CASH04','SUP01','SUP02','SUP03','SEC01'
]);
const HEX=/^[0-9a-f]{64}$/;
const MONEY=/^(0|[1-9][0-9]{0,15})$/;
const REFERENCE=/^[A-Za-z0-9][A-Za-z0-9_./-]{5,149}$/;
const DATE=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?\+06:00$/;
function validTime(value,now){
 if(typeof value!=='string'||!DATE.test(value))return false;
 const timestamp=Date.parse(value);
 return Number.isFinite(timestamp)&&timestamp>=Date.parse('2026-11-10T00:00:00+06:00')&&
   timestamp<=now+5*60_000;
}
function ref(e){
 return e&&typeof e==='object'&&!Array.isArray(e)&&
  typeof e.reference==='string'&&REFERENCE.test(e.reference)&&
  !e.reference.split('/').includes('..')&&
  typeof e.sha256==='string'&&HEX.test(e.sha256);
}
function money(value){return typeof value==='string'&&MONEY.test(value);}
const DEVICE_TYPES=['pos58','pos80','label38','scanner'];
export function inspect039MerchantUat(data,{now=Date.now()}={}){
 const failures=[];
 if(!data||typeof data!=='object'||Array.isArray(data))
  return {status:'HOLD_MERCHANT_UAT_EVIDENCE_INVALID',failures:['ROOT_NOT_OBJECT'],count:0};
 if(data.productSha!==PRODUCT_SOURCE_SHA)failures.push('WRONG_FROZEN_PRODUCT_SHA');
 if(!validTime(data.performedAt,now)||!validTime(data.signedAt,now)||
    (validTime(data.performedAt,now)&&validTime(data.signedAt,now)&&
     Date.parse(data.signedAt)<Date.parse(data.performedAt)))
  failures.push('INVALID_BANGLADESH_TEST_OR_SIGN_TIME');
 if(typeof data.siteLabel!=='string'||data.siteLabel.trim().length<4||
    data.siteLabel.length>120)failures.push('MISSING_MERCHANT_SITE_LABEL');
 if(typeof data.ownerWitness!=='string'||data.ownerWitness.trim().length<3||
    data.ownerWitness.length>120)failures.push('MISSING_OWNER_WITNESS');
 if(typeof data.technician!=='string'||data.technician.trim().length<3||
    data.technician.length>120)failures.push('MISSING_OPERATOR');
 if(!ref(data.signedAttestation))failures.push('MISSING_SIGNED_ATTESTATION_REFERENCE');
 if(!Array.isArray(data.devices)||data.devices.length<4)
  failures.push('MISSING_FOUR_PHYSICAL_DEVICE_DESCRIPTIONS');
 else{
  const types=new Set();
  for(const device of data.devices){
   if(!device||!DEVICE_TYPES.includes(device.type)||types.has(device.type)||
     typeof device.model!=='string'||device.model.trim().length<3||
     device.model.length>120||typeof device.connection!=='string'||
     device.connection.trim().length<2||device.connection.length>80)
    failures.push('INVALID_OR_DUPLICATE_DEVICE_DESCRIPTION');
   types.add(device?.type);
  }
  if(DEVICE_TYPES.some(type=>!types.has(type)))failures.push('MISSING_DEVICE_TYPE');
 }
 if(!Array.isArray(data.cases))failures.push('MISSING_CASE_ARRAY');
 else{
  const seen=new Set();
  for(const test of data.cases){
   if(!test||!UAT_IDS.includes(test.id)||seen.has(test.id)){
    failures.push('DUPLICATE_OR_UNKNOWN_CASE');continue;
   }
   seen.add(test.id);
   if(test.status!=='PASS')failures.push('CASE_NOT_PASSED_'+test.id);
   if(!validTime(test.performedAt,now))failures.push('INVALID_CASE_TIME_'+test.id);
   if(!ref(test.evidence))failures.push('MISSING_CASE_EVIDENCE_'+test.id);
   if(typeof test.witnessInitials!=='string'||
      !/^[\p{L} .-]{2,30}$/u.test(test.witnessInitials))
    failures.push('MISSING_CASE_WITNESS_'+test.id);
  }
  for(const id of UAT_IDS)if(!seen.has(id))failures.push('CASE_NOT_RECORDED_'+id);
 }
 const cash=data.cashReconciliation;
 if(!cash||typeof cash!=='object'||Array.isArray(cash)||
    !['opening','sales','collections','topups','paidOut','physicalRefunds','counted']
       .every(key=>money(cash[key]))){
  failures.push('INVALID_EXACT_POISHA_CASH_RECONCILIATION');
 }else{
  const expected=BigInt(cash.opening)+BigInt(cash.sales)+BigInt(cash.collections)+
    BigInt(cash.topups)-BigInt(cash.paidOut)-BigInt(cash.physicalRefunds);
  if(expected<0n||expected!==BigInt(cash.counted))
    failures.push('CASH_DRAWER_COUNTS_DO_NOT_RECONCILE');
  if(BigInt(cash.physicalRefunds)===0n)
    failures.push('NO_PHYSICAL_REFUND_EVIDENCED');
 }
 const unique=[...new Set(failures)];
 return {status:unique.length?'HOLD_MERCHANT_UAT_EVIDENCE_INVALID':'EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW',
   failures:unique,count:Array.isArray(data.cases)?data.cases.length:0,
   certifiedPhysicalHardware:false,productionGo:false};
}


/**
 * G11 Coupon physical merchant UAT is a SEPARATE evidence scope from the
 * historical 039 Cash/Supplier UAT. Reuse its existing timestamp, artifact
 * digest and witness validation; NEVER reinterpret synthetic browser tests as
 * real physical-device acceptance.
 *
 * This function only validates completeness and cross-consistency. It cannot
 * authenticate a witness, prove a photo shows a device, or authorize release.
 */
export const G11_COUPON_UAT_IDS=Object.freeze([
  'G11_HW_HID_ENTER_TAB',
  'G11_HW_POS58_BANGLA',
  'G11_HW_POS80_BANGLA',
  'G11_HW_CUTTER_FEED',
  'G11_OWNER_DRAFT_ACTIVATE_CLOSE',
  'G11_CASHIER_SHOP_SCOPED_QUOTE',
  'G11_ONE_USE_EXACT_MONEY_POST',
  'G11_IMMUTABLE_COUPON_RECEIPT',
  'G11_CONCURRENT_ONE_USE_DENIAL',
  'G11_VOID_REVERSES_COUPON_ONCE',
  'G11_FULL_REFUND_REVERSES_ONCE',
  'G11_TAX_AND_STACKING_DENIED',
  'G11_FOREIGN_SHOP_DENIED',
  'G11_ORDINARY_BILL_REFUND_UNCHANGED',
  'G11_POSTING_OFF_DENIED'
]);
const G11_CANDIDATE_SHA256=
  '6eb09bfc6e04c4f671093dc115ab3ba78341c6f59f471288eb51d6b1a65048e6';
const SHA40=/^[a-f0-9]{40}$/;
const G11_TYPES=['pos58','pos80','scanner','cutter'];
const G11_EXECUTION_ENV=['isolated-merchant-qa','authorized-pilot-shop'];
export function inspectG11CouponMerchantUat(
  data,{now=Date.now(),expectedSourceSha,requireAndroid=false}={}
){
  const failures=[];
  if(!data||typeof data!=='object'||Array.isArray(data))
    return {status:'HOLD_G11_PHYSICAL_UAT_EVIDENCE_INVALID',
      failures:['ROOT_NOT_OBJECT'],casesVerified:0,
      certifiedPhysicalHardware:false,productionGo:false};
  if(typeof expectedSourceSha!=='string'||!SHA40.test(expectedSourceSha)||
     data.sourceSha!==expectedSourceSha)
    failures.push('EXACT_RELEASE_SOURCE_SHA_MISMATCH');
  if(data.candidate065Sha256!==G11_CANDIDATE_SHA256)
    failures.push('CANDIDATE_065_SQL_DIGEST_MISMATCH');
  if(!G11_EXECUTION_ENV.includes(data.environment))
    failures.push('UNSUPPORTED_PHYSICAL_TEST_ENVIRONMENT');
  if(!validTime(data.performedAt,now)||!validTime(data.signedAt,now)||
     validTime(data.performedAt,now)&&validTime(data.signedAt,now)&&
     Date.parse(data.signedAt)<Date.parse(data.performedAt))
    failures.push('MISSING_OR_INVALID_WITNESSED_TEST_TIME');
  if(typeof data.siteLabel!=='string'||data.siteLabel.trim().length<4||
     data.siteLabel.length>120)
    failures.push('INVALID_MERCHANT_SITE_LABEL');
  if(typeof data.ownerWitness!=='string'||data.ownerWitness.trim().length<3||
     data.ownerWitness.length>120)
    failures.push('MISSING_MERCHANT_WITNESS');
  if(typeof data.technician!=='string'||data.technician.trim().length<3||
     data.technician.length>120)
    failures.push('MISSING_PHYSICAL_TEST_OPERATOR');
  if(!ref(data.signedAttestation))
    failures.push('MISSING_SIGNED_HUMAN_ATTESTATION');
  if(!Array.isArray(data.devices)){
    failures.push('MISSING_PHYSICAL_DEVICES');
  }else{
    const types=new Set();
    for(const device of data.devices){
      if(!device||!G11_TYPES.includes(device.type)||types.has(device.type)||
         typeof device.model!=='string'||device.model.trim().length<3||
         device.model.length>120||
         typeof device.connection!=='string'||device.connection.trim().length<2||
         device.connection.length>80||!ref(device.evidence))
        failures.push('INVALID_OR_DUPLICATE_DEVICE_EVIDENCE');
      if(device?.type)types.add(device.type);
    }
    for(const type of G11_TYPES)
      if(!types.has(type))failures.push('MISSING_PHYSICAL_DEVICE_'+type.toUpperCase());
  }
  const required=[...G11_COUPON_UAT_IDS];
  if(requireAndroid)required.push('G11_ANDROID_CAMERA_REAL_DEVICE');
  const recorded=new Map();
  if(!Array.isArray(data.cases)){
    failures.push('MISSING_PHYSICAL_AND_FINANCIAL_CASES');
  }else{
    for(const item of data.cases){
      if(!item||typeof item.id!=='string'||
         !required.includes(item.id)||recorded.has(item.id)){
        failures.push('DUPLICATE_OR_UNEXPECTED_G11_UAT_CASE');continue;
      }
      recorded.set(item.id,item);
      if(item.status!=='PASS')
        failures.push('G11_CASE_NOT_PASSED_'+item.id);
      if(!validTime(item.performedAt,now))
        failures.push('G11_CASE_TIME_INVALID_'+item.id);
      if(!ref(item.evidence))
        failures.push('G11_CASE_EVIDENCE_MISSING_'+item.id);
      if(typeof item.witnessInitials!=='string'||
         !/^[\p{L} .-]{2,30}$/u.test(item.witnessInitials))
        failures.push('G11_CASE_WITNESS_MISSING_'+item.id);
      if(!['physical-device','authenticated-merchant-qa'].includes(item.kind)||
         (item.id.startsWith('G11_HW_')&&item.kind!=='physical-device')||
         (!item.id.startsWith('G11_HW_')&&item.kind!=='authenticated-merchant-qa'&&
          item.id!=='G11_ANDROID_CAMERA_REAL_DEVICE')||
         (item.id==='G11_ANDROID_CAMERA_REAL_DEVICE'&&item.kind!=='physical-device'))
        failures.push('G11_CASE_EVIDENCE_TYPE_MISMATCH_'+item.id);
    }
    for(const id of required)
      if(!recorded.has(id))failures.push('G11_CASE_NOT_RECORDED_'+id);
  }
  const unique=[...new Set(failures)];
  return {
    status:unique.length?'HOLD_G11_PHYSICAL_UAT_EVIDENCE_INVALID':
      'G11_PHYSICAL_UAT_EVIDENCE_COMPLETE_PENDING_INDEPENDENT_REVIEW',
    failures:unique,casesVerified:recorded.size,
    physicalDeviceTypesGated:G11_TYPES.length,
    androidPhysicalGateRequired:requireAndroid,
    evidenceCompletenessOnly:true,
    certifiedPhysicalHardware:false,
    humanAuthenticityReviewed:false,
    couponPostingAuthorized:false,
    productionGo:false
  };
}
