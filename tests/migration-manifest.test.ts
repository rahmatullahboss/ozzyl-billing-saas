import {test} from 'node:test';
import assert from 'node:assert/strict';
import {legacyBaselineEnd,MIGRATION_FILES,assertMigrationPrefix} from '../src/migration-manifest.js';
import type {LegacyMarkers} from '../src/migration-manifest.js';
const blank=():LegacyMarkers=>({
  base:false,partialBase:false,print:false,discount:false,customer:false,
  tracked:false,expense:false,categories:false,productMedia:false,
  mediaEvents:false,refunds:false,tax:false,stockMovement:false
});
const complete=():LegacyMarkers=>({
  base:true,partialBase:false,print:true,discount:true,customer:false,
  tracked:false,expense:true,categories:true,productMedia:true,
  mediaEvents:true,refunds:true,tax:true,stockMovement:true
});
test('versioned migration ledger baselines only proven legacy milestones',()=>{
  assert.equal(legacyBaselineEnd(blank()),-1);
  assert.equal(MIGRATION_FILES[legacyBaselineEnd(complete())],'021_invoice_discount.sql');
  assert.equal(MIGRATION_FILES[legacyBaselineEnd({...complete(),customer:true})],'022_customer_management.sql');
  assert.equal(MIGRATION_FILES[legacyBaselineEnd({...complete(),customer:true,tracked:true})],
    '023_order_delivery_credit.sql');
  assert.equal(MIGRATION_FILES[legacyBaselineEnd({...complete(),discount:false})],'020_print_profile.sql');
});
test('migration history is a contiguous applied prefix; gaps fail closed',()=>{
  assert.doesNotThrow(()=>assertMigrationPrefix(new Set()));
  assert.doesNotThrow(()=>assertMigrationPrefix(new Set(MIGRATION_FILES.slice(0,18))));
  assert.throws(()=>assertMigrationPrefix(new Set([MIGRATION_FILES[0],MIGRATION_FILES[2]])),
    (e:unknown)=>e instanceof Error&&e.message.includes('later migration'));
  assert.throws(()=>assertMigrationPrefix(new Set([MIGRATION_FILES[18]])));
});
test('080-only main lineage cannot silently replay A00 provisional 066–069',()=>{
  const mainHistory=new Set(MIGRATION_FILES.filter(f=>!/^06[6-9]_/.test(f)));
  assert.ok(mainHistory.has('080_product_manufacturer_barcode_aliases.sql'));
  assert.throws(()=>assertMigrationPrefix(mainHistory),
    (error:unknown)=>error instanceof Error &&
      error.message.includes('080_product_manufacturer_barcode_aliases.sql'));
  assert.doesNotThrow(()=>assertMigrationPrefix(
    new Set(MIGRATION_FILES.filter(f=>Number(f.slice(0,3))<80))));
  assert.throws(()=>assertMigrationPrefix(new Set(MIGRATION_FILES.filter(f=>f!=='080_product_manufacturer_barcode_aliases.sql'))),
    /081_retail_smart_pack_groups\.sql/);
});
test('unsafe partial history cannot be guessed',()=>{
  assert.throws(()=>legacyBaselineEnd({...blank(),partialBase:true}));
  assert.throws(()=>legacyBaselineEnd({...blank(),productMedia:true}));
  assert.throws(()=>legacyBaselineEnd({...complete(),mediaEvents:false}));
  assert.throws(()=>legacyBaselineEnd({...complete(),print:false}));
  assert.throws(()=>legacyBaselineEnd({...complete(),customer:true,discount:false}));
  assert.throws(()=>legacyBaselineEnd({...complete(),tracked:true,customer:false}));
});
