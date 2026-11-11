import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cogsQuantityBase,cogsVerifiedLineBase,cogsDistributeMinor,cogsHalfUp} from '../shared/cogs-exact.js';
import {cogsLegacyUnknownState,planCogsEvidence,planCogsPhysicalSale,
  planCogsDiscountedRevenue,type CogsSalePlanInput} from '../shared/cogs-wac.js';
import {cogsReplayDecision,planCogsCompensation,planCogsSupplierReturn} from '../shared/cogs-compensation.js';
import {buildCogsCostPreview,createCogsPreviewAdapter,type CogsPreviewLineRecord} from '../src/retail/cogs-preview-service.js';
import {requireCogsVerifiedEvidence} from '../src/retail/cogs-atomic-contract.js';
import type {CogsValuation,CogsCostSnapshot} from '../shared/cogs-contract.js';

const shop='shop-a',product='sku-identity-a',invoice='invoice-a';
const evidence=(s=shop,p=product,ref='receipt-1',quantity='10',cost='1000')=>({
  shopId:s,productId:p,unitCode:'PCS' as const,
  source:{kind:'VERIFIED_RECEIPT' as const,referenceId:ref,sourceVersion:'v1'},
  verification:'ACCEPTED_GOODS_RECEIPT' as const,baseUnits:quantity,costMinor:cost
});
function known(q='10',cost='1000',s=shop,p=product):CogsValuation{
  return planCogsEvidence(cogsLegacyUnknownState(s,p,'PCS','0'),'0',
    evidence(s,p,'receipt-1',q,cost)).next;
}
function sale(valuation=known(),lines=[{invoiceLineId:'line-1',productId:product,
  originalQuantity:'10',originalUnitCode:'PCS' as const,productUnitCode:'PCS' as const,
  recognizedBaseUnits:'4',stockExitEventId:'sale-1'}],
  recognition:'IMMEDIATE_SALE'|'PHYSICAL_HANDOVER'='IMMEDIATE_SALE'){
  return planCogsPhysicalSale({shopId:valuation.shopId,invoiceId:invoice,
    expectedVersion:valuation.version,valuation,recognition,lines});
}
const disp=(physical:string,restock:string,damage:string,reserved='0')=>({
  physicallyReturnedBaseUnits:physical,restockedBaseUnits:restock,damagedBaseUnits:damage,
  releasedReservedBaseUnits:reserved
});

test('RI05 PCS/KG/ML/CM conversions preserve exact base units and reject incompatible dimensions',()=>{
  assert.equal(cogsQuantityBase('3','PCS'),3n);
  assert.equal(cogsQuantityBase('0.250','KG'),250n);
  assert.equal(cogsQuantityBase('7','ML'),7n);
  assert.equal(cogsQuantityBase('2','CM'),20n);
});
test('RI05 strictly enforces centimeter/millimeter and fractional-precision exactness',()=>{
  assert.equal(cogsQuantityBase('2.3','CM'),23n);
  assert.equal(cogsVerifiedLineBase('0.250','KG','G','250'),250n);
  assert.throws(()=>cogsQuantityBase('2.35','CM'),/STOCK_BASE_PRECISION/);
  assert.throws(()=>cogsVerifiedLineBase('1','KG','ML','1000'),/unit dimension/);
  assert.throws(()=>cogsQuantityBase('0.5','PCS'));
});

