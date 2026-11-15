import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 scaleEan13CheckDigit,parseScaleBarcode,assertScaleProductBinding,
 assertEmbeddedPriceMatchesServer
} from '../shared/scale-plu-barcode.js';
import {
 planPharmacyUnitCheckout,planPharmacyUnitReturn
} from '../src/pharmacy/unit-aware-fefo.js';
import {
 snapshotSupplierPackAtPo,planReceiptFromHistoricalSupplierPack
} from '../src/retail/supplier-pack-factors.js';
import {
 evaluateUnitStockThreshold,evaluateProductUnitStockAlerts
} from '../src/retail/unit-stock-alerts.js';

const ean=(body:string)=>body+scaleEan13CheckDigit(body);
const weightFormat={
 prefix:'21',pluDigits:5,valueDigits:5,valueKind:'WEIGHT' as const,
 valueDecimals:3,unitCode:'KG' as const
};
const priceFormat={
 prefix:'22',pluDigits:5,valueDigits:5,valueKind:'PRICE' as const,
 valueDecimals:2
};
const throws=(run:()=>unknown,code:string)=>
 assert.throws(run,(error:unknown)=>(error as {code?:string}).code===code);

test('EAN13 weight 0.250 KG gives exactly 250 integer grams and preserves PLU leading zeroes',()=>{
 const decoded=parseScaleBarcode(ean('210012300250'),[weightFormat]);
 assert.deepEqual(decoded,{
   formatPrefix:'21',plu:'00123',valueKind:'WEIGHT',quantity:'0.25',
   unitCode:'KG',baseUnits:'250',embeddedPriceMinor:null
 });
 assertScaleProductBinding(decoded,'00123','KG');
 throws(()=>assertScaleProductBinding(decoded,'00124','KG'),'SCALE_PRODUCT_MISMATCH');
 throws(()=>assertScaleProductBinding(decoded,'00123','G'),'SCALE_UNIT_MISMATCH');
});

test('measurement uses exact integer base: 1.25 L, 0.75 M, 25 CM',()=>{
 const formats=[
  {...weightFormat,prefix:'23',unitCode:'L' as const,valueDecimals:2},
  {...weightFormat,prefix:'24',unitCode:'M' as const,valueDecimals:2},
  {...weightFormat,prefix:'25',unitCode:'CM' as const,valueDecimals:0}
 ];
 assert.equal(parseScaleBarcode(ean('230012300125'),formats).baseUnits,'1250');
 assert.equal(parseScaleBarcode(ean('240012300075'),formats).baseUnits,'750');
 assert.equal(parseScaleBarcode(ean('250012300025'),formats).baseUnits,'250');
});
test('scale rejects altered checksum, unconfigured prefix, zero and invalid digit count',()=>{
 const valid=ean('210012300250');
 throws(()=>parseScaleBarcode(valid.slice(0,12)+(valid[12]==='0'?'1':'0'),[weightFormat]),'SCALE_CHECKSUM_INVALID');
 throws(()=>parseScaleBarcode(ean('290012300250'),[weightFormat]),'SCALE_PREFIX_NOT_CONFIGURED');
 throws(()=>parseScaleBarcode(ean('210012300000'),[weightFormat]),'SCALE_ZERO_VALUE');
 throws(()=>parseScaleBarcode('123456789', [weightFormat]),'SCALE_CODE_INVALID');
 throws(()=>parseScaleBarcode(valid,[{...weightFormat,pluDigits:6}]),'SCALE_FORMAT_INVALID');
 throws(()=>parseScaleBarcode(valid,[weightFormat,weightFormat]),'SCALE_AMBIGUOUS_PREFIX');
});
test('scale rejects fractional base units, limit overflow and price formatting misuse',()=>{
 throws(()=>parseScaleBarcode(ean('210012300001'),[
  {...weightFormat,unitCode:'G',valueDecimals:3}
 ]),'SCALE_BASE_PRECISION_INVALID');
 throws(()=>parseScaleBarcode(ean('210012300250'),[
  {...weightFormat,maxBaseUnits:'249'}
 ]),'SCALE_BASE_OVERFLOW');
 throws(()=>parseScaleBarcode(ean('210012300250'),[
  {...weightFormat,unitCode:'PCS' as never}
 ]),'SCALE_WEIGHT_UNIT_INVALID');
 throws(()=>parseScaleBarcode(ean('220012300001'),[
  {...priceFormat,valueDecimals:3}
 ]),'SCALE_PRICE_PRECISION_INVALID');
});
test('embedded price is advisory only and cannot replace the authorized checkout price',()=>{
 const decoded=parseScaleBarcode(ean('220012301250'),[priceFormat]);
 assert.equal(decoded.embeddedPriceMinor,'1250');
 assert.equal(decoded.quantity,null);
 assert.equal(decoded.baseUnits,null);
 assertEmbeddedPriceMatchesServer(decoded,'1250');
 throws(()=>assertEmbeddedPriceMatchesServer(decoded,'1200'),'SCALE_PRICE_MISMATCH');
 throws(()=>assertEmbeddedPriceMatchesServer(decoded,'1.5'),'SCALE_AUTHORIZED_PRICE_INVALID');
 throws(()=>assertEmbeddedPriceMatchesServer(parseScaleBarcode(ean('210012300250'),[weightFormat]),'1250'),'SCALE_PRICE_CODE_REQUIRED');
});

