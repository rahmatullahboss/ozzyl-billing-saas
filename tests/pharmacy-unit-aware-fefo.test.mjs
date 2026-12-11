import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planPharmacyUnitCheckout,planPharmacyUnitReturn} from '../src/pharmacy/unit-aware-fefo.ts';

const today='2026-12-11';
const policy={
 globalPharmacyApproved:true,shopPharmacyEnabled:true,
 linkedToShopCatalog:true,dgdaRegistryEvidenceVerified:true,
 legalClass:'OTC',legalClassEvidenceVerified:true,
 operatorAuthorized:true,prescriptionWorkflowApproved:false,
 prescriptionVerifiedForSale:false,restrictedRuleApproved:false
};
const batch=(productId,batchId,expiresOn,saleablePieces,overrides={})=>({
 productId,batchId,expiresOn,saleablePieces,quarantined:false,recalled:false,...overrides
});
const product=(id,batches,onHandPieces,reservedPieces=0)=>({
 productId:id,active:true,trackStock:true,unitCode:'PCS',onHandPieces,reservedPieces,batches
});
const unit=(productId,unitId,unitCode,baseUnitsPerUnit,active=true)=>({
 productId,unitId,unitCode,baseUnitsPerUnit:String(baseUnitsPerUnit),active
});
const policies=(...ids)=>new Map(ids.map(id=>[id,policy]));
const expectCode=(fn,code)=>assert.throws(fn,e=>e?.code===code);

test('checkout converts tablet/strip/box lines to base pieces and splits FEFO back per original line',()=>{
 const p1=product('p1',[
  batch('p1','b-old','2026-12-20',10),
  batch('p1','b-new','2027-01-10',30)
 ],40);
 const units=[
  unit('p1','u-tab','TAB',1),
  unit('p1','u-strip','STRIP',10),
  unit('p1','u-box','BOX',20)
 ];
 const plan=planPharmacyUnitCheckout({
  lines:[
   {productId:'p1',sellingUnitId:'u-box',quantity:'1'},      // 20 pcs
   {productId:'p1',sellingUnitId:'u-strip',quantity:'1.5'},   // 15 pcs
   {productId:'p1',sellingUnitId:'u-tab',quantity:'3'}        // 3 pcs
  ],
  lockedUnits:units,
  lockedProducts:[p1],
  trustedPolicyByProduct:policies('p1'),
  today
 });
 assert.equal(plan.length,3);
 // total 38 pieces from one product: FEFO uses b-old (10) then b-new (28)
 assert.deepEqual(plan[0],{productId:'p1',sellingUnitId:'u-box',sellingUnitCode:'BOX',quantity:'1',originalFactor:'20',pieces:20,
  allocations:[{batchId:'b-old',expiresOn:'2026-12-20',pieces:10},{batchId:'b-new',expiresOn:'2027-01-10',pieces:10}]});
 assert.deepEqual(plan[1],{productId:'p1',sellingUnitId:'u-strip',sellingUnitCode:'STRIP',quantity:'1.5',originalFactor:'10',pieces:15,
  allocations:[{batchId:'b-new',expiresOn:'2027-01-10',pieces:15}]});
 assert.deepEqual(plan[2],{productId:'p1',sellingUnitId:'u-tab',sellingUnitCode:'TAB',quantity:'3',originalFactor:'1',pieces:3,
  allocations:[{batchId:'b-new',expiresOn:'2027-01-10',pieces:3}]});
 // Original line order preserved (not merged/reordered).
 assert.deepEqual(plan.map(l=>l.sellingUnitId),['u-box','u-strip','u-tab']);
});

test('checkout plans different products independently without blending batches',()=>{
 const pA=product('pa',[batch('pa','a1','2027-01-01',5)],5);
 const pB=product('pb',[batch('pb','b1','2027-02-01',12)],12);
 const plan=planPharmacyUnitCheckout({
  lines:[
   {productId:'pb',sellingUnitId:'pb-strip',quantity:'1'},
   {productId:'pa',sellingUnitId:'pa-tab',quantity:'2'}
  ],
  lockedUnits:[unit('pa','pa-tab','TAB',1),unit('pb','pb-strip','STRIP',10)],
  lockedProducts:[pA,pB],
  trustedPolicyByProduct:policies('pa','pb'),
  today
 });
 assert.deepEqual(plan.map(l=>({p:l.productId,pieces:l.pieces,b:l.allocations[0].batchId})),[
  {p:'pb',pieces:10,b:'b1'},
  {p:'pa',pieces:2,b:'a1'}
 ]);
});

