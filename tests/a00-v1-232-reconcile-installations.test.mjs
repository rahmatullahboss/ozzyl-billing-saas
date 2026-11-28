import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {validate232Proposal,reconcile232} from '../scripts/a00-v1-232-reconcile-installations-offline.mjs';
const root=resolve(new URL('..',import.meta.url).pathname);
const d='docs/coordination/tasks/';
const file=name=>JSON.parse(readFileSync(join(root,d,name),'utf8'));
const packet=file('A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json');
const prefix=file('A00-G11-G16-231-REVIEW-MANIFEST-20261127.json');
const roster=file('A00-BILLING-OWNER-ATTESTED-ESTATE-ROSTER-20261129.json');
const observed=file(roster.installations[0].evidenceFile);
const source=p=>readFileSync(join(root,p));
const load=()=>observed;
const now=Date.parse(observed.observedAtUtc)+1000;
test('full 232 ordered proposal preserves 87 historical and all 144 earlier review-only identities',()=>{
 assert.deepEqual(validate232Proposal(packet,prefix,source),[]);
 assert.equal(packet.forward[144].proposedNumber,246);
 assert.equal(packet.forward[144].admission,'A00_G11_OWNER_AND_INDEPENDENT_REVIEW_NOT_ADMITTED');
});
test('owner-attested 72-row live lineage matches proposed 232 but never authorizes unreviewed SQL',()=>{
 const result=reconcile232(packet,prefix,roster,load,source,now);
 assert.equal(result.technicalReconciliationPassed,true);
 assert.deepEqual(result.issues,[]);
 assert.equal(result.installations[0].installedRows,72);
 assert.equal(result.proposedTotal,232);
 assert.equal(result.proposedForward,145);
 assert.equal(result.productionSqlAuthorized,false);
 assert.equal(result.admission,'A00_G11_246_OWNER_AND_INDEPENDENT_REVIEW_HOLD');
});
test('tamper of 246 staged hash, new SQL path, admission and historical prefix fails closed',()=>{
 for(const change of [
  p=>{p.forward[144].sha256='0'.repeat(64)},
  p=>{p.forward[144].gitBlob='1'.repeat(40)},
  p=>{p.forward[144].sourcePath=p.forward[0].sourcePath},
  p=>{p.forward[144].admission='ADMITTED'},
  p=>{p.registered[0].sha256='f'.repeat(64)},
  p=>{p.forward[0].sha256='f'.repeat(64)}
 ]) {
  const changed=structuredClone(packet);
  change(changed);
  assert.ok(validate232Proposal(changed,prefix,source).length>0,'adversarial drift accepted');
 }
});
test('unattested or uninspected additional installation cannot inherit canonical authorization',()=>{
 for(const change of [
  r=>{r.inventoryDeclaredComplete=false},
  r=>{r.allInstallationsInspected=false},
  r=>{r.installations.push({id:'other_host',evidenceFile:'not-present.json'})}
 ]) {
  const changed=structuredClone(roster);
  change(changed);
  const result=reconcile232(packet,prefix,changed,load,source,now);
  assert.equal(result.technicalReconciliationPassed,false);
  assert.equal(result.productionSqlAuthorized,false);
 }
});
