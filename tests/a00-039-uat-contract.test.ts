import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspect039MerchantUat,PRODUCT_SOURCE_SHA,UAT_IDS}
  from '../scripts/a00-039-uat-contract.mjs';

const now=Date.parse('2026-11-10T12:00:00+06:00');
const digest='a'.repeat(64);
const stamp='2026-11-10T10:00:00+06:00';
function valid(){
 return {
  productSha:PRODUCT_SOURCE_SHA,
  performedAt:stamp,signedAt:'2026-11-10T10:30:00+06:00',
  siteLabel:'Witnessed QA Shop - Local Evidence Only',
  ownerWitness:'Test Witness',technician:'Test Operator',
  signedAttestation:{reference:'signed/hardware-uat.pdf',sha256:digest},
  devices:[
   {type:'pos58',model:'Physical 58 Device',connection:'USB'},
   {type:'pos80',model:'Physical 80 Device',connection:'USB'},
   {type:'label38',model:'Physical 38 Device',connection:'USB'},
   {type:'scanner',model:'Physical Barcode Scanner',connection:'HID'}
  ],
  cases:UAT_IDS.map(id=>({id,status:'PASS' as const,performedAt:stamp,
    witnessInitials:'TW',
    evidence:{reference:'evidence/'+id+'.png',sha256:digest}})),
  cashReconciliation:{opening:'10000',sales:'15000',collections:'2000',
    topups:'1000',paidOut:'3000',physicalRefunds:'500',counted:'24500'}
 };
}
const inspect=(d:unknown)=>inspect039MerchantUat(d,{now});
test('UAT contract: documented cases complete, but physical authenticity always requires human review',()=>{
 const r=inspect(valid());
 assert.equal(r.status,'EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW');
 assert.equal(r.productionGo,false);assert.equal(r.certifiedPhysicalHardware,false);
 assert.equal(r.count,14);
});
test('UAT contract: missing or forged source SHA rejected',()=>{
 const d=valid();d.productSha='0'.repeat(40);
 assert.ok(inspect(d).failures.includes('WRONG_FROZEN_PRODUCT_SHA'));
});
test('UAT contract: omitted physical test cannot be called PASS',()=>{
 const d=valid();d.cases=d.cases.filter(x=>x.id!=='HW04');
 assert.ok(inspect(d).failures.includes('CASE_NOT_RECORDED_HW04'));
});
test('UAT contract: duplicate test ID rejected',()=>{
 const d=valid();d.cases.push(d.cases[0]);
 assert.ok(inspect(d).failures.includes('DUPLICATE_OR_UNKNOWN_CASE'));
});
test('UAT contract: hardware SKIP or BLOCKED never treated as PASS',()=>{
 const d=valid();d.cases[2].status='BLOCKED' as 'PASS';
 assert.ok(inspect(d).failures.includes('CASE_NOT_PASSED_HW03'));
});
test('UAT contract: missing physical printer cannot be masked by 14 software cases',()=>{
 const d=valid();d.devices=d.devices.filter(x=>x.type!=='label38');
 const r=inspect(d);
 assert.ok(r.failures.includes('MISSING_FOUR_PHYSICAL_DEVICE_DESCRIPTIONS'));
});
test('UAT contract: invalid/future date and missing witness rejected',()=>{
 const d=valid();d.signedAt='2026-12-01T10:00:00+06:00';d.ownerWitness='';
 const r=inspect(d);
 assert.ok(r.failures.includes('INVALID_BANGLADESH_TEST_OR_SIGN_TIME'));
 assert.ok(r.failures.includes('MISSING_OWNER_WITNESS'));
});
test('UAT contract: wrong counted cash is a hard hold',()=>{
 const d=valid();d.cashReconciliation.counted='24499';
 assert.ok(inspect(d).failures.includes('CASH_DRAWER_COUNTS_DO_NOT_RECONCILE'));
});
test('UAT contract: recorded-only refund is not physical payout evidence',()=>{
 const d=valid();d.cashReconciliation.physicalRefunds='0';
 d.cashReconciliation.counted='25000';
 assert.ok(inspect(d).failures.includes('NO_PHYSICAL_REFUND_EVIDENCED'));
});
test('UAT contract: unsafe/no hash evidence rejected',()=>{
 const d=valid();d.cases[0].evidence={reference:'../unsafe.png',sha256:digest};
 const r=inspect(d);
 assert.ok(r.failures.includes('MISSING_CASE_EVIDENCE_HW01'));
});
test('UAT contract: unknown case rejected and no physical assertion succeeds',()=>{
 const d=valid();d.cases[0].id='FAKE';
 const r=inspect(d);
 assert.ok(r.failures.includes('DUPLICATE_OR_UNKNOWN_CASE'));
 assert.ok(r.failures.includes('CASE_NOT_RECORDED_HW01'));
 assert.equal(r.productionGo,false);
});
test('UAT contract: empty or malformed root cannot trigger certification',()=>{
 assert.equal(inspect(null).status,'HOLD_MERCHANT_UAT_EVIDENCE_INVALID');
 assert.equal(inspect([]).productionGo??false,false);
});
