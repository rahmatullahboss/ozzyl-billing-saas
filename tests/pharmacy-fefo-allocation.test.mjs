import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planFefoSale,planOriginalBatchReturn,resolveOriginalBatchReturnEvent,PharmacyAllocationError} from '../src/pharmacy/fefo-allocation.ts';

const today='2026-11-11';
const batch=(batchId,expiresOn,saleablePieces,extra={})=>({batchId,expiresOn,saleablePieces,quarantined:false,recalled:false,...extra});
const sale=(saleMovementId,batchId,soldPieces,expiresOn,extra={})=>({
 saleMovementId,batchId,soldPieces,expiresOn,recalled:false,quarantined:false,...extra
});
const approvedInspection={received:true,inspected:true,restockApproved:true,damaged:false};
const approvedFor=(...saleIds)=>new Map(saleIds.map(id=>[id,approvedInspection]));
function rejectsCode(fn,code){
 assert.throws(fn,e=>e instanceof PharmacyAllocationError&&e.code===code);
}
test('FEFO sorts by earliest eligible expiry and allocates across two batches',()=>{
 const input=[batch('later','2027-02-01',10),batch('early','2026-11-12',3)];
 assert.deepEqual(planFefoSale(input,5,today),[
  {batchId:'early',expiresOn:'2026-11-12',pieces:3},
  {batchId:'later',expiresOn:'2027-02-01',pieces:2}
 ]);
 assert.equal(input[0].saleablePieces,10,'pure planner does not mutate source stock');
});
test('FEFO ignores expiry today/yesterday and recalled/quarantined batches',()=>{
 const input=[
  batch('expired','2026-11-10',10),
  batch('today','2026-11-11',10),
  batch('recall','2026-11-12',10,{recalled:true}),
  batch('quarantine','2026-11-12',10,{quarantined:true}),
  batch('valid','2026-11-13',2)];
 assert.deepEqual(planFefoSale(input,2,today),[
  {batchId:'valid',expiresOn:'2026-11-13',pieces:2}
 ]);
 rejectsCode(()=>planFefoSale(input,3,today),'ELIGIBLE_BATCH_STOCK_SHORTFALL');
});
test('FEFO deterministic tie-break and input validation',()=>{
 const input=[batch('z','2026-11-12',4),batch('a','2026-11-12',4)];
 assert.deepEqual(planFefoSale(input,5,today).map(x=>x.batchId),['a','z']);
 rejectsCode(()=>planFefoSale([...input,input[0]],1,today),'DUPLICATE_BATCH_ID');
 rejectsCode(()=>planFefoSale([batch('x','2026-11-12',-1)],1,today),'INVALID_BATCH_EVIDENCE');
 rejectsCode(()=>planFefoSale(input,0,today),'INVALID_SALE_QUANTITY');
 rejectsCode(()=>planFefoSale(input,1,'2026-02-30'),'INVALID_TODAY');
});
test('original-batch partial return subtracts prior events without exceeding sold',()=>{
 const sales=[sale('s1','b1',3,'2026-12-01'),sale('s2','b2',4,'2027-01-01')];
 const plan=planOriginalBatchReturn(sales,[{saleMovementId:'s1',returnedPieces:2}],4,today,approvedFor('s1','s2'));
 assert.deepEqual(plan,[
  {saleMovementId:'s1',batchId:'b1',pieces:1,disposition:'SALEABLE'},
  {saleMovementId:'s2',batchId:'b2',pieces:3,disposition:'SALEABLE'}
 ]);
 rejectsCode(()=>planOriginalBatchReturn(sales,[{saleMovementId:'s1',returnedPieces:2}],6,today),
  'RETURN_EXCEEDS_ORIGINAL_SALE');
});
test('expired, recalled, quarantined return to ORIGINAL batch quarantine, not saleable',()=>{
 const sales=[
  sale('expired','old',1,'2026-11-11'),
  sale('recall','new',2,'2027-01-01',{recalled:true}),
  sale('held','damaged',1,'2027-01-01',{quarantined:true})];
 const plan=planOriginalBatchReturn(sales,[],4,today);
 assert.deepEqual(plan.map(x=>[x.batchId,x.disposition]),[
  ['old','QUARANTINE'],['new','QUARANTINE'],['damaged','QUARANTINE']]);
});
test('duplicate sale movement, ghost prior return and over-return fail closed',()=>{
 const s=sale('s1','b1',2,'2027-01-01');
 rejectsCode(()=>planOriginalBatchReturn([s,s],[],1,today),'INVALID_ORIGINAL_SALE');
 rejectsCode(()=>planOriginalBatchReturn([s],[{saleMovementId:'s2',returnedPieces:1}],1,today),
  'INVALID_PRIOR_RETURN');
 rejectsCode(()=>planOriginalBatchReturn([s],[{saleMovementId:'s1',returnedPieces:2},
  {saleMovementId:'s1',returnedPieces:1}],1,today),'RETURN_EXCEEDS_ORIGINAL_SALE');
 rejectsCode(()=>planOriginalBatchReturn([s],[],0,today),'INVALID_RETURN_QUANTITY');
});


