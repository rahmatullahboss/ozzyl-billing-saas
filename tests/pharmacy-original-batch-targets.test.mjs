import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  planTargetedOriginalBatchReturn,
  planInspectedTargetedOriginalBatchReturn,
  PharmacyBatchAttributionError
} from '../src/pharmacy/original-batch-targets.ts';

const today='2026-11-12';
const scope=Object.freeze({
  shopId:'shop_102',invoiceId:'invoice_1',
  invoiceLineId:'line_1',productId:'medicine_1'
});
const sale=(saleMovementId,batchId,soldPieces,more={})=>({
  ...scope,saleMovementId,batchId,soldPieces,
  expiresOn:'2027-01-01',recalled:false,quarantined:false,...more
});
const approved={received:true,inspected:true,restockApproved:true,damaged:false};
const inspections=(...ids)=>new Map(ids.map(id=>[id,approved]));
const targets=(...movements)=>movements.map(([saleMovementId,receivedPieces])=>
  ({saleMovementId,receivedPieces}));
function code(fn,c){assert.throws(fn,e=>e instanceof PharmacyBatchAttributionError&&e.code===c);}

test('two batch physical returns are attributed ONLY to requested original sale movements',()=>{
  const original=[sale('movement_b','lot_earlier',3),sale('movement_a','lot_later',4)];
  const result=planTargetedOriginalBatchReturn(scope,original,[],
    targets(['movement_a',2],['movement_b',1]),inspections('movement_a','movement_b'),today);
  assert.deepEqual(result,[
    {saleMovementId:'movement_a',batchId:'lot_later',pieces:2,disposition:'SALEABLE'},
    {saleMovementId:'movement_b',batchId:'lot_earlier',pieces:1,disposition:'SALEABLE'}
  ]);
});
test('ambiguous invoice-line quantity without original movement attribution is rejected',()=>{
  const originals=[sale('s_1','batch_A',2),sale('s_2','batch_B',2)];
  code(()=>planTargetedOriginalBatchReturn(scope,originals,[],[],new Map(),today),
    'EXACT_BATCH_ATTRIBUTION_REQUIRED');
  code(()=>planTargetedOriginalBatchReturn(scope,originals,[],
    targets(['s_unknown',1]),inspections('s_unknown'),today),
    'EXACT_BATCH_ATTRIBUTION_REQUIRED');
});
test('cross-shop, invoice, line and product mismatches fail closed',()=>{
  for(const property of ['shopId','invoiceId','invoiceLineId','productId']){
    const bad=sale('s_1','batch_A',2,{[property]:'foreign'});
    code(()=>planTargetedOriginalBatchReturn(scope,[bad],[],targets(['s_1',1]),
      inspections('s_1'),today),'CROSS_SCOPE_BATCH_SALE');
  }
});
test('previous partial returns reduce capacity for exact original movement',()=>{
  const originals=[sale('s_1','batch_A',3),sale('s_2','batch_B',5)];
  const history=[{saleMovementId:'s_1',returnedPieces:2}];
  const result=planTargetedOriginalBatchReturn(scope,originals,history,
    targets(['s_1',1],['s_2',3]),inspections('s_1','s_2'),today);
  assert.equal(result.reduce((n,x)=>n+x.pieces,0),4);
  code(()=>planTargetedOriginalBatchReturn(scope,originals,history,
    targets(['s_1',2]),inspections('s_1'),today),'RETURN_EXCEEDS_ORIGINAL_BATCH_SALE');
});
test('duplicate original SALE, duplicate target or corrupt prior history is rejected',()=>{
  const original=sale('s_1','batch_A',2);
  code(()=>planTargetedOriginalBatchReturn(scope,[original,original],[],
    targets(['s_1',1]),inspections('s_1'),today),'DUPLICATE_ORIGINAL_BATCH_SALE');
  code(()=>planTargetedOriginalBatchReturn(scope,[original],[],
    targets(['s_1',1],['s_1',1]),inspections('s_1'),today),
    'DUPLICATE_PHYSICAL_RETURN_TARGET');
  code(()=>planTargetedOriginalBatchReturn(scope,[original],
    [{saleMovementId:'s_wrong',returnedPieces:1}],targets(['s_1',1]),
    inspections('s_1'),today),'INVALID_PRIOR_BATCH_RETURN');
  code(()=>planTargetedOriginalBatchReturn(scope,[original],
    [{saleMovementId:'s_1',returnedPieces:2},{saleMovementId:'s_1',returnedPieces:1}],
    targets(['s_1',1]),inspections('s_1'),today),
    'RETURN_EXCEEDS_ORIGINAL_BATCH_SALE');
});
test('expired, recalled, quarantined or uninspected exact batch return is non-saleable',()=>{
  const scenarios=[
    sale('s_1','expired',1,{expiresOn:today}),
    sale('s_1','recalled',1,{recalled:true}),
    sale('s_1','quarantined',1,{quarantined:true}),
    sale('s_1','unknown',1,{quarantined:undefined}),
    sale('s_1','unknown_recall',1,{recalled:null}),
  ];
  for(const original of scenarios){
    const got=planTargetedOriginalBatchReturn(scope,[original],[],
      targets(['s_1',1]),inspections('s_1'),today);
    assert.equal(got[0].disposition,'QUARANTINE');
  }
  const missing=planTargetedOriginalBatchReturn(scope,[sale('s_1','fresh',1)],[],
    targets(['s_1',1]),new Map(),today);
  assert.equal(missing[0].disposition,'QUARANTINE');
  const notApproved=new Map([['s_1',{received:true,inspected:true,
    restockApproved:false,damaged:false}]]);
  assert.equal(planTargetedOriginalBatchReturn(scope,[sale('s_1','fresh',1)],[],
    targets(['s_1',1]),notApproved,today)[0].disposition,'QUARANTINE');
});
test('zero, decimal, too-large and invalid original quantities are blocked',()=>{
  const originals=[sale('s_1','batch_A',3)];
  for(const q of [0,-1,1.5,NaN,Infinity,1_000_000_001]){
    code(()=>planTargetedOriginalBatchReturn(scope,originals,[],
      targets(['s_1',q]),inspections('s_1'),today),'INVALID_PHYSICAL_RETURN_TARGET');
  }
  code(()=>planTargetedOriginalBatchReturn(scope,[sale('s_1','batch_A',0)],[],
    targets(['s_1',1]),inspections('s_1'),today),'INVALID_ORIGINAL_BATCH_SALE');
});
test('invalid date and missing canonical scope cannot silently accept physical returns',()=>{
  const originals=[sale('s_1','batch_A',3)];
  code(()=>planTargetedOriginalBatchReturn(scope,originals,[],
    targets(['s_1',1]),inspections('s_1'),'2026-02-30'),'INVALID_TODAY');
  code(()=>planTargetedOriginalBatchReturn({...scope,shopId:''},originals,[],
    targets(['s_1',1]),inspections('s_1'),today),'INVALID_BATCH_RETURN_SCOPE');
});


