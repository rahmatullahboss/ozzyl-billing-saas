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
test('unnumbered Pharmacy design cannot become executable migration by accident',()=>{
 assert.ok(!MIGRATION_FILES.some(f=>f.includes('pharmacy_mode')));
 // 056–064 are already canonical; the old Agent11 055 ceiling is historical.
 assert.ok(MIGRATION_FILES.some(f=>migrationNumber(f)>=64));
 assert.ok(!MIGRATION_FILES.some(f=>/^0[0-6][0-9]_pharmacy_mode\\.sql$/.test(f)));
});
test('existing migration file namespace has no intrinsic duplicate integer',()=>{
 const numbers=MIGRATION_FILES.map(migrationNumber);
 assert.equal(numbers.length,new Set(numbers).size);
});