const returnCommand=(override={})=>({
 eventKey:'returnEvent_20261111_01',
 fingerprint:'a'.repeat(64),
 pieces:2,
 ...override
});
test('fresh return event allocates original batch once and carries explicit non-replay flag',()=>{
 const original=[sale('soldMovement01','originalBatch',3,'2027-01-01')];
 const result=resolveOriginalBatchReturnEvent(original,[],null,returnCommand(),today,approvedFor('soldMovement01'));
 assert.equal(result.replayed,false);
 assert.deepEqual(result.allocations,[{
  saleMovementId:'soldMovement01',batchId:'originalBatch',
  pieces:2,disposition:'SALEABLE'
 }]);
});
test('committed return event replays immutable allocation without stock re-application',()=>{
 const original=[sale('soldMovement01','originalBatch',3,'2027-01-01')];
 const saved=[{
  saleMovementId:'soldMovement01',batchId:'originalBatch',
  pieces:2,disposition:'SALEABLE'
 }];
 const committed={eventKey:'returnEvent_20261111_01',fingerprint:'a'.repeat(64),
  requestedPieces:2,allocations:saved};
 const result=resolveOriginalBatchReturnEvent(original,
  [{saleMovementId:'soldMovement01',returnedPieces:2}],
  committed,returnCommand(),today);
 assert.equal(result.replayed,true);
 assert.equal(result.allocations,saved);
});
test('same event key changed request fingerprint fails closed',()=>{
 const committed={eventKey:'returnEvent_20261111_01',
  fingerprint:'a'.repeat(64),requestedPieces:2,allocations:[]};
 rejectsCode(()=>resolveOriginalBatchReturnEvent(
  [],[],committed,returnCommand({fingerprint:'b'.repeat(64)}),today),
  'RETURN_EVENT_IDEMPOTENCY_CONFLICT');
});
test('return event identity and quantity must not be guessed or reused',()=>{
 rejectsCode(()=>resolveOriginalBatchReturnEvent(
  [],[],null,returnCommand({eventKey:'abc'}),today),
  'INVALID_RETURN_EVENT_KEY');
 rejectsCode(()=>resolveOriginalBatchReturnEvent(
  [],[],null,returnCommand({fingerprint:'untrusted'}),today),
  'INVALID_RETURN_FINGERPRINT');
 rejectsCode(()=>resolveOriginalBatchReturnEvent(
  [],[],null,returnCommand({pieces:0}),today),
  'INVALID_RETURN_QUANTITY');
 const committed={eventKey:'returnEvent_20261111_02',
  fingerprint:'a'.repeat(64),requestedPieces:2,allocations:[]};
 rejectsCode(()=>resolveOriginalBatchReturnEvent(
  [],[],committed,returnCommand(),today),
  'RETURN_EVENT_LOOKUP_MISMATCH');
});

test('replayed event mismatched requested quantity is rejected even if caller reuses original digest',()=>{
 const committed={eventKey:'returnEvent_20261111_01',fingerprint:'a'.repeat(64),
  requestedPieces:2,allocations:[{saleMovementId:'s1',batchId:'b1',pieces:2,disposition:'SALEABLE'}]};
 rejectsCode(()=>resolveOriginalBatchReturnEvent([],[],committed,
  returnCommand({pieces:3}),today),'RETURN_EVENT_IDEMPOTENCY_CONFLICT');
});

test('returned medicine cannot become saleable without actual inspection and restock approval',()=>{
 const original=[sale('s1','b1',3,'2027-01-01')];
 for(const evidence of [
  undefined,
  {received:true,inspected:false,restockApproved:true,damaged:false},
  {received:true,inspected:true,restockApproved:false,damaged:false},
  {received:true,inspected:true,restockApproved:true,damaged:true},
  {received:false,inspected:true,restockApproved:true,damaged:false},
  {received:true,inspected:true,restockApproved:true,damaged:undefined},
  {received:'true',inspected:true,restockApproved:true,damaged:false}
 ]){
  const map=evidence?new Map([['s1',evidence]]):new Map();
  const plan=planOriginalBatchReturn(original,[],2,today,map);
  assert.equal(plan[0].disposition,'QUARANTINE');
 }
 const yes=planOriginalBatchReturn(original,[],2,today,approvedFor('s1'));
 assert.equal(yes[0].disposition,'SALEABLE');
});
test('physical inspection is separately required for EACH original batch sale',()=>{
 const sales=[sale('s1','b1',1,'2027-01-01'),sale('s2','b2',1,'2027-01-01')];
 const plan=planOriginalBatchReturn(sales,[],2,today,approvedFor('s2'));
 assert.deepEqual(plan.map(x=>x.disposition),['QUARANTINE','SALEABLE']);
});
test('missing original recall/quarantine state fails closed for returned medicine',()=>{
 const unknown=[{saleMovementId:'s1',batchId:'b1',soldPieces:2,expiresOn:'2027-01-01'}];
 const plan=planOriginalBatchReturn(unknown,[],2,today,approvedFor('s1'));
 assert.equal(plan[0].disposition,'QUARANTINE');
});
test('a fresh return event defaults to QUARANTINE while uninspected',()=>{
 const original=[sale('soldMovement01','originalBatch',3,'2027-01-01')];
 const outcome=resolveOriginalBatchReturnEvent(original,[],null,returnCommand(),today);
 assert.equal(outcome.replayed,false);
 assert.equal(outcome.allocations[0].disposition,'QUARANTINE');
});

test('FEFO unknown recall or quarantine state must not be interpreted as safe-to-sell',()=>{
 const unknown=[
  {batchId:'missing',expiresOn:'2026-12-01',saleablePieces:12},
  batch('recall-null','2026-12-01',10,{recalled:null}),
  batch('hold-null','2026-12-01',10,{quarantined:undefined}),
  batch('string-false','2026-12-01',10,{recalled:'false'}),
  batch('safe','2026-12-02',2)
 ];
 assert.deepEqual(planFefoSale(unknown,2,today),[
  {batchId:'safe',expiresOn:'2026-12-02',pieces:2}
 ]);
 rejectsCode(()=>planFefoSale(unknown,3,today),'ELIGIBLE_BATCH_STOCK_SHORTFALL');
});
