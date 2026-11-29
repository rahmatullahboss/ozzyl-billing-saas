import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyOriginalCogsEvidence,loadPhysicalCogsEvidence,
  COGS_PHYSICAL_PROOF_SQL,hasExactReceiptPackEvidence
} from '../src/retail/cogs-physical-evidence-audit.js';
import type {PoolClient} from 'pg';

const shop='10000000-0000-4000-8000-000000000001';
const product='10000000-0000-4000-8000-000000000002';
const receipt='10000000-0000-4000-8000-000000000003';
const opening='10000000-0000-4000-8000-000000000004';
const movement='10000000-0000-4000-8000-000000000005';
const line='10000000-0000-4000-8000-000000000006';
const when='2026-11-16T01:30:00.000Z';
const sources=[
  {id:receipt,kind:'VERIFIED_RECEIPT',product_id:product,version:'8'},
  {id:opening,kind:'APPROVED_OPENING',product_id:product,
    version:'2026-11-15 09:00:00+00'}
];
const sourceProofs=[
  {kind:'VERIFIED_RECEIPT',referenceId:receipt,sourceVersion:'8'},
  {kind:'APPROVED_OPENING',referenceId:opening,sourceVersion:'2026-11-15T09:00:00.000Z'}
];
const base=(change:Record<string,unknown>={})=>({
  id:movement,shop_id:shop,product_id:product,kind:'SALE',delta_pieces:'-2',
  invoice_line_id:line,purchase_receipt_line_id:null,
  purchase_supplier_return_id:null,order_return_id:null,
  order_partial_return_id:null,created_at:when,evidence_id:movement,
  valuation_version:'9',cost_minor:'3000',unknown_reason:null,
  source_evidence:sourceProofs,source_purchase_receipt_line_id:null,
  receipt_id:null,receipt_base:null,receipt_cost_minor:null,
  receipt_pack_quantity:null,receipt_base_per_pack:null,
  supplier_source_receipt_line_id:null,source_base:null,source_cost_minor:null,
  source_pack_quantity:null,source_base_per_pack:null,
  reverses_id:null,reversed_sale_movement_id:null,
  reversed_sale_delta_pieces:null,reversed_sale_evidence_id:null,
  reversed_sale_cost_minor:null,reversed_sale_unknown_reason:null,
  reversed_sale_source_evidence:null,refund_reversal_count:null,
  ...change
});
test('Real original immutable receipt and opening reference both resolve, never exact-sale-lot claim',()=>{
  const [row]=classifyOriginalCogsEvidence([base()],sources);
  assert.equal(row.status,'POOLED_WAC_SOURCE_VERIFIED');
  assert.equal(row.verifiedPhysicalCostMinor,'3000');
  assert.equal(row.exactSaleLotAttributed,false);
  assert.equal(row.providerSettlementIncluded,false);
  assert.equal(row.netProfitMinor,null);
  assert.equal(row.originalSources.length,2);
});
test('SQL 055 SALE reference cites original PURCHASE valuation_version, not movement identity',()=>{
  const bad=classifyOriginalCogsEvidence([base({source_evidence:[
    {...sourceProofs[0],sourceVersion:movement}
  ]})],sources)[0];
  assert.equal(bad.status,'UNKNOWN_SOURCE_LINK');
  assert.equal(bad.verifiedPhysicalCostMinor,null);
});
test('Original purchase receipt exactly matches its acquisition movement and cost',()=>{
  const [row]=classifyOriginalCogsEvidence([
    base({kind:'PURCHASE',delta_pieces:'10',invoice_line_id:null,
      purchase_receipt_line_id:receipt,source_purchase_receipt_line_id:receipt,
      receipt_id:receipt,receipt_base:'10',receipt_cost_minor:'2000',
      receipt_pack_quantity:'2',receipt_base_per_pack:'5',
       purchase_event_source_valid:true,
      cost_minor:null,unknown_reason:'NON_SALE_PURCHASE_ASSET',source_evidence:[]})
  ],sources);
  assert.equal(row.status,'ORIGINAL_RECEIPT_VERIFIED');
  assert.equal(row.originalReceiptCostMinor,'2000');
  assert.equal(row.verifiedPhysicalCostMinor,null,
    'Acquisition is not sale-recognized COGS');
});
test('Malformed imported PURCHASE sidecar cannot certify original receipt acquisition',()=>{
  const receiptEvent=base({kind:'PURCHASE',delta_pieces:'10',invoice_line_id:null,
    purchase_receipt_line_id:receipt,source_purchase_receipt_line_id:receipt,
    receipt_id:receipt,receipt_base:'10',receipt_cost_minor:'2000',
    receipt_pack_quantity:'2',receipt_base_per_pack:'5',
    cost_minor:null,unknown_reason:'NON_SALE_PURCHASE_ASSET',source_evidence:[]});
  const [invalid,unproven]=classifyOriginalCogsEvidence([
    {...receiptEvent,purchase_event_source_valid:false},
    {...receiptEvent,purchase_event_source_valid:undefined}
  ],sources);
  for(const row of [invalid,unproven]){
    assert.equal(row.status,'UNKNOWN_ORIGINAL_RECEIPT');
    assert.equal(row.originalReceiptCostMinor,null);
    assert.equal(row.verifiedPhysicalCostMinor,null);
  }
});
test('Supplier return links exact original receipt, but credit and physical WAC remain UNKNOWN',()=>{
  const [row]=classifyOriginalCogsEvidence([
    base({kind:'SUPPLIER_RETURN',delta_pieces:'-2',invoice_line_id:null,
      evidence_id:movement,cost_minor:null,unknown_reason:'MISSING_COST_EVIDENCE',
      supplier_source_receipt_line_id:receipt,source_base:'10',
      source_cost_minor:'2000',source_pack_quantity:'2',source_base_per_pack:'5',
      source_evidence:[]})
  ],sources);
  assert.equal(row.status,'UNKNOWN_PHYSICAL_COST');
  assert.equal(row.originalReceiptLineId,receipt);
  assert.equal(row.originalReceiptCostMinor,'2000');
  assert.equal(row.verifiedPhysicalCostMinor,null);
  assert.equal(row.supplierCreditIsNotCost,true);
});
test('Inspected physical return recovers actual immutable sale cost; full REFUND with absent proof stays UNKNOWN',()=>{
  const [inspected,fullRefund]=classifyOriginalCogsEvidence([
    base({kind:'RETURN',delta_pieces:'1',order_partial_return_id:opening,
      cost_minor:'1500',unknown_reason:null}),
    base({kind:'REFUND',id:opening,delta_pieces:'1',cost_minor:null,
      unknown_reason:'MISSING_COST_EVIDENCE',source_evidence:[]})
  ],sources);
  assert.equal(inspected.status,'INSPECTED_RETURN_COST_VERIFIED');
  assert.equal(inspected.verifiedPhysicalCostMinor,'1500');
  assert.equal(fullRefund.status,'UNKNOWN_PHYSICAL_COST');
  assert.equal(fullRefund.verifiedPhysicalCostMinor,null);
});
test('Ordinary full refund reverses one original immutable SALE cost, without inventing asset valuation',()=>{
  const fullRefund=base({kind:'REFUND',id:opening,delta_pieces:'2',
    cost_minor:null,unknown_reason:'MISSING_COST_EVIDENCE',source_evidence:[],
    reverses_id:movement,reversed_sale_movement_id:movement,
    reversed_sale_delta_pieces:'-2',reversed_sale_evidence_id:movement,
    reversed_sale_cost_minor:'3000',reversed_sale_unknown_reason:null,
    reversed_sale_source_evidence:sourceProofs,refund_reversal_count:'1'});
  const [verified]=classifyOriginalCogsEvidence([fullRefund],sources);
  assert.equal(verified.status,'ORIGINAL_SALE_REFUND_COST_VERIFIED');
  assert.equal(verified.verifiedPhysicalCostMinor,'3000');
  assert.deepEqual(verified.originalSources,sourceProofs);
  assert.equal(verified.inventoryAssetDeltaVerified,false);
  const exact=classifyOriginalCogsEvidence([{...fullRefund,cost_minor:'3000',unknown_reason:null,
    source_evidence:sourceProofs,exact_asset_delta:true,refund_sources_equal:true}],sources)[0];
  assert.equal(exact.inventoryAssetDeltaVerified,true);
  assert.equal(classifyOriginalCogsEvidence([{...fullRefund,cost_minor:'2999',unknown_reason:null,
    exact_asset_delta:true,refund_sources_equal:true}],sources)[0].inventoryAssetDeltaVerified,false);
  assert.equal(verified.providerSettlementIncluded,false);
  assert.equal(verified.netProfitMinor,null);
  const [duplicate,mismatched,foreign,unknown]=classifyOriginalCogsEvidence([
    {...fullRefund,refund_reversal_count:'2'},
    {...fullRefund,reversed_sale_delta_pieces:'-1'},
    {...fullRefund,reversed_sale_movement_id:receipt},
    {...fullRefund,reversed_sale_source_evidence:[]}
  ],sources);
  assert.ok([duplicate,mismatched,foreign].every(x=>
    x.status==='UNKNOWN_PHYSICAL_COST'&&x.verifiedPhysicalCostMinor===null));
  assert.equal(unknown.status,'UNKNOWN_SOURCE_LINK');
  assert.equal(unknown.verifiedPhysicalCostMinor,null);
});
test('Verified disposal and supplier return carrying costs require exact immutable asset and source proof',()=>{
  const supplier=base({kind:'SUPPLIER_RETURN',delta_pieces:'-2',invoice_line_id:null,
    supplier_source_receipt_line_id:receipt,source_base:'10',source_cost_minor:'2000',
    source_pack_quantity:'2',source_base_per_pack:'5',exact_asset_delta:true});
  const disposal=base({kind:'DAMAGE',delta_pieces:'-2',invoice_line_id:null,exact_asset_delta:true});
  const [a,b,c,d]=classifyOriginalCogsEvidence([supplier,disposal,{...supplier,exact_asset_delta:false},
    {...disposal,source_evidence:[{...sourceProofs[0],sourceVersion:'99'}]}],sources);
  assert.equal(a.status,'SUPPLIER_RETURN_CARRYING_COST_VERIFIED');assert.equal(a.originalReceiptCostMinor,'2000');
  assert.equal(a.verifiedPhysicalCostMinor,'3000');assert.equal(a.inventoryAssetDeltaVerified,true);
  assert.equal(b.status,'DISPOSAL_CARRYING_COST_VERIFIED');assert.equal(b.inventoryAssetDeltaVerified,true);
  assert.equal(c.verifiedPhysicalCostMinor,null);assert.equal(d.verifiedPhysicalCostMinor,null);
});
test('Missing snapshots, forged receipt IDs, stale versions and sidecar holes always fail closed',()=>{
  const rows=[
    base({id:opening,evidence_id:null,cost_minor:null,unknown_reason:null}),
    base({source_evidence:[{...sourceProofs[0],referenceId:opening}]}),
    base({source_evidence:[{...sourceProofs[0],sourceVersion:'999'}]}),
    base({source_evidence:[]}),
    base({source_evidence:Array.from({length:501},()=>sourceProofs[0])})
  ];
  const results=classifyOriginalCogsEvidence(rows,sources);
  assert.deepEqual(results.map(x=>x.status),[
    'UNKNOWN_STOCK_MOVEMENT','UNKNOWN_SOURCE_LINK','UNKNOWN_SOURCE_LINK',
    'UNKNOWN_SOURCE_LINK','UNKNOWN_SOURCE_COUNT'
  ]);
  assert.ok(results.every(x=>x.verifiedPhysicalCostMinor===null));
});
test('Invalid direction and missing original receipt do not become estimated costs',()=>{
  const [invalid,missing]=classifyOriginalCogsEvidence([
    base({delta_pieces:'2'}),
    base({kind:'PURCHASE',delta_pieces:'5',purchase_receipt_line_id:receipt,
      receipt_id:receipt,receipt_base:'10',receipt_cost_minor:'2000',
      receipt_pack_quantity:'1',receipt_base_per_pack:'5',
      source_purchase_receipt_line_id:receipt})
  ],sources);
  assert.equal(invalid.status,'UNKNOWN_COST_DIRECTION');
  assert.equal(invalid.verifiedPhysicalCostMinor,null);
  assert.equal(missing.status,'UNKNOWN_ORIGINAL_RECEIPT');
  assert.equal(missing.verifiedPhysicalCostMinor,null);
});
test('Source RLS queries remain one-shop scoped and never query editable prices, payment or cost writer',async()=>{
  assert.match(COGS_PHYSICAL_PROOF_SQL,/m.shop_id=\$1/);
  assert.match(COGS_PHYSICAL_PROOF_SQL,/m.product_id=\$2/);
  assert.doesNotMatch(COGS_PHYSICAL_PROOF_SQL,/cost_price_minor|invoice_payments|UPDATE|INSERT|DELETE/);
  assert.match(COGS_PHYSICAL_PROOF_SQL,/e\.kind=m\.kind/);
  assert.match(COGS_PHYSICAL_PROOF_SQL,/e\.invoice_line_id IS NOT DISTINCT FROM m\.invoice_line_id/);
  assert.match(COGS_PHYSICAL_PROOF_SQL,/reversed\.id=m\.reverses_id/);
  assert.match(COGS_PHYSICAL_PROOF_SQL,/d\.reverses_id=m\.reverses_id/);
  assert.match(COGS_PHYSICAL_PROOF_SQL,/to_jsonb\(se\)->>'nonstock_destination_id'=to_jsonb\(m\)->>'location_id'/);
  assert.doesNotMatch(COGS_PHYSICAL_PROOF_SQL,/m\.location_id\b/);
  const calls:string[]=[];
  const tx={query:async(sql:string,args:unknown[])=>{
    calls.push(sql);
    assert.equal(args[0],shop);
    assert.equal(args[1],product);
    if(calls.length===1)return {rows:[base()],rowCount:1};
    assert.deepEqual(args[2],[receipt,opening]);
    return {rows:sources,rowCount:sources.length};
  }} as unknown as PoolClient;
  const result=await loadPhysicalCogsEvidence(tx,shop,product,50);
  assert.equal(result.events[0].status,'POOLED_WAC_SOURCE_VERIFIED');
  assert.match(calls[1],/e\.valuation_version::text AS version/);
  assert.doesNotMatch(calls[1],/m\.id::text AS version/);
  assert.equal(result.exactSaleLotAttributionCertified,false);
  assert.equal(result.costWriterChanged,false);
  assert.equal(calls.length,2);
});
test('Actual refund reader resolves immutable original SALE sources, not empty REFUND sidecar',async()=>{
  const calls:string[]=[];
  const refundRow=base({kind:'REFUND',delta_pieces:'2',cost_minor:null,
    source_evidence:[],unknown_reason:'MISSING_COST_EVIDENCE',
    reverses_id:movement,reversed_sale_movement_id:movement,
    reversed_sale_delta_pieces:'-2',reversed_sale_evidence_id:movement,
    reversed_sale_cost_minor:'3000',reversed_sale_unknown_reason:null,
    reversed_sale_source_evidence:sourceProofs,refund_reversal_count:'1'});
  const tx={query:async(sql:string,args:unknown[])=>{
    calls.push(sql);
    assert.equal(args[0],shop);
    assert.equal(args[1],product);
    if(calls.length===1)return {rows:[refundRow],rowCount:1};
    assert.deepEqual(args[2],[receipt,opening]);
    return {rows:sources,rowCount:sources.length};
  }} as unknown as PoolClient;
  const result=await loadPhysicalCogsEvidence(tx,shop,product,10);
  assert.equal(result.events[0].status,'ORIGINAL_SALE_REFUND_COST_VERIFIED');
  assert.equal(result.events[0].verifiedPhysicalCostMinor,'3000');
  assert.equal(result.events[0].inventoryAssetDeltaVerified,false);
  assert.equal(calls.length,2);
});
test('No physical movement history is reported as unverified, never a fictional zero-cost sale',async()=>{
  const tx={query:async()=>({rows:[],rowCount:0})} as unknown as PoolClient;
  const report=await loadPhysicalCogsEvidence(tx,shop,product,20);
  assert.equal(report.events.length,0);
  assert.equal(report.exactSaleLotAttributionCertified,false);
  assert.equal(report.providerSettlementIncluded,false);
  await assert.rejects(()=>loadPhysicalCogsEvidence(tx,shop,'invalid',20),
    /COGS_INVALID_PROOF_QUERY/);
});

