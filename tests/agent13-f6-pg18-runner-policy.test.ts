import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

test('A13 F6 disposable PG18 runner pins 065, 069, manufacturer 080 and Smart Pack 081 lineage',async()=>{
  const runner=await readFile(new URL('../scripts/agent13-f6-pg18-qa.mjs',import.meta.url),'utf8');
  assert.equal(MIGRATION_FILES.length,80,'the independently reviewed 72-file prefix plus eight MUS migrations must be explicit');
  assert.deepEqual(MIGRATION_FILES.slice(72),[
    '087_product_selling_unit_profiles.sql','088_invoice_selling_unit_snapshots.sql',
    '089_physical_pack_allocations.sql','090_mixed_bundle_invoice_snapshots.sql',
    '091_scale_plu_weight_checkout.sql',
    '092_pharmacy_batch_custody.sql',
    '093_pharmacy_supplier_grn_custody.sql','094_pharmacy_partial_original_return.sql']);
  assert.equal(MIGRATION_FILES[60],'065_g11_coupon_financial_ledger.sql');
  assert.equal(MIGRATION_FILES[64],'069_g08_product_variants.sql');
  assert.equal(MIGRATION_FILES[65],'080_product_manufacturer_barcode_aliases.sql');
  assert.equal(MIGRATION_FILES[66],'081_retail_smart_pack_groups.sql');
  assert.deepEqual(MIGRATION_FILES.slice(67,72),['082_storefront_courier.sql',
    '083_storefront_custom_domains.sql','084_merchant_pathao_courier.sql',
    '085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql']);
  assert.equal(new Set(MIGRATION_FILES).size,MIGRATION_FILES.length);
  assert.match(runner,/assert\.equal\(MIGRATION_FILES\[60\],'065_g11_coupon_financial_ledger\.sql'/);
  assert.match(runner,/assert\.equal\(MIGRATION_FILES\[64\],'069_g08_product_variants\.sql'/);
  assert.match(runner,/assert\.equal\(MIGRATION_FILES\[65\],'080_product_manufacturer_barcode_aliases\.sql'/);
  assert.match(runner,/assert\.equal\(MIGRATION_FILES\[66\],'081_retail_smart_pack_groups\.sql'/);
  assert.match(runner,/assert\.equal\(MIGRATION_FILES\[70\],'085_courier_environment_evidence\.sql'/);
  assert.match(runner,/assert\.equal\(MIGRATION_FILES\[71\],'086_auth_session_delete_lockdown\.sql'/);
  assert.match(runner,/assert\.equal\(initial\.applied,MIGRATION_FILES\.length\)/);
  assert.match(runner,/assert\.equal\(replay\.skipped,MIGRATION_FILES\.length\)/);
  assert.match(runner,/assert\.equal\(ledger\.rowCount,MIGRATION_FILES\.length\)/);
  assert.doesNotMatch(runner,/assert\.equal\(initial\.applied,51\)|applied:51/);
});

test('A13 F6 real-DB QA runner fail-closed environmental guard and isolation exist',async()=>{
  const runner=await readFile(new URL('../scripts/agent13-f6-pg18-qa.mjs',import.meta.url),'utf8');
  for(const sourceGuard of [
    'A13_F6_PG_QA_LOCAL_ONLY','A13_F6_EXPECTED_SHA','process.env.CI',
    'process.env.GITHUB_ACTIONS',"process.env.NODE_ENV==='production'",
    "proc('git',['rev-parse','HEAD'])","proc('git',['status','--porcelain'])"
  ])assert.ok(runner.includes(sourceGuard),'missing source guard '+sourceGuard);
  for(const isolation of [
    "'postgres:18-alpine'","'127.0.0.1::5432'","'--pull=never'",
    "'--tmpfs'","'--label',label","'--rm'","'agent13-f6-disposable'",
    "docker(['rm','-f','-v',container])"
  ])assert.ok(runner.includes(isolation),'missing disposable DB isolation '+isolation);
  assert.match(runner,/A13_F6_DISPOSABLE_LOCAL_OPT_IN_REQUIRED/);
  assert.match(runner,/unknownCommitNetworkFailureInjected:false,postCommitAckLossInjected:true,productionGO:false/);
});
