import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {assessSmartPackLedger} from '../scripts/smart-pack-ledger-policy.mjs';

const expected=new Map(MIGRATION_FILES.map((name,i)=>[name,String(i).padStart(64,'0')]));
const row=(name)=>({filename:name,checksum:expected.get(name)});
const prefix61=MIGRATION_FILES.slice(0,61).map(row);
const main080=row('080_product_manufacturer_barcode_aliases.sql');

test('canonical 61 prefix is read-only match; future 080-081 pending, never authorized GO',()=>{
  const result=assessSmartPackLedger(prefix61,MIGRATION_FILES,expected);
  assert.equal(result.status,'EXACT_CHECKSUM_PREFIX_READONLY');
  assert.equal(result.pendingCount,12);
  assert.equal(result.safelyMigratableByCanonicalRunner,true);
  assert.equal(result.releaseAuthorized,false);
});

test('real 065 then 080-only lineage is an explicit read-only HOLD, not safe migration prefix',()=>{
  const result=assessSmartPackLedger([...prefix61,main080],MIGRATION_FILES,expected);
  assert.equal(result.status,'KNOWN_MAIN_080_OUT_OF_ORDER_HOLD');
  assert.deepEqual(result.historyGapNames,[
    '066_storefront_requests.sql','067_warranty_management.sql',
    '068_g07_cycle_count.sql','069_g08_product_variants.sql'
  ]);
  assert.deepEqual(result.pendingAfter080,[
    '081_retail_smart_pack_groups.sql','082_storefront_courier.sql',
    '083_storefront_custom_domains.sql','084_merchant_pathao_courier.sql',
    '085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql','087_product_sale_units.sql'
  ]);
  assert.equal(result.historicalChecksumsMatch,true);
  assert.equal(result.safelyMigratableByCanonicalRunner,false);
  assert.equal(result.pendingCount,null);
  assert.equal(result.writesPerformed,false);
});

test('unknown/tampered/partial 080/misordered ledger never qualifies as safe',()=>{
  const variants=[
    [...prefix61,{...main080,checksum:'f'.repeat(64)}],
    [...prefix61,{filename:'077_unknown.sql',checksum:'x'.repeat(64)},main080],
    [...prefix61,row('066_storefront_requests.sql'),main080],
    [...prefix61,main080,main080],
    [main080,...prefix61]
  ];
  for(const rows of variants){
    const result=assessSmartPackLedger(rows,MIGRATION_FILES,expected);
    assert.equal(result.status,'PREFIX_OR_CHECKSUM_HOLD');
    assert.equal(result.releaseAuthorized,false);
    assert.equal(result.safelyMigratableByCanonicalRunner,false);
  }
});

test('legitimate complete 73 history remains valid and replayable',()=>{
  const rows=MIGRATION_FILES.map(row);
  const result=assessSmartPackLedger(rows,MIGRATION_FILES,expected);
  assert.equal(result.status,'EXACT_CHECKSUM_PREFIX_READONLY');
  assert.equal(result.recorded,73);
  assert.equal(result.pendingCount,0);
  assert.equal(result.releaseAuthorized,false);
});
