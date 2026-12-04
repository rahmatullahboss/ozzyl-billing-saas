import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyProduct,type RawProductVelocity,REORDER_ASSUMPTIONS}
  from '../shared/product-intelligence-contract.js';
import {planReorderPurchaseHandoff} from '../shared/reorder-purchase-handoff.js';

const shop='10000000-0000-4000-8000-000000000001';
const product='10000000-0000-4000-8000-000000000002';
function row(change:Partial<RawProductVelocity>={}){
  return classifyProduct({
    id:product,name:'Synthetic Inventory',sku:'QA',
    unit_code:'PCS',created_at:'2026-09-01T00:00:00Z',
    age_days:60,on_hand_base:'10',reserved_base:'2',available_base:'8',
    gross_quantity:'20',returned_quantity:'0',unit_mismatch_count:'0',
    ...change
  },30);
}
test('purchase planning only passes exact product and suggested quantity, no supplier or cost',()=>{
  const result=planReorderPurchaseHandoff(shop,row(),REORDER_ASSUMPTIONS);
  assert.deepEqual(result,{
    shopId:shop,productId:product,productName:'Synthetic Inventory',unitCode:'PCS',
    suggestedBaseUnits:'19',suggestedQuantity:'19',source:'REORDER_ADVISORY'
  });
  assert.ok(result);
  assert.equal('supplierId' in result,false);
  assert.equal('unitCostMinor' in result,false);
  assert.equal('packQuantity' in result,false);
  assert.equal('orderId' in result,false);
});
test('purchase planning rejects zero advice, stale/invalid evidence and mismatched tenant identity',()=>{
  const valid=row();
  for(const v of [
    {...valid,availableBase:'500'},
    {...valid,ageDays:10},
    {...valid,dataQuality:'UNIT_OR_RETURN_MISMATCH' as const},
    {...valid,netSoldBase:null},
    {...valid,productId:'not-a-product'},
    {...valid,name:' '.repeat(3)},
    {...valid,name:'N'.repeat(201)}
  ])assert.equal(planReorderPurchaseHandoff(shop,v,REORDER_ASSUMPTIONS),null);
  assert.equal(planReorderPurchaseHandoff('wrong-shop',valid,REORDER_ASSUMPTIONS),null);
  assert.equal(planReorderPurchaseHandoff(shop,valid,{coverageDays:30,leadTimeDays:91,safetyDays:3}),null);
});
test('KG recommendation remains exact base units and still contains no purchasing authority',()=>{
  const item=row({unit_code:'KG',gross_quantity:'0.250',returned_quantity:'0.050',
    on_hand_base:'200',reserved_base:'50',available_base:'150'});
  const plan=planReorderPurchaseHandoff(shop,item,{coverageDays:30,leadTimeDays:14,safetyDays:7});
  assert.equal(plan?.suggestedBaseUnits,'190');
  assert.equal(plan?.suggestedQuantity,'0.19');
  assert.equal(plan?.unitCode,'KG');
});
