/** Finance-corrected proposal only; no database and no production admission. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {reconcileInstallations,inspectSnapshot} from '../scripts/agent6-reconcile-installations-offline.mjs';

const old=JSON.parse(readFileSync(new URL('../docs/coordination/tasks/AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json',import.meta.url)));
const cur=JSON.parse(readFileSync(new URL('../docs/coordination/tasks/AGENT6-FINANCE-CORRECTED-FORWARD-MANIFEST-20261126.json',import.meta.url)));
const sql=readFileSync(new URL('../sql/candidates/agent6_g16_manual_partial_refund_select_successor_UNNUMBERED.sql',import.meta.url));
const last=cur.forward.at(-1);
const digest=x=>createHash('sha256').update(x).digest('hex');
const rows=n=>cur.registered.slice(0,n).map(x=>({filename:x.filename,checksum:x.sha256,baselined:false}));
const snapshot=(r,installationId='billing_compose')=>({schemaVersion:1,installationId,observedAtUtc:new Date().toISOString(),readOnlyTransaction:true,rows:r});
test('222 preserves all registered and 134 previous proposal checksums in order',()=>{
 assert.equal(cur.registeredCount,87);
 assert.deepEqual(cur.registered,old.registered);
 assert.deepEqual(cur.forward.slice(0,134),old.forward);
 assert.equal(cur.forward.length,135);
 assert.equal(cur.targetRange.first,102);
 assert.equal(cur.targetRange.last,236);
 assert.equal(cur.forward.every((x,i)=>x.proposedNumber===102+i&&x.forwardOrder===i+1),true);
 assert.equal(cur.productionSqlAuthorized,false);
 assert.equal(cur.a00NumberReservationApproved,false);
 assert.equal(cur.decision,'ADMISSION_HOLD');
});
test('236 exact source is pinned, sole append, no nested transaction, role/money/custody guards retained',()=>{
 assert.equal(last.proposedNumber,236);
 assert.equal(last.order,222);
 assert.equal(last.proposedFilename,'236_agent6_forward_agent6_g16_manual_partial_refund_select_successor.sql');
 assert.equal(last.sha256,digest(sql));
 assert.equal(last.sourceSha256,digest(sql));
 assert.equal(last.strippedSourceTransaction,false);
 assert.equal(last.sourceKind,'AGENT3_REVIEW_REQUIRED_MANUAL_REFUND_SUCCESSOR');
 assert.match(sql.toString(),/f\.amount_minor=r\.refund_minor/);
 assert.match(sql.toString(),/SERIAL_PARTIAL_MIXED_PARTITION_INVALID/);
 assert.match(sql.toString(),/v_damaged_ids/);
 assert.match(sql.toString(),/G16_PARTIAL_RETURN_REFUND_INVALID/);
 assert.match(sql.toString(),/session_user<>'ozzyl_app'/);
 assert.match(sql.toString(),/G16_PARTIAL_RETURN_SHIFT_INVALID/);
 assert.match(sql.toString(),/G16_PARTIAL_RETURN_CONSERVATION_INVALID/);
 assert.doesNotMatch(sql.toString(),/^BEGIN;\s*$/m);
 assert.doesNotMatch(sql.toString(),/^COMMIT;\s*$/m);
});
test('222 offline lineage validation stays REVIEW_HOLD even for a valid complete synthetic roster',()=>{
 const roster={schemaVersion:1,inventoryDeclaredComplete:true,
  installations:[{id:'billing_compose',evidenceFile:'local.json'}]};
 const report=reconcileInstallations(cur,roster,()=>snapshot(rows(72)));
 assert.equal(report.technicalReconciliationPassed,true);
 assert.equal(report.proposedForward,135);
 assert.equal(report.proposedTotal,222);
 assert.equal(report.productionSqlAuthorized,false);
 assert.equal(report.admission,'A00_REVIEW_HOLD_NO_PRODUCTION_SQL');
});
test('unadmitted proposed 236 or unreported installations fail closed',()=>{
 const installed=[...rows(87),{filename:last.proposedFilename,checksum:last.sha256}];
 assert.ok(inspectSnapshot(cur,snapshot(installed)).some(x=>x.code==='UNADMITTED_FORWARD_PRESENT'));
 const outcome=reconcileInstallations(cur,{schemaVersion:1,inventoryDeclaredComplete:false,installations:[]},()=>null);
 assert.equal(outcome.technicalReconciliationPassed,false);
 assert.ok(outcome.issues.some(x=>x.code==='INSTALLATION_CENSUS_NOT_ATTESTED'));
});
