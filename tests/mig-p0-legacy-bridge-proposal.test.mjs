import assert from 'node:assert/strict';
import test from 'node:test';
import {legacyBridgeProposal} from '../scripts/mig-p0-legacy-bridge-proposal.mjs';
import {inspectAdmission} from '../scripts/mig-p0-candidate-admission.mjs';
const plan=legacyBridgeProposal(),r=inspectAdmission();
test('preserve exact 78 historical identities and append only nine missing SQL byte copies',()=>{
 assert.equal(plan.prefix.length,72);
 assert.equal(plan.legacy.length,6);
 assert.equal(plan.forward.length,9);
 assert.equal(plan.sequence.length,87);
 assert.deepEqual(plan.sequence.slice(0,78),[...plan.prefix,...plan.legacy]);
 assert.deepEqual(plan.sequence.map(x=>x.sha256).sort(),r.registered.map(x=>x.sha256).sort());
 assert.ok(plan.forward.every(x=>x.filename.includes('_qa_bridge_')&&!x.admitted));
});
test('historical lineage remains distinct; no renamed ledger rows or canonical registration',()=>{
 assert.ok(plan.legacy.every(x=>x.filename!==x.equivalentCanonical));
 assert.equal(new Set(plan.sequence.map(x=>x.filename.slice(0,3))).size,87);
 assert.equal(plan.decision,'HOLD');
 assert.match(plan.scope,/NOT production allocations/);
});
