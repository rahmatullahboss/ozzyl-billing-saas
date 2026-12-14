import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessPartialDocumentCostReview} from '../src/retail/gl-partial-return-document-cost.js';
import {assessReturnCogsSource,type ReturnSource,type ReturnCostAllocation,
 type ReturnProof,type SaleProof} from '../src/retail/gl-return-cogs-source.js';
const invoice=randomUUID(),line=randomUUID(),product=randomUUID();
const saleId=randomUUID(),dA=randomUUID(),dB=randomUUID();
const starts='2026-12-10T10:00:00.000000Z';
const sale:SaleProof={id:saleId,invoiceLineId:line,productId:product,
 deltaPieces:'-3',beforePieces:'10',afterPieces:'7',saleAt:starts,
 costMinor:'100',assetBefore:'200',assetAfter:'100',unknownBefore:'0',
 unknownAfter:'0',sourceProven:true,evidenceId:randomUUID(),
 sourceEvidence:[{kind:'APPROVED_OPENING',referenceId:randomUUID()}]};
const receipt={mode:'TRACKED_ORIGINAL_STORED_JOURNAL_READBACK_ONLY' as const,
 status:'PAIRED_POSTED_RECEIPTS_MATCHED' as const,invoiceId:invoice,
 postedOriginalCogsMinor:'100',invoiceReceiptDigest:'a'.repeat(64),
 cogsReceiptDigest:'b'.repeat(64),blockers:[],
 historicalPhysicalSourceRecomputed:false as const,refundOrReturnReconciled:false as const,
 inventoryAssetBalanceReconciled:false as const,canPostJournal:false as const};
const docs=[dA,dB,dB],money=['33','34','33'],assets=['100','133','167'];
const ret=(i:number):ReturnProof=>({id:randomUUID(),invoiceLineId:line,
 productId:product,kind:'RETURN',deltaPieces:'1',documentId:docs[i],
 documentKind:'PARTIAL',documentProven:true,originSaleId:saleId,
 returnAt:'2026-12-11T10:00:0'+i+'.000000Z',
 beforePieces:String(7+i),afterPieces:String(8+i),
 costMinor:money[i],assetBefore:assets[i],assetAfter:String(BigInt(assets[i])+BigInt(money[i])),
 unknownBefore:'0',unknownAfter:'0',sourceProven:true,
 evidenceId:randomUUID(),sourceEvidence:sale.sourceEvidence,
 custodyEvidence:{locationRequired:false,locationProven:false,batchRequired:false,
 batchProven:false,serialRequired:false,serialProven:false}});
const returns=[0,1,2].map(ret);
const allocations=returns.map((r,i):ReturnCostAllocation=>({
 returnMovementId:r.id,originalSaleMovementId:saleId,invoiceLineId:line,
 documentKind:'PARTIAL',returnedPieces:'1',costMinor:money[i],
 cumulativeReturnedPieces:String(i+1),cumulativeRestoredCostMinor:['33','67','100'][i],
 remainingPieces:String(2-i),remainingUnrestoredCostMinor:['67','33','0'][i]
}));
const state=():ReturnSource=>({invoiceId:invoice,invoiceFound:true,invoiceTrackedOrder:true,
 documentCount:'2',journalEvidence:null,trackedJournal:receipt,trackedOriginal:null,
 saleEvents:[sale],returns,original:null,salesOverflow:false,returnsOverflow:false,
 coverage:{fullDocuments:'0',partialDocuments:'2',refundRecords:'0',
 nonRestockReceivedLines:'0',undeliveredPartialLines:'0',
 fullWithoutRestockLines:'0',legacyPhysicalRefundDocuments:'0'},
 partialPhysicalCoverage:{lineCount:'3',physicalLineCount:'3',verifiedPhysicalLineCount:'3',
 missingOrMismatchedLines:'0',expectedRestockPieces:'3',observedRestockPieces:'3',
 orphanReturnMovements:'0',documentsWithoutPhysicalRestock:'0',
 ambiguousOriginalSaleLines:'0'},
 recordedRefundSource:null,recordedRefundChannels:null,cashPayoutSource:null,
 cashShiftCloseSource:null});
const inspect=(s:ReturnSource=state(),a:readonly ReturnCostAllocation[]=allocations,
 physical=true)=>assessPartialDocumentCostReview(s,a,physical);
