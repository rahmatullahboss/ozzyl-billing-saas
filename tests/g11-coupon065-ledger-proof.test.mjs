import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {
  G11_COUPON_FILENAME,G11_COUPON_PINNED_SHA256,
  expectedCouponLedger,auditCouponLedgerHistory,parseCouponLedgerProof
} from '../scripts/g11-coupon065-ledger-proof.mjs';

const root=resolve(import.meta.dirname,'..');
const expected=await expectedCouponLedger(root);
const baseline=expected.names.map(filename=>({
  filename,checksum:expected.checksums.get(filename)
}));
const candidate={filename:G11_COUPON_FILENAME,checksum:G11_COUPON_PINNED_SHA256};
const prerelease={...expected,manifestCount:60,sourceCandidateRegistered:false};
const check=rows=>auditCouponLedgerHistory(rows,prerelease);
const phase065={...expected,manifestCount:61,futureNames:[]};
const installed=rows=>auditCouponLedgerHistory(rows,phase065);
const fullyInstalled=rows=>auditCouponLedgerHistory(rows,expected);

test('G11 exact 60 historical checksums and candidate source pin verified',()=>{
  assert.equal(expected.canonicalCount,60);
  assert.equal(expected.manifestCount,80);
  assert.deepEqual(expected.futureNames,['066_storefront_requests.sql','067_warranty_management.sql',
    '068_g07_cycle_count.sql','069_g08_product_variants.sql',
     '080_product_manufacturer_barcode_aliases.sql',
    '081_retail_smart_pack_groups.sql',
    '082_storefront_courier.sql','083_storefront_custom_domains.sql',
    '084_merchant_pathao_courier.sql','085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql',
     '087_product_selling_unit_profiles.sql','088_invoice_selling_unit_snapshots.sql',
     '089_physical_pack_allocations.sql','090_mixed_bundle_invoice_snapshots.sql',
     '091_scale_plu_weight_checkout.sql',
    '092_pharmacy_batch_custody.sql',
    '093_pharmacy_supplier_grn_custody.sql','094_pharmacy_partial_original_return.sql']);
  assert.equal(expected.names.at(-1),'064_membership_row_lock_anchor.sql');
  assert.equal(expected.candidateSha256,G11_COUPON_PINNED_SHA256);
  assert.equal(expected.sourceCandidateRegistered,true);
  assert.equal(new Set(expected.names.map(x=>x.slice(0,3))).size,60);
});
test('source-only 60 baseline PASS, 065 still HOLD before release',()=>{
  const result=check(baseline);
  assert.equal(result.status,'G11_065_EXACT_60_PREFIX_PREINSTALL');
  assert.equal(result.candidateInstalled,false);
  assert.equal(result.exactLedgerPass,true);
  assert.equal(result.productionGo,false);
});
test('installed 61 includes exact 065 checksum and registered manifest',()=>{
  const result=installed([...baseline,candidate]);
  assert.equal(result.status,'G11_065_EXACT_LEDGER_INSTALLED');
  assert.equal(result.canonicalHistoryLength,60);
  assert.equal(result.recordedEntries,61);
  assert.equal(result.productionGo,false);
});
test('future 066-069 and 080 must be sequential and checksum-exact after 065',()=>{
  const future=expected.futureNames.map(filename=>({
    filename,checksum:expected.checksums.get(filename)
  }));
  const pending065=fullyInstalled([...baseline,candidate]);
  const pending066=fullyInstalled([...baseline,candidate,future[0]]);
  assert.equal(pending065.status,'G11_065_LEDGER_HOLD');
  assert.ok(pending065.errors.includes('SOURCE_MANIFEST_PENDING_ON_PRODUCTION'));
  assert.ok(pending066.errors.includes('SOURCE_MANIFEST_PENDING_ON_PRODUCTION'));
  assert.equal(fullyInstalled([...baseline,candidate,...future]).exactLedgerPass,true);
  assert.ok(fullyInstalled([...baseline,candidate,future[0],
    {...future[1],checksum:'f'.repeat(64)}])
    .errors.includes('FUTURE_MIGRATION_CHECKSUM_MISMATCH'));
  assert.ok(fullyInstalled([...baseline,candidate,future[1]])
    .errors.includes('FUTURE_MIGRATION_PREFIX_GAP'));
});
test('live 065 then independently deployed 080 is checksum-exact but remains release HOLD',()=>{
  const early=[...baseline,candidate,{
    filename:'080_product_manufacturer_barcode_aliases.sql',
    checksum:expected.checksums.get('080_product_manufacturer_barcode_aliases.sql')
  }];
  const result=fullyInstalled(early);
  assert.equal(result.earlyBarcode080Verified,true);
  assert.equal(result.recordedEntries,62);
  assert.equal(result.productionGo,false);
  assert.equal(result.errors.includes('FUTURE_MIGRATION_PREFIX_GAP'),false);
  assert.ok(result.errors.includes('SOURCE_MANIFEST_PENDING_ON_PRODUCTION'));
  const bad=fullyInstalled(early.map(row=>row.filename.startsWith('080_')?
    {...row,checksum:'0'.repeat(64)}:row));
  assert.equal(bad.earlyBarcode080Verified,false);
  assert.ok(bad.errors.includes('FUTURE_MIGRATION_CHECKSUM_MISMATCH'));
});
test('filenames alone cannot certify stale historical SQL hash',()=>{
  const rows=baseline.map((r,i)=>i===10?
    {...r,checksum:'0'.repeat(64)}:r);
  const result=installed([...rows,candidate]);
  assert.equal(result.status,'G11_065_LEDGER_HOLD');
  assert.ok(result.errors.includes('HISTORICAL_CHECKSUM_MISMATCH'));
  assert.equal(result.allRecordedChecksumsMatch,false);
});
test('candidate 065 changed bytes fail even with all canonical migrations',()=>{
  const result=installed([...baseline,
    {...candidate,checksum:'f'.repeat(64)}]);
  assert.equal(result.status,'G11_065_LEDGER_HOLD');
  assert.ok(result.errors.includes('COUPON_065_CHECKSUM_MISMATCH'));
});
test('unknown namespace, missing 064, duplicate row and mixed 060 fail closed',()=>{
  const unknown=installed([...baseline,{
    filename:'065_other_agent_payments.sql',checksum:'a'.repeat(64)
  }]);
  assert.ok(unknown.errors.includes('UNKNOWN_MIGRATION'));
  const absent=installed([...baseline.slice(0,-1),candidate]);
  assert.ok(absent.errors.includes('COUPON_WITH_MISSING_PREVIOUS_MIGRATION'));
  const duplicate=installed([...baseline,candidate,baseline[0]]);
  assert.ok(duplicate.errors.includes('DUPLICATE_LEDGER_ROW'));
  const conflict=installed([...baseline,{
    filename:'060_g13_duplicate_settlement.sql',checksum:'a'.repeat(64)
  },candidate]);
  assert.ok(conflict.errors.includes('UNKNOWN_MIGRATION'));
});
test('candidate installed but unregistered and future manifest pending are HOLD',()=>{
  assert.ok(check([...baseline,candidate]).errors.includes(
    'CANDIDATE_INSTALLED_BUT_NOT_REGISTERED_IN_SOURCE_MANIFEST'));
  assert.ok(installed(baseline).errors.includes(
    'MANIFEST_065_PENDING_ON_PRODUCTION'));
});
test('strict read-only SQL ledger marker parser rejects malformed input',()=>{
  const str='BEGIN\n60|0|0|false|false|false|false\n'+baseline.map(x=>
    'G11_065_LEDGER|'+x.filename+'|'+x.checksum).join('\n')+'\nROLLBACK';
  assert.deepEqual(parseCouponLedgerProof(str),baseline);
  assert.throws(()=>parseCouponLedgerProof(
    'G11_065_LEDGER|001_init.sql|0'.repeat(2)),/Invalid|match|field count/);
  assert.throws(()=>parseCouponLedgerProof(
    'G11_065_LEDGER|001_init.sql|'+baseline[0].checksum+'|EXTRA'),/field count/);
});
test('tampered source 065 is rejected before it can be compared to production',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'g11-065-pinned-source-test-'));
  try{
    await mkdir(join(temp,'src'));
    await mkdir(join(temp,'sql'));
    await writeFile(join(temp,'src/migration-manifest.ts'),
      await readFile(join(root,'src/migration-manifest.ts')));
    const real=await readFile(join(root,'sql',G11_COUPON_FILENAME));
    await writeFile(join(temp,'sql',G11_COUPON_FILENAME),
      Buffer.concat([real,Buffer.from('-- unauthorized change\n')]));
    await assert.rejects(()=>expectedCouponLedger(temp),
      /Candidate 065 SHA-256 changed/);
  }finally{await rm(temp,{recursive:true,force:true});}
});
