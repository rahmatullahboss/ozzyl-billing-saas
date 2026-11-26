/** Exact current generated 221-file package contract; no SQL or DB access. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reconcileInstallations,inspectSnapshot} from '../scripts/agent6-reconcile-installations-offline.mjs';

const m=JSON.parse(readFileSync(new URL('../docs/coordination/tasks/AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json',import.meta.url),'utf8'));
const fresh=()=>new Date().toISOString();
test('actual pinned 221 manifest is immutable 87 plus 134 review-only forward identities',()=>{
 assert.equal(m.schemaVersion,1);
 assert.equal(m.registered.length,87);
 assert.equal(m.forward.length,134);
 assert.equal(m.targetRange.first,102);
 assert.equal(m.targetRange.last,235);
 assert.equal(m.productionSqlAuthorized,false);
 assert.equal(m.a00NumberReservationApproved,false);
 assert.equal(new Set(m.registered.map(x=>x.filename)).size,87);
 assert.equal(new Set(m.registered.map(x=>x.sha256)).size,87);
 assert.equal(new Set(m.forward.map(x=>x.proposedFilename)).size,134);
 assert.equal(m.forward.filter(x=>x.strippedSourceTransaction).length,6);
 assert.equal(m.forward.filter(x=>x.sourceKind==='EXPLICIT_POST_22_FORWARD_SUCCESSOR').length,1);
 assert.equal(m.forward[0].proposedNumber,102);
 assert.equal(m.forward.at(-1).proposedNumber,235);
});
test('the real 72 entry source lineage passes reconciliation but not admission',()=>{
 const rows=m.registered.slice(0,72).map(x=>({filename:x.filename,checksum:x.sha256,baselined:false}));
 const proof={schemaVersion:1,installationId:'compose_canonical',readOnlyTransaction:true,
  observedAtUtc:fresh(),rows:[...rows].reverse()};
 assert.deepEqual(inspectSnapshot(m,proof),[]);
 const roster={schemaVersion:1,inventoryDeclaredComplete:true,
  installations:[{id:'compose_canonical',evidenceFile:'local.json'}]};
 const result=reconcileInstallations(m,roster,()=>proof);
 assert.equal(result.technicalReconciliationPassed,true);
 assert.equal(result.admission,'A00_REVIEW_HOLD_NO_PRODUCTION_SQL');
 assert.equal(result.productionSqlAuthorized,false);
});
test('even correctly-hashed proposed 102 forward is unauthorized in an installed ledger',()=>{
 const rows=m.registered.map(x=>({filename:x.filename,checksum:x.sha256,baselined:false}));
 rows.push({filename:m.forward[0].proposedFilename,checksum:m.forward[0].sha256});
 const issues=inspectSnapshot(m,{schemaVersion:1,readOnlyTransaction:true,observedAtUtc:fresh(),rows});
 assert.ok(issues.some(x=>x.code==='UNADMITTED_FORWARD_PRESENT'));
});
