import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessTrackedOriginalSource,type TrackedOriginalLine,type TrackedOriginalHeader} from '../src/retail/gl-tracked-original-source.js';
import type {SaleProof} from '../src/retail/gl-return-cogs-source.js';

const invoiceId=randomUUID(),lineId=randomUUID(),product=randomUUID(),movementId=randomUUID();
const original:SaleProof={
 id:movementId,invoiceLineId:lineId,productId:product,
 saleAt:'2020-05-04T05:00:03.000000Z',deltaPieces:'-2',
 beforePieces:'10',afterPieces:'8',costMinor:'80',assetBefore:'220',assetAfter:'140',
 unknownBefore:'0',unknownAfter:'0',evidenceId:randomUUID(),
 sourceEvidence:[{kind:'APPROVED_OPENING',referenceId:randomUUID(),sourceVersion:'2020-05-01'}],
 sourceProven:true
};
const header:TrackedOriginalHeader={
 exists:true,trackedOrder:true,status:'POSTED',voided:false,
 lineCount:'1',invoiceTotalMinor:'1000',invoicePaidMinor:'500',
 recordedPaymentMinor:'500',badPaymentCount:'0',returnDocumentCount:'0'
};
const line:TrackedOriginalLine={
 lineId,productId:product,quantity:'2',delivered:'2',lineEligible:true,
 handoverCount:'1',handoverPieces:'2',verifiedHandoverCount:'1',
 saleCount:'1',salePieces:'2'
};
test('GL05AC original fully-delivered tracked line can only be a physical source candidate',()=>{
 const p=assessTrackedOriginalSource(invoiceId,header,[line],[original]);
 assert.equal(p.status,'PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(p.historicalCostMinor,'80');
 assert.equal(p.handoverCount,'1');
 assert.deepEqual(p.blockers,[]);
 assert.equal(p.canPostJournal,false);
 assert.equal(p.originalInvoiceJournalAvailable,false);
 assert.equal(p.trackedOriginalCogsWriterAvailable,false);
});
test('GL05AC partial, missing handover, wrong location, orphan SALE or ambiguous delivery block',()=>{
 for(const changed of [
  {lineEligible:false},
  {quantity:'3'},
  {delivered:'1'},
  {handoverCount:'0',handoverPieces:'0',verifiedHandoverCount:'0'},
  {verifiedHandoverCount:'0'},
  {verifiedHandoverCount:'2'},
  {saleCount:'2'},
  {salePieces:'1'},
  {quantity:'-2'},
  {quantity:'1000000001'}
 ]){
  const p=assessTrackedOriginalSource(invoiceId,header,[{...line,...changed}],[original]);
  assert.equal(p.status,'BLOCKED',JSON.stringify(changed));
  assert.equal(p.historicalCostMinor,null);
  assert.ok(p.blockers.length>0);
  assert.equal(p.canPostJournal,false);
 }
 const extra={...original,id:randomUUID()};
 const duplicate=assessTrackedOriginalSource(invoiceId,header,[line],[original,extra]);
 assert.equal(duplicate.status,'BLOCKED');
 assert.ok(duplicate.blockers.includes('TRACKED_ORIGINAL_UNMAPPED_STOCK_SALE'));
});
test('GL05AC immutable original cost proof and payout are independent',()=>{
 for(const changed of [
  {sourceProven:false},{costMinor:'0'},{costMinor:'81'},
  {unknownBefore:'1'},{unknownAfter:'1'},
  {assetAfter:'141'},{sourceEvidence:[]},{evidenceId:null},{deltaPieces:'-3'},
  {beforePieces:'9'},{afterPieces:'7'},
  {saleAt:'2020-02-31T05:00:03.000000Z'},{saleAt:'2020-05-04T11:00:03+06:00'}
 ]){
  const p=assessTrackedOriginalSource(invoiceId,header,[line],[{...original,...changed}]);
  assert.equal(p.status,'BLOCKED',JSON.stringify(changed));
  assert.equal(p.historicalCostMinor,null);
 }
 for(const changed of [
  {trackedOrder:false},{status:'REFUNDED'},{status:'VOIDED'},
  {voided:true},{recordedPaymentMinor:'400'},{invoicePaidMinor:'1001'},
  {badPaymentCount:'1'},{returnDocumentCount:'1'},{lineCount:'2'}
 ]){
  const p=assessTrackedOriginalSource(invoiceId,{...header,...changed},[line],[original]);
  assert.notEqual(p.status,'PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED');
  assert.equal(p.historicalCostMinor,null);
 }
});
test('GL05AC duplicate invoice lines, sale IDs, missing invoice, wrong product and scan overflow block',()=>{
 const id2=randomUUID();
 const cases=[
  [line,line] as TrackedOriginalLine[],
  [{...line,productId:randomUUID()}],
  [{...line,lineId:id2}],
  [{...line,lineId:'bogus'}]
 ];
 for(const lines of cases){
  const p=assessTrackedOriginalSource(invoiceId,header,lines,[original]);
  assert.equal(p.status,'BLOCKED');
  assert.equal(p.historicalCostMinor,null);
 }
 const saleDup=assessTrackedOriginalSource(invoiceId,header,[{...line,saleCount:'2'}],[original,original]);
 assert.equal(saleDup.status,'BLOCKED');
 const missing=assessTrackedOriginalSource(invoiceId,{...header,exists:false,trackedOrder:null},[],[]);
 assert.equal(missing.status,'NOT_TRACKED');
 assert.ok(missing.blockers.includes('TRACKED_ORIGINAL_INVOICE_NOT_FOUND'));
 const bounded=assessTrackedOriginalSource(invoiceId,{...header,lineCount:'501'},[line],[original]);
 assert.equal(bounded.status,'BLOCKED');
});
