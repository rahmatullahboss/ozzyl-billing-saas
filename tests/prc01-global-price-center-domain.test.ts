import test from 'node:test';
import assert from 'node:assert/strict';
import {priceChangeInput,previewDigest,orderedRows,moneyRatioCeil,marginSuggestion,evaluateProductPrice}
 from '../src/retail/global-price-center-domain.js';
const A='00000000-0000-4000-8000-000000000101',B='00000000-0000-4000-8000-000000000102';
const item=(productId:string,oldPriceMinor='10000',newPriceMinor='11900')=>({
 productId,oldPriceMinor,expectedCostPriceMinor:'9500',expectedUnitVersion:2,newPriceMinor
});
test('exact price target: 95 BDT cost, 20% gross margin -> 118.75 BDT',()=>{
 assert.deepEqual(marginSuggestion('9500','10000',2000),{
  suggestedPriceMinor:'11875',grossMarginBps:500,belowTarget:true,costUnknown:false
 });
 assert.equal(marginSuggestion('9500','11900',2000).belowTarget,false);
});
test('unknown cost is not zero and never makes an automatic suggested selling price',()=>{
 assert.deepEqual(marginSuggestion(null,'10000',2000),{
  suggestedPriceMinor:null,grossMarginBps:null,belowTarget:false,costUnknown:true
 });
 assert.equal(marginSuggestion('100','0',2000).grossMarginBps,null);
 assert.throws(()=>marginSuggestion('100','200',8001),/INVALID_TARGET_MARGIN/);
});
test('exact GRN receipt money/quantity ceil respects KG and subunit precision',()=>{
 assert.equal(moneyRatioCeil('9500',1000n,'1000'),'9500');
 assert.equal(moneyRatioCeil('1',1000n,'3'),'334');
 assert.equal(moneyRatioCeil('0',1n,'1'),'0');
 assert.equal(moneyRatioCeil('500',1n,'0'),null);
 assert.equal(moneyRatioCeil('500',1n,'1.5'),null);
});
test('purchase direction compares exact cost ratios, not rounded display',()=>{
 const common={productId:A,name:'Oil',sku:'O1',unitCode:'L' as const,currentPriceMinor:'10000',
  catalogCostMinor:'7000',lastReceiptCostMinor:'9500',lastReceiptBaseUnits:'1000',
  previousReceiptCostMinor:'8000',previousReceiptBaseUnits:'1000',marginBps:2000,regulated:false};
 const a=evaluateProductPrice(common);
 assert.equal(a.purchaseTrend,'INCREASE');assert.equal(a.latestGrnUnitCostMinor,'9500');
 assert.equal(a.costBasis,'LATEST_RECEIPT');assert.equal(a.suggestedPriceMinor,'11875');
 assert.equal(evaluateProductPrice({...common,lastReceiptCostMinor:'7500'}).purchaseTrend,'DECREASE');
 assert.equal(evaluateProductPrice({...common,lastReceiptCostMinor:'9000',lastReceiptBaseUnits:'1200',
  previousReceiptCostMinor:'7500',previousReceiptBaseUnits:'1000'}).purchaseTrend,'SAME');
});
test('first receipt and no evidence fallback to optional manually maintained catalog cost',()=>{
 const base={productId:A,name:'Rice',sku:null,unitCode:'KG' as const,currentPriceMinor:'8000',
  catalogCostMinor:null,lastReceiptCostMinor:null,lastReceiptBaseUnits:null,
  previousReceiptCostMinor:null,previousReceiptBaseUnits:null,marginBps:2000,regulated:false};
 const unknown=evaluateProductPrice(base);
 assert.equal(unknown.costBasis,'UNKNOWN');assert.equal(unknown.suggestedPriceMinor,null);
 const first=evaluateProductPrice({...base,lastReceiptCostMinor:'7000',lastReceiptBaseUnits:'1000'});
 assert.equal(first.purchaseTrend,'FIRST_RECEIPT');
 assert.equal(evaluateProductPrice({...base,catalogCostMinor:'6500'}).costBasis,'MANUAL_CATALOG_COST');
});
test('preview digest is order independent and binds tenant, reason, cost and unit version',()=>{
 const x=priceChangeInput.parse({reason:'Approved vendor cost and shelf price',rows:[item(B),item(A)]});
 const same=priceChangeInput.parse({...x,rows:[item(A),item(B)]});
 assert.equal(previewDigest(A,x),previewDigest(A,same));
 assert.notEqual(previewDigest(A,x),previewDigest(B,x));
 assert.notEqual(previewDigest(A,x),previewDigest(A,{...x,reason:'Manual repricing correction'}));
 assert.notEqual(previewDigest(A,x),previewDigest(A,{...x,rows:[item(A),{...item(B),expectedUnitVersion:3}]}));
 assert.deepEqual(orderedRows(x.rows).map(x=>x.productId),[A,B]);
});
test('reject no-op/duplicate, over-limit, invalid money and unknown keys',()=>{
 assert.equal(priceChangeInput.safeParse({reason:'Valid price reason',rows:[item(A),item(A)]}).success,false);
 assert.equal(priceChangeInput.safeParse({reason:'Valid price reason',rows:[item(A,'100','100')]}).success,false);
 assert.equal(priceChangeInput.safeParse({reason:'Valid price reason',rows:[item(A,'100','99999999999')]}).success,false);
 assert.equal(priceChangeInput.safeParse({reason:'Valid price reason',rows:[{...item(A),unsafe:true}]}).success,false);
 assert.equal(priceChangeInput.safeParse({reason:'Valid price reason',rows:[item(A)]}).success,true);
});
