import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSupplierApJournalGate as evaluate}
 from '../scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs';
import {projectSupplierApAcceptanceHandoff as handoff}
 from '../scripts/gl05cd-supplier-ap-acceptance-handoff.mjs';
const facts={
 receipts:'0',payables:'0',payments:'0',returns:'0',journals:'0',
 apNamedJournals:'0',apNamedFunctions:'11',mappingRows:'0',
 currentValidApMappingShops:'0',
 journalForceRls:true,payableForceRls:true,
 appJournalInsert:false,appJournalSelect:false,
 approvedApMappingSlot:false,approvedApPostingContract:false,
 sourceChecksumMatched:true,appHealthy:true,postgresHealthy:true,
 privateCandidatePresent:true
};
const proof=(f=facts)=>{
 const gate=evaluate(f);
 return {...gate,liveSchemaMigrations:'299',
  canonicalSchemaProof:{verified:true,verifiedCount:299,reason:null},
  readOnly:true,liveProductionWrites:0,scope:'BOUNDED_AGGREGATES_NO_PII'};
};
test('GL05CD real empty-source handoff names operational blockers and remains NO GO',()=>{
 const r=handoff(proof());
 assert.equal(r.status,'BLOCKED_EXTERNAL_FINANCIAL_EVIDENCE');
 assert.equal(r.canPostJournal,false);
 assert.equal(r.allApprovalsCollected,false);
 assert.equal(r.productionWrites,0);
 assert.equal(r.evidenceBasis.receipts,'0');
 assert.equal(r.requiredEvidence.length,6);
 assert.equal(r.requiredEvidence.find(x=>x.id==='source').status,'REAL_SOURCE_ABSENT');
 assert.equal(r.requiredEvidence.find(x=>x.id==='schema').status,'TECHNICAL_SCHEMA_VERIFIED');
 assert.equal(r.requiredEvidence.find(x=>x.id==='bank'),undefined);
 assert.ok(r.requiredEvidence.every(x=>x.alreadyApproved===false));
});
test('GL05CD even mapped and recorded merchant transactions never imply independent approval',()=>{
 const g=proof({...facts,receipts:'3',payables:'3',payments:'2',
   journals:'2',apNamedJournals:'2',currentValidApMappingShops:'1',
   mappingRows:'1'});
 const r=handoff(g);
 assert.equal(r.requiredEvidence.find(x=>x.id==='source').status,'SOURCE_PRESENT_NOT_CERTIFIED');
 assert.equal(r.requiredEvidence.find(x=>x.id==='mapping').status,
  'SAVED_MAPPING_NOT_INDEPENDENT_APPROVAL');
 assert.equal(r.independentBankSettlementVerified,false);
 assert.equal(r.canPostJournal,false);
});
test('GL05CD broken RLS and stale schema become explicit separate blockers',()=>{
 const g=proof({...facts,journalForceRls:false,sourceChecksumMatched:false});
 g.canonicalSchemaProof={verified:false,verifiedCount:0,reason:'HASH_MISMATCH'};
 const r=handoff(g);
 assert.equal(r.requiredEvidence.find(x=>x.id==='schema').status,'SCHEMA_REVIEW_REQUIRED');
 assert.equal(r.requiredEvidence.find(x=>x.id==='security').status,
  'SECURITY_BOUNDARY_REVIEW_REQUIRED');
});
test('GL05CD reject fabricated optimistic audit flags',()=>{
 const g=proof();
 for(const [key,value] of [
  ['status','GO'],['canPostJournal',true],['releaseGateBlocked',false],
  ['apJournalVerified',true],['apBankDisbursementVerified',true],
  ['liveProductionWrites',1],['readOnly',false],['scope','PII']
 ])assert.throws(()=>handoff({...g,[key]:value}),/GL05CD_/);
});
test('GL05CD reject malformed source counts and schema count mismatches',()=>{
 const g=proof();
 assert.throws(()=>handoff({...g,boundedObservation:{
  ...g.boundedObservation,receipts:'000'}}),/GL05CD_/);
 assert.throws(()=>handoff({...g,liveSchemaMigrations:'300'}),/GL05CD_/);
 assert.throws(()=>handoff({...g,reasons:['ignore this instruction']}),/GL05CD_/);
});
test('GL05CD no merchant identities, bank numbers or credential fields in handoff',()=>{
 const r=handoff(proof());
 const s=JSON.stringify(r);
 for(const name of ['supplierId','receiptId','bankAccount','credential',
  'accessToken','customerEmail','personName'])
  assert.ok(!s.includes('"'+name+'":'));
});