test('checkout fails closed when policy evidence is missing or dispensing is not approved',()=>{
 const p=product('p1',[batch('p1','b1','2027-01-01',10)],10);
 const units=[unit('p1','u1','TAB',1)];
 const line={productId:'p1',sellingUnitId:'u1',quantity:'1'};
 expectCode(()=>planPharmacyUnitCheckout({lines:[line],lockedUnits:units,lockedProducts:[p],trustedPolicyByProduct:new Map(),today}),
  'PHARMACY_POLICY_EVIDENCE_MISSING');
 expectCode(()=>planPharmacyUnitCheckout({lines:[line],lockedUnits:units,lockedProducts:[p],
  trustedPolicyByProduct:new Map([['p1',{...policy,globalPharmacyApproved:false}]]),today}),
  'PHARMACY_NOT_APPROVED');
});

test('checkout rejects unknown, inactive, or cross-product selling unit',()=>{
 const p=product('p1',[batch('p1','b1','2027-01-01',10)],10);
 const base={lockedProducts:[p],trustedPolicyByProduct:policies('p1'),today};
 expectCode(()=>planPharmacyUnitCheckout({...base,lines:[{productId:'p1',sellingUnitId:'missing',quantity:'1'}],lockedUnits:[unit('p1','u1','TAB',1)]}),
  'PHARMACY_UNIT_NOT_AUTHORIZED');
 expectCode(()=>planPharmacyUnitCheckout({...base,lines:[{productId:'p1',sellingUnitId:'u1',quantity:'1'}],lockedUnits:[unit('p1','u1','TAB',1,false)]}),
  'PHARMACY_UNIT_NOT_AUTHORIZED');
 expectCode(()=>planPharmacyUnitCheckout({...base,lines:[{productId:'p1',sellingUnitId:'u-other',quantity:'1'}],lockedUnits:[unit('p2','u-other','TAB',1)]}),
  'PHARMACY_UNIT_NOT_AUTHORIZED');
});

test('checkout rejects fractional tablet, invalid quantity, and overflow',()=>{
 const p=product('p1',[batch('p1','b1','2027-01-01',100)],100);
 const units=[unit('p1','u-strip','STRIP',10),unit('p1','u-tab','TAB',1)];
 const base={lockedUnits:units,lockedProducts:[p],trustedPolicyByProduct:policies('p1'),today};
 // 0.1 strip = 1 tablet is ok; 0.01 strip = 0.1 tablet is not.
 expectCode(()=>planPharmacyUnitCheckout({...base,lines:[{productId:'p1',sellingUnitId:'u-strip',quantity:'0.01'}]}),
  'PHARMACY_FRACTIONAL_TABLET');
 expectCode(()=>planPharmacyUnitCheckout({...base,lines:[{productId:'p1',sellingUnitId:'u-tab',quantity:'0'}]}),
  'PHARMACY_UNIT_QUANTITY_INVALID');
 expectCode(()=>planPharmacyUnitCheckout({...base,lines:[{productId:'p1',sellingUnitId:'u-tab',quantity:'-1'}]}),
  'PHARMACY_UNIT_QUANTITY_INVALID');
 expectCode(()=>planPharmacyUnitCheckout({...base,lines:[{productId:'p1',sellingUnitId:'u-tab',quantity:'1.0001'}]}),
  'PHARMACY_UNIT_QUANTITY_INVALID');
 expectCode(()=>planPharmacyUnitCheckout({...base,lines:[]}),
  'PHARMACY_UNIT_LINES_INVALID');
});

