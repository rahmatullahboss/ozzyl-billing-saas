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