test('GL05AF canonical residual 33+34+33 grouped by two immutable return documents',()=>{
 const p=inspect();
 assert.equal(p.status,'PHYSICAL_COST_CANDIDATE_UNCERTIFIED');
 assert.equal(p.originalBookedCogsMinor,'100');
 assert.equal(p.provisionalRestoredCostMinor,'100');
 assert.equal(p.remainingOriginalCogsMinor,'0');
 assert.deepEqual(p.documents.map(d=>[d.documentId,d.restockedPieces,d.allocatedCostMinor,
 d.physicalMovementCount]),[[dA,'1','33','1'],[dB,'2','67','2']]);
 assert.equal(p.requiresNewLockedPostingEvidence,true);
 assert.equal(p.canPostJournal,false);
 assert.equal(p.independentSettlementVerified,false);
 assert.equal(p.inventoryAssetBalanceReconciled,false);
});
test('GL05AF input shuffled before assessment still uses canonical UTC order',()=>{
 const x=state();x.returns=[returns[2],returns[0],returns[1]];
 const p=inspect(x,[allocations[1],allocations[2],allocations[0]]);
 assert.equal(p.status,'PHYSICAL_COST_CANDIDATE_UNCERTIFIED');
 assert.equal(p.documents[1]?.allocatedCostMinor,'67');
});
test('GL05AF legacy original and no tracked journal always blocked',()=>{
 for(const v of [
 {...state(),invoiceTrackedOrder:false},
 {...state(),trackedJournal:null},
 {...state(),trackedJournal:{...receipt,status:'INCOMPLETE_OR_SOURCE_CONFLICT' as const}},
 {...state(),trackedJournal:{...receipt,postedOriginalCogsMinor:'99'}},
 {...state(),trackedJournal:{...receipt,invoiceReceiptDigest:null}},
 {...state(),original:{cogsJournalId:randomUUID(),cogsDebitMinor:'100',
  cogsCreditMinor:'100',cogsSourceKind:'SALE_COGS_VERIFIED',
  cogsSourceId:invoice,cogsAuditCount:'1'}}
 ]){
  const p=inspect(v);assert.equal(p.status,'BLOCKED');
  assert.equal(p.originalBookedCogsMinor,null);assert.deepEqual(p.documents,[]);
  assert.equal(p.canPostJournal,false);
 }
});
test('GL05AF document/source mismatches are fail-closed, never hidden as zero cost',()=>{
 const bad=[{...state(),coverage:{...state().coverage!,partialDocuments:'3'}},
  {...state(),returns:returns.map((r,i)=>i===1?{...r,documentProven:false}:r)},
  {...state(),returns:returns.map((r,i)=>i===1?{...r,documentId:randomUUID()}:r)},
  {...state(),returns:returns.map((r,i)=>i===1?{...r,returnAt:'2026-12-01T10:00:01.000000Z'}:r)},
  {...state(),returns:returns.map((r,i)=>i===1?{...r,custodyEvidence:{...r.custodyEvidence!,serialRequired:true}}:r)},
  {...state(),returns:returns.map((r,i)=>i===1?{...r,evidenceId:returns[0].evidenceId}:r)},
  {...state(),returns:returns.map((r,i)=>i===1?{...r,id:returns[0].id}:r)},
  {...state(),returns:returns.map((r,i)=>i===1?{...r,kind:'REFUND'}:r)},
  {...state(),returns:returns.map((r,i)=>i===1?{...r,costMinor:'35'}:r)},
  {...state(),saleEvents:[{...sale,sourceProven:false}]},
  {...state(),returns:returns.map((r,i)=>i===1?{...r,sourceEvidence:[{kind:'INVENTED'}]}:r)},
  {...state(),partialPhysicalCoverage:{...state().partialPhysicalCoverage!,expectedRestockPieces:'4',observedRestockPieces:'4'}},
  {...state(),coverage:{...state().coverage!,refundRecords:'1'},documentCount:'2'},
  {...state(),saleEvents:[{...sale,assetAfter:'101'}]},
  {...state(),salesOverflow:true},
  {...state(),coverage:{...state().coverage!,undeliveredPartialLines:'1'}},
  {...state(),partialPhysicalCoverage:{...state().partialPhysicalCoverage!,verifiedPhysicalLineCount:'2'}}
 ];
 for(let i=0;i<bad.length;i++){
  const p=inspect(bad[i]);
  assert.equal(p.status,'BLOCKED','case '+i);
  assert.equal(p.provisionalRestoredCostMinor,null,'case '+i);
  assert.equal(p.documents.length,0,'case '+i);
  assert.ok(p.blockers.length>0,'case '+i);
 }
});
test('GL05AF missing/duplicate or modified allocation receipts are blocked',()=>{
 for(const x of [
  allocations.slice(1),
  [allocations[0],allocations[0],allocations[2]],
  allocations.map((a,i)=>i===1?{...a,remainingUnrestoredCostMinor:'32'}:a),
  allocations.map((a,i)=>i===1?{...a,returnedPieces:'2'}:a),
  allocations.map((a,i)=>i===1?{...a,originalSaleMovementId:randomUUID()}:a)
 ])assert.equal(inspect(state(),x).status,'BLOCKED');
});
test('GL05AF physical document count mismatch or witness missing blocks',()=>{
 assert.equal(inspect(state(),allocations,false).status,'BLOCKED');
 const x=state();x.partialPhysicalCoverage={...x.partialPhysicalCoverage!,orphanReturnMovements:'1'};
 assert.equal(inspect(x).status,'BLOCKED');
});
test('GL05AF not-applicable when no partial returns',()=>{
 const x=state();x.coverage={...x.coverage!,partialDocuments:'0'};
 x.returns=[];
 const p=inspect(x,[]);assert.equal(p.status,'NOT_APPLICABLE');
 assert.deepEqual(p.documents,[]);assert.equal(p.canPostJournal,false);
});
test('GL05AF isolated partial review never lifts existing blocked accounting admission',()=>{
 const r=assessReturnCogsSource(state());
 assert.equal(r.status,'BLOCKED');assert.equal(r.canPostJournal,false);
 assert.equal(r.partialDocumentCostReview.status,'PHYSICAL_COST_CANDIDATE_UNCERTIFIED');
 assert.equal(r.partialDocumentCostReview.canPostJournal,false);
 assert.equal(r.sourceCostMinor,null);assert.equal(r.originalBookedCogsMinor,null);
});