const shop='11111111-1111-4111-8111-111111111111';
const supplier='22222222-2222-4222-8222-222222222222';
const product='33333333-3333-4333-8333-333333333333';
const profile='44444444-4444-4444-8444-444444444444';
const pack={
 id:profile,shopId:shop,supplierId:supplier,productId:product,
 version:3,packageLabel:'Supplier 20-pack',purchaseUnitCode:'PACK',
 baseUnitsPerPack:'20',active:true
};
test('supplier-specific PO factor is frozen for partial GRN after current profile changes',()=>{
 const original=snapshotSupplierPackAtPo({
  shopId:shop,supplierId:supplier,productId:product,profile:pack,
  orderedPacks:'10',costPerPackMinor:'1099'
 });
 assert.equal(Object.isFrozen(original),true);
 assert.equal(original.orderedBaseUnits,'200');
 const changedProfile={...pack,version:4,baseUnitsPerPack:'24'};
 assert.equal(changedProfile.baseUnitsPerPack,'24');
 const first=planReceiptFromHistoricalSupplierPack({
  original,shopId:shop,supplierId:supplier,productId:product,
  receivedBeforeBaseUnits:'0',receivePacks:'3'
 });
 const next=planReceiptFromHistoricalSupplierPack({
  original,shopId:shop,supplierId:supplier,productId:product,
  receivedBeforeBaseUnits:first.cumulativeReceivedBaseUnits,receivePacks:'7'
 });
 assert.equal(first.receivedBaseUnits,'60');
 assert.equal(next.receivedBaseUnits,'140');
 assert.equal(next.fullyReceived,true);
 assert.equal(BigInt(first.receiptCostMinor)+BigInt(next.receiptCostMinor),10990n);
});
test('supplier profile blocks wrong tenant/supplier/product and tampered PO evidence',()=>{
 const original=snapshotSupplierPackAtPo({
  shopId:shop,supplierId:supplier,productId:product,profile:pack,
  orderedPacks:'10',costPerPackMinor:'999'
 });
 throws(()=>snapshotSupplierPackAtPo({
  shopId:shop,supplierId:'55555555-5555-4555-8555-555555555555',
  productId:product,profile:pack,orderedPacks:'1',costPerPackMinor:'100'
 }),'SUPPLIER_PACK_SCOPE_MISMATCH');
 throws(()=>planReceiptFromHistoricalSupplierPack({
  original,shopId:shop,supplierId:supplier,
  productId:'66666666-6666-4666-8666-666666666666',
  receivedBeforeBaseUnits:'0',receivePacks:'1'
 }),'SUPPLIER_PACK_SCOPE_MISMATCH');
 throws(()=>planReceiptFromHistoricalSupplierPack({
  original:{...original,baseUnitsPerPack:'24'},shopId:shop,supplierId:supplier,
  productId:product,receivedBeforeBaseUnits:'0',receivePacks:'1'
 }),'SUPPLIER_PACK_SNAPSHOT_TAMPERED');
 throws(()=>planReceiptFromHistoricalSupplierPack({
  original,shopId:shop,supplierId:supplier,productId:product,
  receivedBeforeBaseUnits:'190',receivePacks:'1'
 }),'SUPPLIER_PACK_QUANTITY_INVALID');
});

