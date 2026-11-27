import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {reconcile231,validate231Proposal} from '../scripts/a00-v1-231-reconcile-installations-offline.mjs';

const root=resolve(new URL('..',import.meta.url).pathname);
const load=p=>JSON.parse(readFileSync(join(root,p),'utf8'));
const manifest=load('docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json');
const roster=load('docs/coordination/tasks/AGENT6-FINANCE-222-INSTALLATION-ROSTER-20261126.json');
const known=load('docs/coordination/tasks/AGENT6-RAW-CANONICAL-LEDGER-OWNER-REQUIRED.json');
const readSource=path=>readFileSync(join(root,path));
const now=Date.parse(known.observedAtUtc)+5000;
const snapshot=()=>structuredClone(known);
const verifiedRoster=()=>({...structuredClone(roster),
 inventoryDeclaredComplete:true,allInstallationsInspected:true,unenumeratedInstallations:[]});
const capture=(rows=snapshot())=>()=>rows;
const codes=result=>result.issues.map(x=>x.code);

test('source complete 231 pins 87 immutable historical and all 144 ordered review-only additions',()=>{
 assert.deepEqual(validate231Proposal(manifest,readSource),[]);
 assert.equal(manifest.targetRange.last,245);
 assert.equal(manifest.productionSqlAuthorized,false);
 assert.equal(manifest.a00NumberReservationApproved,false);
});
test('real canonical 72 raw SHA rows verify but total deployment census fails closed',()=>{
 const actual=reconcile231(manifest,roster,capture(),readSource,now);
 assert.equal(actual.technicalReconciliationPassed,false);
 assert.equal(actual.proposedTotal,231);
 assert.equal(actual.installations.length,1);
 assert.equal(actual.installations[0].verified,true);
 assert.equal(actual.installations[0].installedRows,72);
 assert.deepEqual(codes(actual),[
  'INSTALLATION_CENSUS_NOT_ATTESTED',
  'NOT_ALL_INSTALLATIONS_INSPECTED',
  'UNENUMERATED_INSTALLATIONS_REMAIN'
 ]);
 assert.equal(actual.productionSqlAuthorized,false);
 const census=actual.issues.find(x=>x.code==='INSTALLATION_CENSUS_NOT_ATTESTED');
 assert.match(census.details,/actually deployed Billing PostgreSQL installation/);
 assert.match(census.details,/branch names alone are not installations/);
});
test('synthetic fully attested identical data can pass technical check but never authorizes live migration',()=>{
 const result=reconcile231(manifest,verifiedRoster(),capture(),readSource,now);
 assert.equal(result.technicalReconciliationPassed,true);
 assert.deepEqual(result.issues,[]);
 assert.equal(result.ownerAuthorizationEstablished,false);
 assert.equal(result.productionSqlAuthorized,false);
 assert.equal(result.admission,'A00_OWNER_AND_EXACT_SHA_REVIEW_HOLD');
});
test('installed historical checksum drift fails despite owner census attestation',()=>{
 const sample=snapshot();sample.rows[0].checksum='f'.repeat(64);
 const result=reconcile231(manifest,verifiedRoster(),capture(sample),readSource,now);
 assert.equal(result.installations[0].verified,false);
 assert.ok(result.installations[0].findings.some(x=>x.code==='HISTORICAL_CHECKSUM_DRIFT'));
 assert.equal(result.technicalReconciliationPassed,false);
});
test('pre-existing unadmitted SQL or unknown filenames cannot be silently accepted',()=>{
 const sample=snapshot();
 sample.rows.push({filename:manifest.forward[0].proposedFilename,
  checksum:manifest.forward[0].sourceSha256,baselined:false});
 const result=reconcile231(manifest,verifiedRoster(),capture(sample),readSource,now);
 const findings=result.installations[0].findings.map(x=>x.code);
 assert.ok(findings.includes('UNADMITTED_FORWARD_PRESENT'));
 assert.ok(findings.includes('UNKNOWN_INSTALLED_MIGRATION'));
 assert.equal(result.technicalReconciliationPassed,false);
});
test('one-byte source-drift on proposed 245 is a release blocker',()=>{
 const result=reconcile231(manifest,verifiedRoster(),capture(),path=>{
  const data=readSource(path);
  return path.endsWith('a00_g11_g16_loyalty_trigger_read_boundary_UNNUMBERED.sql')?
   Buffer.concat([data,Buffer.from(' ')]):data;
 },now);
 assert.ok(codes(result).includes('FINAL_231_SOURCE_HASH_MISMATCH'));
 assert.equal(result.technicalReconciliationPassed,false);
});
test('stale snapshots, duplicate roster IDs and incorrect installation identifiers remain blocked',()=>{
 const stale=snapshot();stale.observedAtUtc=new Date(now-49*3600000).toISOString();
 const a=reconcile231(manifest,verifiedRoster(),capture(stale),readSource,now);
 assert.ok(a.installations[0].findings.some(x=>x.code==='STALE_OR_INVALID_OBSERVATION'));
 const multi=verifiedRoster();multi.installations.push(structuredClone(multi.installations[0]));
 const b=reconcile231(manifest,multi,capture(),readSource,now);
 assert.ok(codes(b).includes('INVALID_OR_DUPLICATE_INSTALLATION'));
 const mismatch=snapshot();mismatch.installationId='forged-other-shop';
 const c=reconcile231(manifest,verifiedRoster(),capture(mismatch),readSource,now);
 assert.ok(c.installations[0].findings.some(x=>x.code==='INSTALLATION_ID_MISMATCH'));
});