test('MUS original receipt pack conversion is exact and never creates bundle COGS',()=>{
  assert.equal(hasExactReceiptPackEvidence('2','12','24'),true);
  assert.equal(hasExactReceiptPackEvidence('0.500','12','6'),true);
  assert.equal(hasExactReceiptPackEvidence('0.250','12','3'),true);
  assert.equal(hasExactReceiptPackEvidence('0.125','12','1'),false);
  assert.equal(hasExactReceiptPackEvidence('2','12','25'),false);
  assert.equal(hasExactReceiptPackEvidence('1','0','0'),false);
  assert.equal(hasExactReceiptPackEvidence('1.0001','12','12'),false);
  assert.equal(hasExactReceiptPackEvidence('0.5','12','6'),true);
  const impossible=classifyOriginalCogsEvidence([
    base({kind:'PURCHASE',delta_pieces:'24',invoice_line_id:null,
      purchase_receipt_line_id:receipt,source_purchase_receipt_line_id:receipt,
      receipt_id:receipt,receipt_base:'24',receipt_cost_minor:'3000',
      receipt_pack_quantity:'2',receipt_base_per_pack:'10',
      cost_minor:null,unknown_reason:'NON_SALE_PURCHASE_ASSET',source_evidence:[]})
  ],sources)[0];
  assert.equal(impossible.status,'UNKNOWN_ORIGINAL_RECEIPT');
  assert.equal(impossible.verifiedPhysicalCostMinor,null);
  assert.equal(impossible.exactSaleLotAttributed,false);
});

test('Nonstock salvage needs exact immutable physical receipt and cost evidence, not a second refund',()=>{
 const row=base({kind:'RETURN',delta_pieces:'1',cost_minor:'100',nonstock_salvage_event_id:movement,nonstock_salvage_proven:true,exact_asset_delta:true});
 const [good,bad,cost,legacy]=classifyOriginalCogsEvidence([row,{...row,nonstock_salvage_proven:false},{...row,exact_asset_delta:false},{...row,order_partial_return_id:opening,nonstock_salvage_proven:false}],sources);
 assert.equal(good.status,'INSPECTED_RETURN_COST_VERIFIED');assert.equal(good.verifiedPhysicalCostMinor,'100');assert.equal(good.inventoryAssetDeltaVerified,true);
 for(const r of [bad,cost,legacy]){assert.equal(r.status,'UNKNOWN_PHYSICAL_COST');assert.equal(r.inventoryAssetDeltaVerified,false);}
});