const policy={
 globalPharmacyApproved:true,shopPharmacyEnabled:true,linkedToShopCatalog:true,
 dgdaRegistryEvidenceVerified:true,legalClass:'OTC' as const,
 legalClassEvidenceVerified:true,operatorAuthorized:true,
 prescriptionWorkflowApproved:false,prescriptionVerifiedForSale:false,
 restrictedRuleApproved:false
};
const pharmacyProduct={
 productId:product,active:true,trackStock:true,unitCode:'PCS',
 onHandPieces:30,reservedPieces:0,batches:[
  {productId:product,batchId:'batch-a',expiresOn:'2027-01-01',
   saleablePieces:20,quarantined:false,recalled:false},
  {productId:product,batchId:'batch-b',expiresOn:'2027-05-01',
   saleablePieces:10,quarantined:false,recalled:false}
 ]
};
const tablet={productId:product,unitId:'tablet',unitCode:'PCS',baseUnitsPerUnit:'1',active:true};
const strip={productId:product,unitId:'strip',unitCode:'STRIP',baseUnitsPerUnit:'12',active:true};
test('pharmacy strip and tablet quantities allocate exact pieces FEFO without blending batches',()=>{
 const output=planPharmacyUnitCheckout({
  lines:[
   {productId:product,sellingUnitId:'strip',quantity:'2'},
   {productId:product,sellingUnitId:'tablet',quantity:'3'}
  ],
  lockedUnits:[tablet,strip],lockedProducts:[pharmacyProduct],
  trustedPolicyByProduct:new Map([[product,policy]]),today:'2026-11-15'
 });
 assert.deepEqual(output.map(x=>x.pieces),[24,3]);
 assert.deepEqual(output[0].allocations.map(x=>[x.batchId,x.pieces]),
  [['batch-a',20],['batch-b',4]]);
 assert.deepEqual(output[1].allocations.map(x=>[x.batchId,x.pieces]),
  [['batch-b',3]]);
 assert.equal(output[0].originalFactor,'12');
});
test('pharmacy fails closed for unknown policy, wrong product, fractional tablet and batch shortfall',()=>{
 const base={
  lockedUnits:[tablet,strip],lockedProducts:[pharmacyProduct],
  trustedPolicyByProduct:new Map([[product,policy]]),today:'2026-11-15'
 };
 throws(()=>planPharmacyUnitCheckout({...base,
  lines:[{productId:product,sellingUnitId:'tablet',quantity:'0.5'}]
 }),'PHARMACY_FRACTIONAL_TABLET');
 throws(()=>planPharmacyUnitCheckout({...base,
  lines:[{productId:product,sellingUnitId:'strip',quantity:'3'}]
 }),'CANONICAL_AVAILABLE_STOCK_SHORTFALL');
 throws(()=>planPharmacyUnitCheckout({...base,
  lines:[{productId:'other',sellingUnitId:'strip',quantity:'1'}]
 }),'PHARMACY_UNIT_NOT_AUTHORIZED');
 throws(()=>planPharmacyUnitCheckout({...base,trustedPolicyByProduct:new Map(),
  lines:[{productId:product,sellingUnitId:'strip',quantity:'1'}]
 }),'PHARMACY_POLICY_EVIDENCE_MISSING');
 throws(()=>planPharmacyUnitCheckout({...base,trustedPolicyByProduct:new Map([[
  product,{...policy,legalClass:'PRESCRIPTION' as const}
 ]]),lines:[{productId:product,sellingUnitId:'strip',quantity:'1'}]
 }),'PRESCRIPTION_VERIFICATION_REQUIRED');
});
test('historical pharmacy return uses original factor and original batch, with uninspected quarantine',()=>{
 const original={
  productId:product,sellingUnitId:'strip',sellingUnitCode:'STRIP',
  sellingFactorAtSale:'12',originalBatchSales:[
   {saleMovementId:'movement01',batchId:'batch-a',soldPieces:12,
    expiresOn:'2027-01-01',recalled:false,quarantined:false}
  ]
 };
 const plan=planPharmacyUnitReturn({
  original,quantity:'0.5',priorReturns:[],today:'2026-11-15',
  inspections:new Map()
 });
 assert.equal(plan.returnedPieces,6);
 assert.equal(plan.originalFactor,'12');
 assert.deepEqual(plan.allocations.map(x=>[x.batchId,x.pieces,x.disposition]),
  [['batch-a',6,'QUARANTINE']]);
 const inspected=planPharmacyUnitReturn({
  original,quantity:'0.5',priorReturns:[],today:'2026-11-15',
  inspections:new Map([['movement01',{
   received:true,inspected:true,restockApproved:true,damaged:false
  }]])
 });
 assert.equal(inspected.allocations[0].disposition,'SALEABLE');
 throws(()=>planPharmacyUnitReturn({
  original,quantity:'0.5',priorReturns:[{saleMovementId:'movement01',returnedPieces:8}],
  today:'2026-11-15',inspections:new Map()
 }),'RETURN_EXCEEDS_ORIGINAL_SALE');
});
test('unit stock alert subtracts reservations and converts box threshold into base stock',()=>{
 const threshold={
  sellingUnitId:'box',baseUnitsPerSellingUnit:'12',minimumSellingQuantity:'1',
  enabled:true
 };
 const result=evaluateUnitStockThreshold({
  threshold,onHandBaseUnits:'20',reservedBaseUnits:'18'
 });
 assert.equal(result.availableBaseUnits,'2');
 assert.equal(result.thresholdBaseUnits,'12');
 assert.equal(result.lowStock,true);
 assert.equal(result.shortageBaseUnits,'10');
 assert.equal(result.minimumReorderSellingUnits,'1');
 assert.equal(evaluateUnitStockThreshold({
  threshold,onHandBaseUnits:'20',reservedBaseUnits:'0'
 }).lowStock,false);
});
test('multiple unit alerts refer to one physical balance; reject invalid reservations and fractional base',()=>{
 const thresholds=[
  {sellingUnitId:'piece',baseUnitsPerSellingUnit:'1',minimumSellingQuantity:'4',enabled:true},
  {sellingUnitId:'box',baseUnitsPerSellingUnit:'12',minimumSellingQuantity:'1',enabled:true}
 ];
 const results=evaluateProductUnitStockAlerts({
  thresholds,onHandBaseUnits:'20',reservedBaseUnits:'18'
 });
 assert.equal(results.length,2);
 assert.deepEqual(results.map(x=>x.availableBaseUnits),['2','2']);
 throws(()=>evaluateUnitStockThreshold({
  threshold:thresholds[0],onHandBaseUnits:'2',reservedBaseUnits:'3'
 }),'UNIT_ALERT_RESERVATIONS_EXCEED_STOCK');
 throws(()=>evaluateUnitStockThreshold({
  threshold:{...thresholds[0],baseUnitsPerSellingUnit:'3',minimumSellingQuantity:'0.5'},
  onHandBaseUnits:'20',reservedBaseUnits:'0'
 }),'UNIT_ALERT_FRACTIONAL_BASE');
 throws(()=>evaluateProductUnitStockAlerts({
  thresholds:[thresholds[0],thresholds[0]],
  onHandBaseUnits:'20',reservedBaseUnits:'0'
 }),'UNIT_ALERT_DUPLICATE_UNIT');
});