test('checkout rejects invalid/overflowing unit factors and piece overflow',()=>{
 const p=product('p1',[batch('p1','b1','2027-01-01',10)],10);
 const base={lockedProducts:[p],trustedPolicyByProduct:policies('p1'),today,lines:[{productId:'p1',sellingUnitId:'u1',quantity:'1'}]};
 expectCode(()=>planPharmacyUnitCheckout({...base,lockedUnits:[unit('p1','u1','BOX',0)]}),'PHARMACY_UNIT_FACTOR_INVALID');
 expectCode(()=>planPharmacyUnitCheckout({...base,lockedUnits:[unit('p1','u1','BOX','1000000001')]}),'PHARMACY_UNIT_FACTOR_OVERFLOW');
 expectCode(()=>planPharmacyUnitCheckout({
  ...base,lockedUnits:[unit('p1','u1','BOX',1000000000)],
  lines:[{productId:'p1',sellingUnitId:'u1',quantity:'2'}]
 }),'PHARMACY_UNIT_PIECES_OVERFLOW');
});

test('return uses original sale factor and preserves original batch identity',()=>{
 const original={
  productId:'p1',sellingUnitId:'u-strip',sellingUnitCode:'STRIP',sellingFactorAtSale:'10',
  originalBatchSales:[
   {saleMovementId:'m1',batchId:'b-old',soldPieces:10,expiresOn:'2026-12-20',quarantined:false,recalled:false},
   {saleMovementId:'m2',batchId:'b-new',soldPieces:10,expiresOn:'2027-01-10',quarantined:false,recalled:false}
  ]
 };
 const inspections=new Map([
  ['m1',{received:true,inspected:true,restockApproved:true,damaged:false}],
  ['m2',{received:true,inspected:true,restockApproved:true,damaged:false}]
 ]);
 const result=planPharmacyUnitReturn({
  original,quantity:'1.5',priorReturns:[],inspections,today
 });
 assert.deepEqual(result,{returnedPieces:15,originalFactor:'10',allocations:[
  {saleMovementId:'m1',batchId:'b-old',pieces:10,disposition:'SALEABLE'},
  {saleMovementId:'m2',batchId:'b-new',pieces:5,disposition:'SALEABLE'}
 ]});
});

test('return is fail-closed when original batch flags are missing or inspection is not approved',()=>{
 const original={productId:'p1',sellingUnitId:'u-tab',sellingUnitCode:'TAB',sellingFactorAtSale:'1',
  originalBatchSales:[{saleMovementId:'m1',batchId:'b1',soldPieces:2,expiresOn:'2027-01-01'}]}; // flags omitted
 const approved=new Map([['m1',{received:true,inspected:true,restockApproved:true,damaged:false}]]);
 const result=planPharmacyUnitReturn({original,quantity:'1',priorReturns:[],inspections:approved,today});
 assert.equal(result.allocations[0].disposition,'QUARANTINE');
 const notApproved=new Map([['m1',{received:true,inspected:true,restockApproved:false,damaged:false}]]);
 const q=planPharmacyUnitReturn({original:{...original,originalBatchSales:[{...original.originalBatchSales[0],quarantined:false,recalled:false}]},quantity:'1',priorReturns:[],inspections:notApproved,today});
 assert.equal(q.allocations[0].disposition,'QUARANTINE');
});

test('return rejects fractional tablet and missing original sale context',()=>{
 const original={productId:'p1',sellingUnitId:'u-strip',sellingUnitCode:'STRIP',sellingFactorAtSale:'10',
  originalBatchSales:[{saleMovementId:'m1',batchId:'b1',soldPieces:10,expiresOn:'2027-01-01'}]};
 const inspections=new Map([['m1',{received:true,inspected:true,restockApproved:true,damaged:false}]]);
 expectCode(()=>planPharmacyUnitReturn({original,quantity:'0.01',priorReturns:[],inspections,today}),
  'PHARMACY_FRACTIONAL_TABLET');
 expectCode(()=>planPharmacyUnitReturn({original:{...original,productId:''},quantity:'1',priorReturns:[],inspections,today}),
  'PHARMACY_ORIGINAL_SALE_REQUIRED');
});
