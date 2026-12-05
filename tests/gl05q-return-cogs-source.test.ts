import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessReturnCogsSource,type SaleProof,type ReturnProof,type ReturnSource} from '../src/retail/gl-return-cogs-source.js';
const invoiceId=randomUUID(),line=randomUUID(),product=randomUUID(),saleId=randomUUID();
const sale:SaleProof={id:saleId,invoiceLineId:line,productId:product,
 deltaPieces:'-2',beforePieces:'10',afterPieces:'8',
 costMinor:'80',assetBefore:'300',assetAfter:'220',
 unknownBefore:'0',unknownAfter:'0',sourceProven:true,
 evidenceId:randomUUID(),sourceEvidence:[{kind:'APPROVED_OPENING',referenceId:randomUUID(),sourceVersion:'2020-05-01'}]};
const ret=(qty='1',cost='40',documentId=randomUUID()):ReturnProof=>({
 id:randomUUID(),invoiceLineId:line,productId:product,kind:'REFUND',
 deltaPieces:qty,beforePieces:'8',afterPieces:String(8+Number(qty)),
 originSaleId:saleId,documentId,documentProven:true,
 costMinor:cost,assetBefore:'220',assetAfter:String(220+Number(cost)),
 unknownBefore:'0',unknownAfter:'0',sourceProven:true,
 evidenceId:randomUUID(),sourceEvidence:sale.sourceEvidence
});
const stored={cogsJournalId:randomUUID(),cogsDebitMinor:'80',cogsCreditMinor:'80',
 cogsAuditCount:'1',cogsSourceKind:'SALE_COGS_VERIFIED',cogsSourceId:invoiceId};
const state=(returns:ReturnProof[]= [ret()]):ReturnSource=>({
 invoiceId,invoiceFound:true,documentCount:String(returns.length),
 saleEvents:[sale],returns,original:stored,salesOverflow:false,returnsOverflow:false
});
test('GL05Q full original sale and one physical return can show candidate only',()=>{
 const x=assessReturnCogsSource(state());
 assert.equal(x.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(x.sourceCostMinor,'40');
 assert.equal(x.originalBookedCogsMinor,'80');
 assert.equal(x.postedReversalJournal,false);
 assert.equal(x.canPostJournal,false);
 assert.equal(x.inventoryAssetBalanceReconciled,false);
 assert.equal(x.journalReceiptDigestReplayed,false);
});
test('GL05Q partial returns: cumulative original quantity and rounded cost bounded',()=>{
 const x=assessReturnCogsSource(state([ret('1','40'),ret('1','40')]));
 assert.equal(x.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(x.sourceCostMinor,'80');
 const over=assessReturnCogsSource(state([ret('1','40'),ret('1','40'),ret('1','40')]));
 assert.equal(over.status,'BLOCKED');
 assert.ok(over.blockers.includes('RETURN_CUMULATIVE_COST_OVER_CEILING'));
 assert.equal(over.sourceCostMinor,null);
});
test('GL05Q tampered cost, missing original link/source/doc/audit fail closed',()=>{
 const bad=[
 state([{...ret(),originSaleId:null}]),
 state([{...ret(),costMinor:'41',assetAfter:'261'}]),
 state([{...ret(),sourceProven:false}]),
 state([{...ret(),documentProven:false}]),
 {...state(),original:{...stored,cogsAuditCount:'0'}},
 {...state(),salesOverflow:true},
 {...state(),documentCount:'2'},
 {...state(),saleEvents:[{...sale,sourceProven:false}]},
 {...state(),returns:[]}
 ];
 for(const v of bad){
  const x=assessReturnCogsSource(v);
  assert.equal(x.status,'BLOCKED');
  assert.equal(x.sourceCostMinor,null);
  assert.equal(x.canPostJournal,false);
 }
});
test('GL05Q known missing return source is NOT zero-cost reversal',()=>{
 const x=assessReturnCogsSource({...state([]),documentCount:'1'});
 assert.equal(x.status,'BLOCKED');
 assert.equal(x.sourceCostMinor,null);
 assert.ok(x.blockers.includes('NO_PHYSICAL_RETURN_SOURCE'));
});

test('GL05Q duplicated stock movement or cost evidence never doubles a reversal candidate',()=>{
 const first=ret();
 const repeatedMovement={...first,documentId:randomUUID()};
 const repeatedEvidence={...ret(),evidenceId:first.evidenceId};
 for(const second of [repeatedMovement,repeatedEvidence]){
  const result=assessReturnCogsSource(state([first,second]));
  assert.equal(result.status,'BLOCKED');
  assert.ok(result.blockers.includes('RETURN_SOURCE_EVIDENCE_DUPLICATED'));
  assert.equal(result.sourceCostMinor,null);
  assert.equal(result.canPostJournal,false);
 }
});
