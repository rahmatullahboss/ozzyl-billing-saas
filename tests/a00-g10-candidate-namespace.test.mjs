import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {auditG10CandidateNamespace} from '../scripts/a00-g10-candidate-namespace-check.mjs';

test('A00 G10 candidate 102/103 is collision-free, byte-exact and NOT deployable from manifest',()=>{
 const result=auditG10CandidateNamespace();
 assert.equal(result.safe,true,JSON.stringify(result));
 assert.equal(result.registeredCount,87);
 assert.equal(result.canonicalLastNumber,101);
 assert.deepEqual(result.proposed.map(p=>p.version),[102,103]);
 assert.ok(result.proposed.every(p=>p.exactByteCopy&&p.unregistered&&
   p.stagedSha256===p.originalSha256));
 assert.deepEqual(result.collisions,[]);
});
test('A00 G10 reservation fails closed when any candidate number is already in canonical ledger',()=>{
 const conflict=auditG10CandidateNamespace(undefined,
  [...MIGRATION_FILES,'102_unrelated_authority.sql']);
 assert.equal(conflict.safe,false);
 assert.ok(conflict.collisions.some(c=>c.version===102));
});
test('A00 G10 candidate must never be treated as a fully approved, applied migration',()=>{
 const improperlyRegistered=auditG10CandidateNamespace(undefined,
  [...MIGRATION_FILES,'103_g10_physical_cash_split_evidence.sql']);
 assert.equal(improperlyRegistered.safe,false);
 assert.equal(improperlyRegistered.proposed[1].unregistered,false);
});
