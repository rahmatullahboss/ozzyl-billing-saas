import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 assertG16WarrantyFinancialWitness,g16WarrantyScenario,G16WarrantyQuoteChanged,
 warrantyWitnessKeys,type G16WarrantyFinancialWitness
} from '../src/commerce/exchange-g16-warranty-financial-witness.js';

const base={
 returnedCreditMinor:'5000',
 originalPriorRemainingDueMinor:'5000',
 originalDueReleasedMinor:'5000',
 originalRemainingDueAfterMinor:'0',
 refundablePaidBackingMinor:'0',
 internalCreditPossibleMinor:'0',
 physicalRefundPossibleMinor:'0',
 replacementTotalMinor:'5000'
} satisfies G16WarrantyFinancialWitness;
function funded(replacementTotalMinor:string,physicalRefundPossibleMinor='0'){
 return {...base,originalPriorRemainingDueMinor:'3000',
 originalDueReleasedMinor:'3000',refundablePaidBackingMinor:'2000',
 internalCreditPossibleMinor:replacementTotalMinor==='1500'?'1500':'2000',
 physicalRefundPossibleMinor,replacementTotalMinor};
}
for(const [label,position,kind] of [
 ['zero-backed equal',base,'EQUAL'],
 ['zero-backed upgrade',{...base,replacementTotalMinor:'6000'},'UPGRADE'],
 ['zero-backed downgrade',{...base,replacementTotalMinor:'1500'},'DOWNGRADE'],
 ['funded equal',funded('5000'),'EQUAL'],
 ['funded upgrade',funded('6000'),'UPGRADE'],
 ['funded downgrade with real 500 cash owed',funded('1500','500'),'DOWNGRADE']
] as const){
 test(label+' scenario and fixed source witness',()=>{
  assert.equal(g16WarrantyScenario(position),kind);
  assert.doesNotThrow(()=>assertG16WarrantyFinancialWitness(position,position));
 });
}
test('stale replacement price is refused before financial writers',()=>{
 const signed={...base,replacementTotalMinor:'5000'};
 const changed={...base,replacementTotalMinor:'6000'};
 assert.throws(()=>assertG16WarrantyFinancialWitness(changed,signed),e=>
  e instanceof G16WarrantyQuoteChanged&&e.code==='G16_WARRANTY_FINANCIAL_PREVIEW_CHANGED'&&e.statusCode===409);
});
test('tampered original paid backing or cash payout is refused',()=>{
 for(const altered of [
  {...base,refundablePaidBackingMinor:'2000'},
  {...base,physicalRefundPossibleMinor:'500'},
  {...base,originalDueReleasedMinor:'3000'},
  {...base,internalCreditPossibleMinor:'500'}
 ]){
  assert.throws(()=>assertG16WarrantyFinancialWitness(base,altered),G16WarrantyQuoteChanged);
 }
});
test('every field requires exact unsigned integer minor unit',()=>{
 for(const key of warrantyWitnessKeys){
  assert.throws(()=>assertG16WarrantyFinancialWitness(
   base,{...base,[key]:'1.5'}),G16WarrantyQuoteChanged);
  assert.throws(()=>assertG16WarrantyFinancialWitness(
   base,{...base,[key]:'-1'}),G16WarrantyQuoteChanged);
 }
});