test('RI05 unverified catalog cost is UNKNOWN; opening approval values EXISTING stock once',()=>{
  const old=cogsLegacyUnknownState(shop,product,'PCS','10');
  const unknown=planCogsPhysicalSale({shopId:shop,invoiceId:invoice,
    valuation:old,expectedVersion:'0',recognition:'IMMEDIATE_SALE',
    lines:[{invoiceLineId:'l',productId:product,originalQuantity:'2',
      originalUnitCode:'PCS',productUnitCode:'PCS',recognizedBaseUnits:'2',stockExitEventId:'e'}]});
  assert.equal(unknown.coverage,'UNKNOWN');
  assert.equal(unknown.snapshots[0].costMinor,null);
  assert.equal(unknown.nextValuation,null);
  assert.throws(()=>planCogsEvidence(old,'0',{...evidence(),verification:'OWNER_APPROVED_OPENING'}));
  const approved=planCogsEvidence(old,'0',{shopId:shop,productId:product,unitCode:'PCS',
    source:{kind:'APPROVED_OPENING',referenceId:'opening-approval-1',sourceVersion:'1'},
    verification:'OWNER_APPROVED_OPENING',baseUnits:'10',costMinor:'875'});
  assert.equal(approved.next.onHandBaseUnits,'10');
  assert.equal(approved.next.unknownBaseUnits,'0');
  assert.equal(approved.next.knownAssetMinor,'875');
  assert.equal(approved.physicalStockDeltaBaseUnits,'0');
  assert.throws(()=>planCogsEvidence(approved.next,'1',{...evidence(),source:{
    kind:'APPROVED_OPENING',referenceId:'opening-approval-2',sourceVersion:'2'},verification:'OWNER_APPROVED_OPENING'}));
});
test('RI05 two accepted receipts 10×100 + 10×300 => WAC 200; sale 5 costs 1000',()=>{
  const first=known();
  const second=planCogsEvidence(first,first.version,evidence(shop,product,'receipt-2','10','3000')).next;
  assert.equal(second.onHandBaseUnits,'20');
  assert.equal(second.knownAssetMinor,'4000');
  const p=sale(second,[{invoiceLineId:'l',productId:product,originalQuantity:'5',
    originalUnitCode:'PCS',productUnitCode:'PCS',recognizedBaseUnits:'5',stockExitEventId:'s'}]);
  assert.equal(p.totalCostMinor,'1000');
  assert.deepEqual(p.snapshots[0].wacBefore,{numeratorMinor:'4000',denominatorBaseUnits:'20'});
  assert.equal(p.nextValuation?.knownAssetMinor,'3000');
  assert.equal(p.nextValuation?.onHandBaseUnits,'15');
  assert.equal(p.snapshots[0].sourceEvidence.length,2);
});
test('RI05 two shops sharing same SKU string cannot share valuation/provenance',()=>{
  const a=known('10','1000',shop,'same-sku');
  const b=known('10','5000','shop-b','same-sku');
  const pa=planCogsPhysicalSale({shopId:shop,invoiceId:invoice,valuation:a,expectedVersion:'1',
    recognition:'IMMEDIATE_SALE',lines:[{invoiceLineId:'a',productId:'same-sku',
      originalQuantity:'1',originalUnitCode:'PCS',productUnitCode:'PCS',recognizedBaseUnits:'1',stockExitEventId:'e-a'}]});
  const pb=planCogsPhysicalSale({shopId:'shop-b',invoiceId:'invoice-b',valuation:b,expectedVersion:'1',
    recognition:'IMMEDIATE_SALE',lines:[{invoiceLineId:'b',productId:'same-sku',
      originalQuantity:'1',originalUnitCode:'PCS',productUnitCode:'PCS',recognizedBaseUnits:'1',stockExitEventId:'e-b'}]});
  assert.equal(pa.totalCostMinor,'100');
  assert.equal(pb.totalCostMinor,'500');
  assert.throws(()=>planCogsPhysicalSale({shopId:shop,invoiceId:invoice,valuation:b,
    expectedVersion:'1',recognition:'IMMEDIATE_SALE',lines:[]}),/TENANT_MISMATCH/);
});
test('RI05 1 poisha split across 2 original lines has exact deterministic half-up distribution',()=>{
  const v=known('2','1');
  const p=sale(v,[
    {invoiceLineId:'b',productId:product,originalQuantity:'1',originalUnitCode:'PCS',
      productUnitCode:'PCS',recognizedBaseUnits:'1',stockExitEventId:'event-b'},
    {invoiceLineId:'a',productId:product,originalQuantity:'1',originalUnitCode:'PCS',
      productUnitCode:'PCS',recognizedBaseUnits:'1',stockExitEventId:'event-a'}
  ]);
  assert.deepEqual(p.snapshots.map(s=>s.invoiceLineId),['a','b']);
  assert.deepEqual(p.snapshots.map(s=>s.costMinor),['1','0']);
  assert.equal(p.snapshots.reduce((x,s)=>x+BigInt(s.costMinor!),0n),1n);
  assert.deepEqual(cogsDistributeMinor('1',['1','1']),['1','0']);
  assert.equal(cogsHalfUp(1n,2n),1n);
});
test('RI05 cumulative WAC rounding drains 1 poisha exactly over 3 sales',()=>{
  let v=known('3','1'),total=0n;
  for(let i=0;i<3;i++){
    const p=sale(v,[{invoiceLineId:'l'+i,productId:product,originalQuantity:'1',
      originalUnitCode:'PCS',productUnitCode:'PCS',recognizedBaseUnits:'1',stockExitEventId:'s'+i}]);
    total+=BigInt(p.totalCostMinor!);v=p.nextValuation!;
  }
  assert.equal(total,1n);
  assert.equal(v.onHandBaseUnits,'0');
  assert.equal(v.knownAssetMinor,'0');
});
test('RI05 original WAC unchanged by discount, negative contribution is allowed and tax excluded',()=>{
  const v=known('1','500');
  const p=sale(v,[{invoiceLineId:'x',productId:product,originalQuantity:'1',
    originalUnitCode:'PCS',productUnitCode:'PCS',recognizedBaseUnits:'1',stockExitEventId:'xx'}]);
  const revenue=planCogsDiscountedRevenue([{invoiceLineId:'x',grossMinor:'200'}],'50')[0];
  assert.equal(p.snapshots[0].costMinor,'500');
  assert.equal(revenue.netRevenueExcludingTaxMinor,'150');
  assert.equal(BigInt(revenue.netRevenueExcludingTaxMinor)-BigInt(p.snapshots[0].costMinor!),-350n);
  assert.deepEqual(planCogsDiscountedRevenue([{invoiceLineId:'b',grossMinor:'1'},
    {invoiceLineId:'a',grossMinor:'1'}],'1').map(r=>r.discountMinor),['1','0']);
});
test('RI05 4 delivered out of 10, return 2: one restock and one damaged; unhanded release costs zero',()=>{
  const initial=known();
  const s=sale(initial,[{invoiceLineId:'line-1',productId:product,originalQuantity:'10',
    originalUnitCode:'PCS',productUnitCode:'PCS',recognizedBaseUnits:'4',stockExitEventId:'handover-line-1'}],
    'PHYSICAL_HANDOVER');
  assert.equal(s.totalCostMinor,'400');
  const c=planCogsCompensation({kind:'CUSTOMER_RETURN',shopId:shop,invoiceId:invoice,
    invoiceLineId:'line-1',compensationEventId:'return-1',original:s.snapshots[0],
    reversedBeforeBaseUnits:'0',reversedBeforeCostMinor:'0',
    disposition:disp('2','1','1','2'),physicallyReceivedAndInspected:true,
    valuation:s.nextValuation!,expectedVersion:s.nextValuation!.version,
    refundMode:'RECORDED_ONLY',refundEvidenceId:'manual-refund-1'});
  assert.equal(c.plan.reversedCostMinor,'200');
  assert.equal(c.plan.restockCostMinor,'100');
  assert.equal(c.plan.damageLossMinor,'100');
  assert.equal(c.plan.releasedReservedBaseUnits,'2');
  assert.equal(c.nextValuation?.onHandBaseUnits,'7');
  assert.equal(c.nextValuation?.knownAssetMinor,'700');
  assert.equal(c.plan.financialPosting,null);
  const release=planCogsCompensation({kind:'CUSTOMER_RETURN',shopId:shop,invoiceId:invoice,
    invoiceLineId:'line-2',compensationEventId:'reserved-only',original:null,
    reversedBeforeBaseUnits:'0',reversedBeforeCostMinor:'0',
    disposition:disp('0','0','0','3'),physicallyReceivedAndInspected:false,refundMode:'NONE'});
  assert.equal(release.plan.reversedCostMinor,'0');
});
test('RI05 repeated return same cumulative quantity or same event refuses double reversal',()=>{
  const s=sale();
  assert.throws(()=>planCogsCompensation({kind:'CUSTOMER_RETURN',shopId:shop,invoiceId:invoice,
    invoiceLineId:'line-1',compensationEventId:'return-second',original:s.snapshots[0],
    reversedBeforeBaseUnits:'4',reversedBeforeCostMinor:'400',disposition:disp('1','1','0'),
    physicallyReceivedAndInspected:true,valuation:s.nextValuation!,expectedVersion:'2',
    refundMode:'NONE'}),/DOUBLE_REVERSAL/);
  const saved={eventId:'e'};
  assert.deepEqual(cogsReplayDecision({eventKey:'return-1',canonicalHash:'hash',
    prior:{eventKey:'return-1',canonicalHash:'hash',plan:saved}}),{status:'REPLAY',savedPlan:saved});
  assert.throws(()=>cogsReplayDecision({eventKey:'return-1',canonicalHash:'new',
    prior:{eventKey:'return-1',canonicalHash:'old',plan:saved}}),/IDEMPOTENCY_CONFLICT/);
});
test('RI05 full VOID physically inspected returns all remaining cost once, no direct cash effect',()=>{
  const s=sale();
  const c=planCogsCompensation({kind:'VOID',shopId:shop,invoiceId:invoice,invoiceLineId:'line-1',
    compensationEventId:'void-e',original:s.snapshots[0],reversedBeforeBaseUnits:'0',
    reversedBeforeCostMinor:'0',disposition:disp('4','4','0'),
    physicallyReceivedAndInspected:true,valuation:s.nextValuation!,expectedVersion:'2',refundMode:'NONE'});
  assert.equal(c.plan.reversedCostMinor,'400');
  assert.equal(c.nextValuation?.knownAssetMinor,'1000');
  assert.throws(()=>planCogsCompensation({kind:'VOID',shopId:shop,invoiceId:invoice,
    invoiceLineId:'line-1',compensationEventId:'void-other',original:s.snapshots[0],
    reversedBeforeBaseUnits:'0',reversedBeforeCostMinor:'0',disposition:disp('2','2','0'),
    physicallyReceivedAndInspected:true,valuation:s.nextValuation!,expectedVersion:'2',refundMode:'NONE'}),
  /VOID_MUST_REVERSE_ALL/);
});
test('RI05 damaged return reverses COGS but adds ZERO saleable physical stock',()=>{
  const s=sale();
  const c=planCogsCompensation({kind:'CUSTOMER_RETURN',shopId:shop,invoiceId:invoice,
    invoiceLineId:'line-1',compensationEventId:'damage',original:s.snapshots[0],
    reversedBeforeBaseUnits:'0',reversedBeforeCostMinor:'0',disposition:disp('2','0','2'),
    physicallyReceivedAndInspected:true,refundMode:'NONE'});
  assert.equal(c.plan.damageLossMinor,'200');
  assert.equal(c.stockDeltaBaseUnits,'0');
  assert.equal(c.plan.restockCostMinor,'0');
  assert.equal(c.nextValuation,null);
});
test('RI05 supplier return CURRENT WAC asset exit differs from original receipt/AP credit',()=>{
  const a=known('10','1000');
  const b=planCogsEvidence(a,'1',evidence(shop,product,'receipt-2','10','3000')).next;
  const p=planCogsSupplierReturn({shopId:shop,productId:product,valuation:b,
    expectedVersion:'2',receiptLineId:'receipt-1',receiptSourceVersion:'v1',
    acceptedReceiptEvidence:true,receivedBaseUnits:'10',receivedCostMinor:'1000',
    returnedBeforeBaseUnits:'0',returnBaseUnits:'2',reservedBaseUnits:'0',
    paidReturn:{originalMinor:'1000',paidMinor:'1000',apOffsetBeforeMinor:'0',
      refundReceivableBeforeMinor:'0',refundReceivedBeforeMinor:'0',creditedBeforeMinor:'0',
      returnLine:{receivedBaseUnits:'10',receivedCostMinor:'1000',
        returnedBeforeBaseUnits:'0',returnBaseUnits:'2'}}});
  assert.equal(p.supplierCreditMinor,'200');
  assert.equal(p.inventoryAssetExitMinor,'400');
  assert.equal(p.payableAllocationPreview?.refundReceivableMinor,'200');
  assert.equal(p.nextValuation?.knownAssetMinor,'3600');
  assert.equal(p.financialPosting,null);
  assert.equal(p.accountingVarianceNotPosted,true);
});
test('RI05 reserved stock blocks supplier stock exit, unverified receipt blocked',()=>{
  const v=known();
  const input={shopId:shop,productId:product,valuation:v,expectedVersion:'1',
    receiptLineId:'receipt-1',receiptSourceVersion:'v1',acceptedReceiptEvidence:true,
    receivedBaseUnits:'10',receivedCostMinor:'1000',returnedBeforeBaseUnits:'0',
    returnBaseUnits:'2',reservedBaseUnits:'9'};
  assert.throws(()=>planCogsSupplierReturn(input),/RESERVED_OR_MISSING/);
  assert.throws(()=>planCogsSupplierReturn({...input,reservedBaseUnits:'0',
    acceptedReceiptEvidence:false}),/UNVERIFIED/);
  assert.throws(()=>planCogsSupplierReturn({...input,reservedBaseUnits:'0',
    receiptSourceVersion:'v0'}),/PROVENANCE/);
});
test('RI05 mixed unapproved opening plus accepted receipt remains UNKNOWN, never guessed WAC',()=>{
  const old=cogsLegacyUnknownState(shop,product,'PCS','4');
  const mixed=planCogsEvidence(old,'0',evidence(shop,product,'receipt-1','6','300')).next;
  const p=sale(mixed,[{invoiceLineId:'line-1',productId:product,originalQuantity:'2',
    originalUnitCode:'PCS',productUnitCode:'PCS',recognizedBaseUnits:'2',stockExitEventId:'sale-1'}]);
  assert.equal(p.snapshots[0].unknownCostReason,'MIXED_UNKNOWN_STOCK');
  assert.equal(p.totalCostMinor,null);
  assert.equal(p.nextValuation,null);
});
test('RI05 stale receipt vs sale version always fails closed, source receipt cannot be double applied',()=>{
  const v=known();
  assert.throws(()=>planCogsEvidence(v,'0',evidence(shop,product,'receipt-2','1','100')),
    /STALE_COST_VERSION/);
  assert.throws(()=>planCogsEvidence(v,'1',evidence(shop,product,'receipt-1','1','100')),
    /DUPLICATE_COST_EVIDENCE/);
  assert.throws(()=>planCogsPhysicalSale({shopId:shop,invoiceId:invoice,valuation:v,
    expectedVersion:'0',recognition:'IMMEDIATE_SALE',lines:[]}),/STALE_COST_VERSION/);
  assert.throws(()=>planCogsEvidence(v,'1',evidence(shop,product,'receipt-2','1000000001','100')),
    /bound|LIMIT/);
});
test('RI05 legacy preview UNKNOWN, mixed source UNKNOWN, no inferred profit',()=>{
  const req={shopId:shop,invoiceId:invoice,actor:{shopId:shop,role:'OWNER' as const}};
  assert.equal(buildCogsCostPreview(req,[]).coverage,'UNKNOWN');
  const s=sale();
  const rows:CogsPreviewLineRecord[]=[
    {shopId:shop,invoiceId:invoice,invoiceLineId:'line-1',productId:product,
      trackedStock:true,physicalExitedBaseUnits:'4',immutableSnapshots:s.snapshots},
    {shopId:shop,invoiceId:invoice,invoiceLineId:'legacy',productId:product,
      trackedStock:true,physicalExitedBaseUnits:'2',immutableSnapshots:[]}
  ];
  const preview=buildCogsCostPreview(req,rows);
  assert.equal(preview.coverage,'UNKNOWN');
  assert.equal(preview.originalPhysicalExitCostMinor,null);
  assert.equal(preview.lines[0].originalPhysicalExitCostMinor,'400');
  assert.equal(preview.lines[1].unknownCostReason,'LEGACY_NO_IMMUTABLE_SNAPSHOT');
  assert.equal(preview.verifiedProfit,false);
  assert.equal(buildCogsCostPreview(req,[rows[0]]).originalPhysicalExitCostMinor,'400');
});
test('RI05 pure async adapter denies cashier or foreign shop BEFORE reading private costs',async()=>{
  let calls=0;
  const adapter=createCogsPreviewAdapter({async readOriginalInvoiceLines(){calls++;return [];}});
  await assert.rejects(()=>adapter({shopId:shop,invoiceId:invoice,
    actor:{shopId:shop,role:'CASHIER'}}),/OWNER_ONLY/);
  await assert.rejects(()=>adapter({shopId:shop,invoiceId:invoice,
    actor:{shopId:'shop-b',role:'OWNER'}}),/TENANT_DENIED/);
  assert.equal(calls,0);
  assert.equal((await adapter({shopId:shop,invoiceId:invoice,
    actor:{shopId:shop,role:'OWNER'}})).coverage,'UNKNOWN');
  assert.equal(calls,1);
});
test('RI05 no fabricated receipt evidence or monetary posting from incomplete input',()=>{
  assert.throws(()=>requireCogsVerifiedEvidence(undefined),/UNVERIFIED/);
  requireCogsVerifiedEvidence(evidence());
  assert.throws(()=>planCogsEvidence(known(),'1',{...evidence(),
    source:{kind:'VERIFIED_RECEIPT',referenceId:'',sourceVersion:'v1'}}),/reference/);
  const p=sale();
  assert.equal(p.financialPosting,null);
  assert.equal(p.snapshots[0].immutable,true);
  const changed: CogsCostSnapshot={...p.snapshots[0],sourceEvidence:[]};
  assert.throws(()=>buildCogsCostPreview({shopId:shop,invoiceId:invoice,
    actor:{shopId:shop,role:'OWNER'}},[{shopId:shop,invoiceId:invoice,
      invoiceLineId:'line-1',productId:product,trackedStock:true,
      physicalExitedBaseUnits:'4',immutableSnapshots:[changed]}]),/UNPROVEN/);
});

test('RI05 zero physical exit without cost snapshot is not mislabeled verified',()=>{
  const preview=buildCogsCostPreview({shopId:shop,invoiceId:invoice,
    actor:{shopId:shop,role:'OWNER'}},[{shopId:shop,invoiceId:invoice,
      invoiceLineId:'reserved',productId:product,trackedStock:true,
      physicalExitedBaseUnits:'0',immutableSnapshots:[]}]);
  assert.equal(preview.coverage,'UNKNOWN');
  assert.equal(preview.originalPhysicalExitCostMinor,null);
});
test('RI05 compensation rejects a forged original monetary snapshot without receipt provenance',()=>{
  const s=sale(),forged={...s.snapshots[0],sourceEvidence:[]};
  assert.throws(()=>planCogsCompensation({kind:'CUSTOMER_RETURN',shopId:shop,
    invoiceId:invoice,invoiceLineId:'line-1',compensationEventId:'bad-cost',
    original:forged,reversedBeforeBaseUnits:'0',reversedBeforeCostMinor:'0',
    disposition:disp('1','0','1'),physicallyReceivedAndInspected:true,refundMode:'NONE'}),
  /UNVERIFIED_ORIGINAL_COST_PROVENANCE/);
});
