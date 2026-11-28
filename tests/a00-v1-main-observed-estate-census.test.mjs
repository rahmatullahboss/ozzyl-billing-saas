import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {reconcile231} from '../scripts/a00-v1-231-reconcile-installations-offline.mjs';

const root=resolve(new URL('..',import.meta.url).pathname);
const file=f=>readFileSync(join(root,'docs/coordination/tasks',f),'utf8');
const review=JSON.parse(file('A00-G11-G16-231-REVIEW-MANIFEST-20261127.json'));
const current=JSON.parse(file('A00-BILLING-OBSERVED-ESTATE-ROSTER-20261127.json'));
const historical=JSON.parse(file('AGENT6-FINANCE-222-INSTALLATION-ROSTER-20261126.json'));
const snapshot=JSON.parse(file('AGENT6-RAW-CANONICAL-LEDGER-OWNER-REQUIRED.json'));
const readSource=f=>readFileSync(join(root,f));
const now=Date.parse(snapshot.observedAtUtc)+3000;

test('observed main Billing roster refuses invented POSNEXT deployment and unrelated NexoPOS MariaDB migration',()=>{
 assert.equal(current.historicalBranchPosnextIsInstallation,false);
 assert.equal(current.standalonePosnextComposeObservedOnHost,false);
 assert.equal(current.installations.length,1);
 assert.equal(current.installations[0].id,'canonical_billing_compose');
 assert.equal(current.installations[0].observedHistoricalRows,72);
 assert.equal(current.localOtherProjects.find(x=>x.project==='nexopos-demo').classification,'EXTERNAL_DEMO_NOT_BILLING_PG18');
 assert.equal(current.localOtherProjects.find(x=>x.project==='ozzyl-billing-local').ownerReviewRequired,true);
 assert.equal(current.inventoryDeclaredComplete,false);
 assert.equal(current.allInstallationsInspected,false);
 assert.equal(current.productionSqlAuthorized,false);
 assert.equal(current.unknownOfflineOrRemoteBillingInstallations,'NOT_ESTABLISHED');
 assert.deepEqual(current.unenumeratedInstallations,[]);
 assert.equal(historical.unenumeratedInstallations.length,2,'Preserve previous historical source untouched');
});

test('actual newly observed canonical 72-row raw SHA can pass but incomplete owner estate remains HOLD',()=>{
 const result=reconcile231(review,current,()=>snapshot,readSource,now);
 assert.deepEqual(result.installations.map(x=>({name:x.installationId,valid:x.verified,rows:x.installedRows})),
  [{name:'canonical_billing_compose',valid:true,rows:72}]);
 assert.equal(result.technicalReconciliationPassed,false);
 assert.deepEqual(result.issues.map(x=>x.code),[
  'INSTALLATION_CENSUS_NOT_ATTESTED','NOT_ALL_INSTALLATIONS_INSPECTED'
 ]);
 assert.equal(result.productionSqlAuthorized,false);
 assert.equal(result.ownerAuthorizationEstablished,false);
 assert.equal(result.admission,'A00_OWNER_AND_EXACT_SHA_REVIEW_HOLD');
});

test('the current CLI points to the owner-attested roster while historical observation remains intact',()=>{
 const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
 const cmd=pkg.scripts['release:v1:admission:check'];
 assert.ok(cmd.endsWith('A00-BILLING-OWNER-ATTESTED-ESTATE-ROSTER-20261129.json'));
});
test('owner-attested single deployment and fresh observed raw ledger pass technical reconciliation only',()=>{
 const roster=JSON.parse(file('A00-BILLING-OWNER-ATTESTED-ESTATE-ROSTER-20261129.json'));
 const raw=JSON.parse(file(roster.installations[0].evidenceFile));
 assert.equal(roster.ownerAttestation.response,'etai sudhu');
 assert.equal(roster.inventoryDeclaredComplete,true);
 assert.equal(roster.allInstallationsInspected,true);
 assert.equal(roster.installations.length,1);
 assert.deepEqual(roster.unenumeratedInstallations,[]);
 assert.deepEqual(raw.rows.map(x=>[x.filename,x.checksum]),snapshot.rows.map(x=>[x.filename,x.checksum]).sort((a,b)=>a[0].localeCompare(b[0])));
 const result=reconcile231(review,roster,()=>raw,readSource,Date.parse(raw.observedAtUtc)+1000);
 assert.equal(result.technicalReconciliationPassed,true);
 assert.deepEqual(result.issues,[]);
 assert.equal(result.installations[0].installedRows,72);
 assert.equal(result.productionSqlAuthorized,false);
 assert.equal(result.admission,'A00_OWNER_AND_EXACT_SHA_REVIEW_HOLD');
});
