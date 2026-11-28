import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {parseRawLiveRows,reconcileLiveRaw} from '../scripts/a00-v1-live-canonical-ledger-readonly.mjs';

const root=resolve(new URL('..',import.meta.url).pathname);
const docs=join(root,'docs/coordination/tasks');
const manifest=JSON.parse(readFileSync(join(docs,'A00-G11-G16-231-REVIEW-MANIFEST-20261127.json')));
const historical=JSON.parse(readFileSync(join(docs,'AGENT6-RAW-CANONICAL-LEDGER-OWNER-REQUIRED.json')));
const readSource=p=>readFileSync(join(root,p));
const original=historical.rows.map(r=>({...r})).sort((a,b)=>a.filename.localeCompare(b.filename));
const line=r=>'ozzyl_billing\t'+r.filename+'\t'+r.checksum;
const output=original.map(line).join('\n')+'\n';

test('parse read-only actual Billing raw migration query and reject fake database or rows',()=>{
 assert.deepEqual(parseRawLiveRows(output),original.map(r=>({filename:r.filename,checksum:r.checksum})));
 for(const invalid of [
  output.replace('ozzyl_billing','fake_billing'),
  output+line(original[0])+'\n',
  output+'ozzyl_billing\t999_malicious.sql\t'+'a'.repeat(32)+'\n',
  'BEGIN\n'+output
 ]){
  assert.throws(()=>parseRawLiveRows(invalid));
 }
});
test('canonical read-only raw evidence matches previous pinned 72 and does not claim deployment authorization',()=>{
 const rows=parseRawLiveRows(output);
 const r=reconcileLiveRaw(rows,historical,manifest,Date.parse('2026-11-27T18:00:00Z'),readSource);
 assert.equal(r.status,'LOCAL_CANONICAL_LINEAGE_MATCH',JSON.stringify(r.blockers));
 assert.equal(r.observedRawRows,72);
 assert.equal(r.registeredHistoricalCount,87);
 assert.equal(r.reviewOnlyProposals,144);
 assert.equal(r.exactHistoricalSnapshotMatch,true);
 assert.equal(r.sourceProposalsIntact,true);
 assert.equal(r.liveRawSha256,r.previousPinnedRawSha256);
 assert.equal(r.allInstallationsAttested,false);
 assert.equal(r.allInstallationsInspected,false);
 assert.equal(r.productionSqlAuthorized,false);
 assert.equal(r.ownerAndDeviceReleaseAccepted,false);
 assert.equal(r.localCanonicalVerified,true);
 assert.deepEqual(r.blockers,[],'Local checksum blockers are distinct from release gating');
 assert.equal(r.productionDeploymentAuthorized,false);
 assert.equal(r.releaseReady,false);
 assert.deepEqual(r.releaseGateBlockers,[
  'INSTALLATION_CENSUS_NOT_ATTESTED',
  'NOT_ALL_INSTALLATIONS_INSPECTED',
  'PROPOSED_144_MIGRATIONS_NOT_ADMITTED',
  'INDEPENDENT_V1_FINAL_CERTIFICATION_MISSING',
  'ANDROID_MERCHANT_HARDWARE_ACCEPTANCE_MISSING',
  'PRODUCTION_DEPLOYMENT_AUTHORIZATION_MISSING'
 ]);
});
test('owner-attested single production scope clears census blockers only while live raw checksums agree',()=>{
 const roster=JSON.parse(readFileSync(join(docs,'A00-BILLING-OWNER-ATTESTED-ESTATE-ROSTER-20261129.json')));
 const rows=parseRawLiveRows(output),now=Date.parse(roster.preparedAtUtc)+60000;
 const r=reconcileLiveRaw(rows,historical,manifest,now,readSource,roster);
 assert.equal(r.allInstallationsAttested,true);
 assert.equal(r.allInstallationsInspected,true);
 assert.equal(r.releaseGateBlockers.includes('INSTALLATION_CENSUS_NOT_ATTESTED'),false);
 assert.equal(r.releaseGateBlockers.includes('NOT_ALL_INSTALLATIONS_INSPECTED'),false);
 assert.equal(r.releaseGateBlockers.includes('PROPOSED_144_MIGRATIONS_NOT_ADMITTED'),true);
 assert.equal(r.productionSqlAuthorized,false);
 assert.equal(r.releaseReady,false);
 const drift=rows.map(x=>({...x}));drift[0].checksum='0'.repeat(64);
 assert.equal(reconcileLiveRaw(drift,historical,manifest,now,readSource,roster).allInstallationsInspected,false);
 const extra=structuredClone(roster);extra.installations.push({id:'another_host'});
 assert.equal(reconcileLiveRaw(rows,historical,manifest,now,readSource,extra).allInstallationsInspected,false);
});
test('latest 232 read-only lineage reflects attested single installation without allowing 246 SQL',()=>{
 const packet=JSON.parse(readFileSync(join(docs,'A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json')));
 const roster=JSON.parse(readFileSync(join(docs,'A00-BILLING-OWNER-ATTESTED-ESTATE-ROSTER-20261129.json')));
 const result=reconcileLiveRaw(parseRawLiveRows(output),historical,packet,Date.parse('2026-11-28T19:05:00Z'),readSource,roster,manifest);
 assert.equal(result.localCanonicalVerified,true);
 assert.equal(result.allInstallationsAttested,true);
 assert.equal(result.allInstallationsInspected,true);
 assert.equal(result.reviewOnlyProposals,145);
 assert.equal(result.productionSqlAuthorized,false);
 assert.deepEqual(result.releaseGateBlockers,[
   'PROPOSED_145_MIGRATIONS_NOT_ADMITTED',
   'INDEPENDENT_V1_FINAL_CERTIFICATION_MISSING',
   'ANDROID_MERCHANT_HARDWARE_ACCEPTANCE_MISSING',
   'QUALIFIED_EXACT_SHA_RELEASE_SIGNOFF_PENDING'
 ]);
 const tampered=structuredClone(packet);
 tampered.forward[144].sha256='0'.repeat(64);
 const declined=reconcileLiveRaw(parseRawLiveRows(output),historical,tampered,Date.parse('2026-11-28T19:05:00Z'),readSource,roster,manifest);
 assert.equal(declined.localCanonicalVerified,false);
 assert.equal(declined.allInstallationsInspected,false);
 assert.equal(declined.productionSqlAuthorized,false);
});
test('drift in one real installed checksum must fail closed, not infer a valid source',()=>{
 const drift=original.map(r=>({...r}));
 drift[0].checksum='0'.repeat(64);
 const result=reconcileLiveRaw(drift,historical,manifest,Date.parse('2026-11-27T18:00:00Z'),readSource);
 assert.equal(result.status,'HOLD');
 assert.equal(result.exactHistoricalSnapshotMatch,false);
 assert.ok(result.blockers.includes('HISTORICAL_CHECKSUM_DRIFT'));
 assert.ok(result.blockers.includes('CANONICAL_LIVE_VS_PINNED_RAW_HISTORY_DRIFT'));
 assert.equal(result.productionSqlAuthorized,false);
});
test('unadmitted proposed 102 migration appearing in live ledger fails closed',()=>{
 const injected=manifest.forward[0];
 const unadmitted=[...original,{filename:injected.proposedFilename,checksum:injected.sourceSha256}];
 const result=reconcileLiveRaw(unadmitted,historical,manifest,Date.parse('2026-11-27T18:00:00Z'),readSource);
 assert.equal(result.status,'HOLD');
 assert.ok(result.blockers.includes('UNADMITTED_FORWARD_PRESENT'));
 assert.equal(result.productionSqlAuthorized,false);
});
test('missing historical installed row cannot be waved away by nominal count',()=>{
 const missing=original.filter((_,i)=>i!==1);
 const result=reconcileLiveRaw(missing,historical,manifest,Date.parse('2026-11-27T18:00:00Z'),readSource);
 assert.equal(result.status,'HOLD');
 assert.equal(result.exactHistoricalSnapshotMatch,false);
 assert.equal(result.productionSqlAuthorized,false);
});
