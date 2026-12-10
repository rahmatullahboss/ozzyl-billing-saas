import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSupplierApJournalGate as evaluate}
 from '../scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs';

const empty={
 receipts:'0',payables:'0',payments:'0',returns:'0',journals:'0',
 apNamedJournals:'0',apNamedFunctions:'0',mappingRows:'0',currentValidApMappingShops:'0',
 journalForceRls:true,payableForceRls:true,
 appJournalInsert:false,appJournalSelect:false,
 approvedApMappingSlot:false,approvedApPostingContract:false,
 sourceChecksumMatched:true,appHealthy:true,postgresHealthy:true
};
test('GL05AW: no AP mapping/source ledger is an explicit NO-GO, not zero equals reconciled',()=>{
 const r=evaluate(empty);
 assert.equal(r.status,'NO_GO');
 assert.equal(r.releaseGateBlocked,true);
 assert.equal(r.apJournalVerified,false);
 assert.equal(r.canPostJournal,false);
 assert.deepEqual(r.boundedObservation,{
  receipts:'0',payables:'0',recordedPayments:'0',returns:'0',
  allJournals:'0',apNamedJournals:'0',apNamedFunctions:'0',
  mappingRevisionsWithApSlot:'0',currentValidApMappingShops:'0'
 });
 assert.ok(r.reasons.includes('NO_LIVE_VALID_SUPPLIER_AP_LIABILITY_MAPPING'));
 assert.ok(r.reasons.includes('NO_APPROVED_SUPPLIER_AP_LIABILITY_MAPPING'));
 assert.ok(r.reasons.includes('NO_SOURCE_LOCKED_AP_POSTING_CONTRACT'));
 assert.ok(r.reasons.includes('NO_RECORDED_AP_SOURCE_FOR_REAL_RECONCILIATION'));
});
test('GL05AW: synthetic AP, apparent journal, and named function cannot imply certified GL',()=>{
 const r=evaluate({...empty,receipts:'1',payables:'1',payments:'1',returns:'1',
  journals:'1',apNamedJournals:'1',apNamedFunctions:'1',mappingRows:'1',currentValidApMappingShops:'1',
  approvedApMappingSlot:true,approvedApPostingContract:true});
 assert.equal(r.status,'NO_GO');
 assert.equal(r.apJournalVerified,false);
 assert.equal(r.apBankDisbursementVerified,false);
 assert.ok(r.reasons.includes('AP_LIKE_JOURNAL_REQUIRES_INDEPENDENT_PROVENANCE'));
 assert.ok(r.reasons.includes('AP_NAMED_FUNCTION_REQUIRES_INDEPENDENT_REVIEW'));
 assert.ok(r.reasons.includes('AP_JOURNAL_RECEIPT_AND_BANK_PAYOUT_NOT_INDEPENDENTLY_ATTESTED'));
});
test('GL05BI: private SQL299 functions are not production posting or bank attestation',()=>{
 const r=evaluate({...empty,privateCandidatePresent:true,approvedApMappingSlot:true,
  receipts:'0',payables:'0',apNamedFunctions:'11'});
 assert.equal(r.status,'NO_GO');
 assert.equal(r.apJournalVerified,false);
 assert.equal(r.apBankDisbursementVerified,false);
 assert.equal(r.canPostJournal,false);
 assert.ok(r.reasons.includes('PRIVATE_ENGINE_INSTALLED_NO_APP_POSTING_ADMISSION'));
 assert.ok(r.reasons.includes('NO_RECORDED_AP_SOURCE_FOR_REAL_RECONCILIATION'));
});
test('GL05AW: generic app grant or broken FORCE RLS cannot pass safety proof',()=>{
 for(const change of [
  {journalForceRls:false},{payableForceRls:false},
  {appJournalInsert:true},{appJournalSelect:true}
 ]){
  const r=evaluate({...empty,...change});
  assert.ok(r.reasons.includes('GL_OR_AP_ROLE_BOUNDARY_UNSAFE'));
  assert.equal(r.canPostJournal,false);
 }
});
test('GL05AW: unhealthy runtime and schema drift always block positive inference',()=>{
 for(const change of [{appHealthy:false},{postgresHealthy:false},{sourceChecksumMatched:false}]){
  const r=evaluate({...empty,...change});
  assert.equal(r.status,'NO_GO');
  assert.equal(r.releaseGateBlocked,true);
  assert.ok(r.reasons.some(x=>x==='UNHEALTHY_RUNTIME'||x==='SOURCE_OR_SCHEMA_VERSION_NOT_ADMITTED'));
 }
});
test('GL05AW: bounded evidence overflow is surfaced, not silently truncated',()=>{
 const r=evaluate({...empty,receipts:'101',payables:'101',
  payments:'1001',returns:'1001',journals:'10001',apNamedJournals:'10001'});
 assert.ok(r.reasons.includes('BOUNDED_SOURCE_AUDIT_OVERFLOW'));
 assert.equal(r.apInventorySourceCovered,false);
 assert.equal(r.status,'NO_GO');
});
test('GL05AW: invalid/fabricated counts and booleans fail closed',()=>{
 for(const change of [
  {payables:'-1'},{payables:'01'},{journals:'10002'},
  {receipts:'nan'},{returns:0},{appJournalInsert:'false'},
  {sourceChecksumMatched:null},{currentValidApMappingShops:'not-valid'}
 ]){
  assert.throws(()=>evaluate({...empty,...change}),/GL05AW_/);
 }
});

test('GL05BL: historic AP mapping row cannot impersonate a valid latest mapping',()=>{
 const r=evaluate({...empty,mappingRows:'1',currentValidApMappingShops:'0'});
 assert.equal(r.status,'NO_GO');
 assert.equal(r.boundedObservation.mappingRevisionsWithApSlot,'1');
 assert.equal(r.boundedObservation.currentValidApMappingShops,'0');
 assert.ok(r.reasons.includes('NO_LIVE_VALID_SUPPLIER_AP_LIABILITY_MAPPING'));
 assert.ok(r.reasons.includes('NO_APPROVED_SUPPLIER_AP_LIABILITY_MAPPING'));
});
test('GL05BL: valid latest mapping still cannot certify approval or bank',()=>{
 const r=evaluate({...empty,mappingRows:'4',currentValidApMappingShops:'1'});
 assert.equal(r.status,'NO_GO');
 assert.ok(r.reasons.includes('CONFIGURED_MAPPING_IS_NOT_ACCOUNTING_APPROVAL'));
 assert.ok(r.reasons.includes('NO_APPROVED_SUPPLIER_AP_LIABILITY_MAPPING'));
 assert.equal(r.apJournalVerified,false);
 assert.equal(r.apBankDisbursementVerified,false);
 assert.equal(r.canPostJournal,false);
});
