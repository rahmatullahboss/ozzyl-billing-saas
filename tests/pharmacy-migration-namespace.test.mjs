import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 MIGRATION_FILES,
 findMigrationNamespaceCollisions,
 assertMigrationNamespaceCompatible,
 migrationNumber
} from '../src/migration-manifest.ts';

test('candidate legacy pharmacy migration 029 collides with current immutable measured-units 029',()=>{
 assert.ok(MIGRATION_FILES.includes('029_catalog_measured_units.sql'));
 const problems=findMigrationNamespaceCollisions(MIGRATION_FILES,['029_pharmacy_mode.sql']);
 assert.deepEqual(problems,[{
  version:29,
  expected:'029_catalog_measured_units.sql',
  conflicting:'029_pharmacy_mode.sql'
 }]);
 assert.throws(()=>assertMigrationNamespaceCompatible(MIGRATION_FILES,['029_pharmacy_mode.sql']),
  e=>e?.reason==='MIGRATION_NAMESPACE_CONFLICT');
});
test('unapproved Pharmacy design stays out of current forward-only migration manifest',()=>{
 // Do not pin the unrelated migration high-water mark: current main already
 // includes the independent Consent/Auth/Dealer migrations after 055.
 assert.ok(!MIGRATION_FILES.some(f=>/pharmacy|fefo|batch_expiry/i.test(f)));
 assert.ok(MIGRATION_FILES.every(f=>migrationNumber(f)>0));
});
test('existing migration file namespace has no intrinsic duplicate integer',()=>{
 const numbers=MIGRATION_FILES.map(migrationNumber);
 assert.equal(numbers.length,new Set(numbers).size);
});
