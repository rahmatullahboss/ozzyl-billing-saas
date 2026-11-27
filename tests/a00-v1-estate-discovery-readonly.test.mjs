import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyComposeContainers} from '../scripts/a00-v1-estate-discovery-readonly.mjs';
const sample=[
 'ozzyl-billing-app-1|ozzyl-billing|app|running|ozzyl-billing:latest',
 'ozzyl-billing-postgres-1|ozzyl-billing|postgres|running|postgres:18',
 'ozzyl-billing-local-postgres-1|ozzyl-billing-local|postgres|exited|postgres:18',
 'nexopos-demo-db-1|nexopos-demo|db|running|mariadb:10.11',
 'nexopos-demo-app-1|nexopos-demo|app|running|other:latest',
 'ozzyl-agent-b-qa-1|ozzyl-agent-b-qa|postgres|running|postgres:18',
 'scalius-main-db|scalius|postgres|running|postgres:18'
];
test('machine discovery identifies only local relevant Compose candidates, not a full owner census',()=>{
 const r=classifyComposeContainers(sample);
 assert.deepEqual(r.possibleProjects.map(x=>x.project),
  ['nexopos-demo','ozzyl-billing','ozzyl-billing-local']);
 assert.equal(r.allInstallationsAttested,false);
 assert.equal(r.productionSqlAuthorized,false);
 assert.equal(r.independentOfflineOrRemoteInstallationsUnverified,true);
 assert.ok(r.possibleProjects.every(x=>x.review==='OWNER_MUST_CLASSIFY_NOT_A_MIGRATION_AUTHORIZATION'));
 assert.equal(r.possibleProjects.find(x=>x.project==='ozzyl-billing-local').services[0].state,'not_running');
 assert.equal(r.possibleProjects.find(x=>x.project==='nexopos-demo').services.find(x=>x.service==='db').databaseKind,'mariadb_or_mysql');
 assert.equal(r.standalonePosnextObservedOnHost,false);
 assert.equal(r.separateNexoposMariaDbDemoObserved,true);
 assert.equal(r.legacyPosnextGitBranchIsNotDeploymentEvidence,true);
 assert.equal(r.possibleProjects.find(x=>x.project==='nexopos-demo').migrationScope,'SEPARATE_MARIADB_DEMO_NOT_BILLING_PG231');
 assert.equal(r.possibleProjects.find(x=>x.project==='ozzyl-billing').migrationScope,'KNOWN_CANONICAL_BILLING_PG18');
});
test('unattributed and malformed rows are separated without exposing Docker environment or volumes',()=>{
 const r=classifyComposeContainers([
  'posnext-private-1|<no value>|postgres|running|postgres:18',
  'irrelevant-1|other|app|running|node:22'
 ]);
 assert.equal(r.unattributed.length,1);
 assert.equal(r.possibleProjects.length,0);
 assert.equal(r.unattributed[0].state,'running');
 assert.equal(r.standalonePosnextObservedOnHost,true);
 assert.equal(r.allInstallationsAttested,false);
 for(const bad of ['name|broken','x|bad\nvalue|app|running|postgres:18','bad name|dealer|db|running|postgres:18'])
  assert.throws(()=>classifyComposeContainers([bad]));
});
