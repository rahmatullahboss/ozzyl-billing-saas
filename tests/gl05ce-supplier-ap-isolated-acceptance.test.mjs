import test from 'node:test';
import assert from 'node:assert/strict';
import {validateIsolatedStageOutput,validateLiveHandoff,checkSnapshotUnchanged,
 isolatedStageConfig,expectedCanonicalMigrationCount}
 from '../scripts/gl05ce-supplier-ap-isolated-acceptance.mjs';

const stage=isolatedStageConfig('CASH_POSTING_ISOLATED');
const handoff={
 mode:'SUPPLIER_AP_INDEPENDENT_HANDOFF_NON_APPROVAL',
 status:'BLOCKED_EXTERNAL_FINANCIAL_EVIDENCE',
 readOnly:true,productionWrites:0,canPostJournal:false,
 allApprovalsCollected:false,independentBankSettlementVerified:false,
 evidenceBasis:{checksumVerified:true,schemaMigrations:String(expectedCanonicalMigrationCount),receipts:'0',
  payables:'0',recordedPayments:'0',currentValidApMappingShops:'0'},
 requiredEvidence:['schema','source','mapping','journal','settlement','security']
  .map(id=>({id,status:'UNVERIFIED',alreadyApproved:false}))
};
test('GL05CE exact isolated fixture proofs yield technical QA only',()=>{
 const p=validateIsolatedStageOutput(stage,0,stage.required.join('\n'));
 assert.equal(p.status,'ISOLATED_PG18_PASS');
 assert.equal(p.canonicalMigrations,String(expectedCanonicalMigrationCount));
});
test('GL05CE missing fixture proof or nonzero exit prevents QA acceptance',()=>{
 assert.throws(()=>validateIsolatedStageOutput(stage,0,stage.required[0]),
  /GL05CE_MISSING_TEST_PROOF/);
 assert.throws(()=>validateIsolatedStageOutput(stage,2,stage.required.join('\n')),
  /GL05CE_ISOLATED_STAGE_FAILED/);
 assert.throws(()=>validateIsolatedStageOutput({...stage,id:'FABRICATED'},0,
  stage.required.join('\n')), /GL05CE_UNKNOWN_STAGE/);
 assert.throws(()=>validateIsolatedStageOutput({...stage,required:[stage.required[0]]},0,
  stage.required.join('\n')), /GL05CE_STAGE_DEFINITION_MISMATCH/);
});
test('GL05CE live acceptance is always externally blocked, not posting-approved',()=>{
 const r=validateLiveHandoff(handoff);
 assert.equal(r.canPostJournal,false);
 assert.equal(r.readOnly,true);
 assert.equal(r.productionWrites,0);
 assert.equal(r.evidenceCategories.length,6);
});
test('GL05CE reject fabricated independent approvals, source and schema proof',()=>{
 for(const change of [
  {status:'GO'},{productionWrites:1},{canPostJournal:true},
  {allApprovalsCollected:true},{independentBankSettlementVerified:true},
  {evidenceBasis:{...handoff.evidenceBasis,checksumVerified:false}},
  {evidenceBasis:{...handoff.evidenceBasis,schemaMigrations:String(expectedCanonicalMigrationCount+1)}},
  {evidenceBasis:{...handoff.evidenceBasis,schemaMigrations:'285'}},
  {evidenceBasis:{...handoff.evidenceBasis,schemaMigrations:'bad'}},
  {evidenceBasis:{...handoff.evidenceBasis,schemaMigrations:'0300'}},
  {requiredEvidence:handoff.requiredEvidence.slice(1)},
  {requiredEvidence:handoff.requiredEvidence.map(x=>({...x,alreadyApproved:true}))}
 ]){
  assert.throws(()=>validateLiveHandoff({...handoff,...change}));
 }
});
test('GL05CE runtime drift aborts certification',()=>{
 const s={appId:'a',appImage:'live',appSource:'b',dbId:'c',dbImage:'pg'};
 assert.equal(checkSnapshotUnchanged(s,{...s}),true);
 for(const change of [{appId:'x'},{appImage:'unapproved'},{dbId:'other'}])
  assert.throws(()=>checkSnapshotUnchanged(s,{...s,...change}),
   /GL05CE_PRODUCTION_RUNTIME_DRIFT/);
});