const returnKey='pharmacy_return_event_01';
const inspected=(saleMovementId,receivedPieces,approvedPieces,more={})=>({
  returnEventKey:returnKey,saleMovementId,
  receivedPieces,inspectedPieces:receivedPieces,
  restockApprovedPieces:approvedPieces,damagedPieces:receivedPieces-approvedPieces,
  inspectionApproved:true,...more
});
test('same physical return batch splits approved saleable and damaged quarantine quantities',()=>{
  const original=[sale('s_1','batch_A',5)];
  const evidence=new Map([['s_1',inspected('s_1',4,2)]]);
  const result=planInspectedTargetedOriginalBatchReturn(scope,original,[],
    targets(['s_1',4]),evidence,returnKey,today);
  assert.deepEqual(result,[
    {saleMovementId:'s_1',batchId:'batch_A',pieces:2,disposition:'SALEABLE'},
    {saleMovementId:'s_1',batchId:'batch_A',pieces:2,disposition:'QUARANTINE'}
  ]);
  assert.equal(result.reduce((v,x)=>v+x.pieces,0),4);
});
test('missing inspection makes all physically received pieces quarantine',()=>{
  const result=planInspectedTargetedOriginalBatchReturn(scope,
    [sale('s_1','batch_A',4)],[],targets(['s_1',3]),new Map(),returnKey,today);
  assert.deepEqual(result,[
    {saleMovementId:'s_1',batchId:'batch_A',pieces:3,disposition:'QUARANTINE'}
  ]);
});
test('reusing inspection from another event, movement or quantity fails closed',()=>{
  const original=[sale('s_1','batch_A',5)];
  const run=evidence=>planInspectedTargetedOriginalBatchReturn(scope,
    original,[],targets(['s_1',3]),new Map([['s_1',evidence]]),returnKey,today);
  code(()=>run(inspected('s_1',3,3,{returnEventKey:'old_return_event_02'})),
    'PHYSICAL_INSPECTION_EVENT_MISMATCH');
  code(()=>run(inspected('s_wrong',3,3)),
    'PHYSICAL_INSPECTION_EVENT_MISMATCH');
  code(()=>run(inspected('s_1',2,2)),
    'PHYSICAL_INSPECTION_QUANTITY_MISMATCH');
});
test('inspected, approval and damage quantities cannot fabricate restock',()=>{
  const original=[sale('s_1','batch_A',5)];
  const run=evidence=>planInspectedTargetedOriginalBatchReturn(scope,
    original,[],targets(['s_1',3]),new Map([['s_1',evidence]]),returnKey,today);
  code(()=>run(inspected('s_1',3,4,{damagedPieces:0})),'INVALID_INSPECTION_PIECES');
  code(()=>run(inspected('s_1',3,3,{inspectedPieces:2,damagedPieces:0})),
    'INVALID_INSPECTION_PIECES');
  code(()=>run(inspected('s_1',3,2,{damagedPieces:2})),'INVALID_INSPECTION_PIECES');
  const pending=run(inspected('s_1',3,2,{inspectedPieces:2,damagedPieces:0}));
  assert.equal(pending.length,1);
  assert.equal(pending[0].disposition,'QUARANTINE');
  const noApproval=run(inspected('s_1',3,3,{inspectionApproved:false,damagedPieces:0}));
  assert.equal(noApproval[0].disposition,'QUARANTINE');
});
test('expiry and recalled state force quarantine despite approved inspection',()=>{
 const statuses=[
  {expiresOn:today},
  {recalled:true},
  {quarantined:true},
  {recalled:null},
  {quarantined:undefined}
 ];
 for(const status of statuses){
  const original=[sale('s_1','batch_A',3,status)];
  const got=planInspectedTargetedOriginalBatchReturn(scope,original,[],
    targets(['s_1',3]),new Map([['s_1',inspected('s_1',3,3,{damagedPieces:0})]]),
    returnKey,today);
  assert.deepEqual(got,[
    {saleMovementId:'s_1',batchId:'batch_A',pieces:3,disposition:'QUARANTINE'}
  ]);
 }
});
test('partial previously returned quantity still fences inspected event',()=>{
 const original=[sale('s_1','batch_A',4)];
 code(()=>planInspectedTargetedOriginalBatchReturn(scope,original,
  [{saleMovementId:'s_1',returnedPieces:3}],targets(['s_1',2]),
  new Map([['s_1',inspected('s_1',2,2,{damagedPieces:0})]]),
  returnKey,today),'RETURN_EXCEEDS_ORIGINAL_BATCH_SALE');
});
