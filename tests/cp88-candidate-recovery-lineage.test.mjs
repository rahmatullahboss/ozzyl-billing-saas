import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {expectedManifestFiles} from '../scripts/cp87-backup-evidence.mjs';
import {assertDealerRecoveryLineage} from '../scripts/cp88-candidate-recovery-lineage.mjs';

const candidate=()=>readFile(new URL('../src/migration-manifest.ts',import.meta.url),'utf8')
  .then(expectedManifestFiles);

test('CP88 exact 73-file lineage preserves Dealer 040–053 and 054–085 security suffix',async()=>{
 const source=await candidate();
 const dealer=assertDealerRecoveryLineage(source);
 assert.equal(dealer.length,14);
 assert.equal(dealer[0],'040_dealer_control_plane.sql');
 assert.equal(dealer.at(-1),'053_saas_provider_auth_risk_readiness.sql');
 assert.equal(source[60],'065_g11_coupon_financial_ledger.sql');
 assert.equal(source[64],'069_g08_product_variants.sql');
 assert.equal(source[65],'080_product_manufacturer_barcode_aliases.sql');
 assert.equal(source[66],'081_retail_smart_pack_groups.sql');
  assert.deepEqual(source.slice(67),[
    '082_storefront_courier.sql','083_storefront_custom_domains.sql',
    '084_merchant_pathao_courier.sql','085_courier_environment_evidence.sql',
     '086_auth_session_delete_lockdown.sql','087_product_sale_units.sql'
  ]);
});
test('CP88 old 54 or 61-count source never passes current candidate',async()=>{
 const source=await candidate();
 assert.throws(()=>assertDealerRecoveryLineage(source.slice(0,54)),
   /RESTORE_CANONICAL_MANIFEST_LENGTH_OR_DUPLICATE/);
 assert.throws(()=>assertDealerRecoveryLineage(source.slice(0,61)),
   /RESTORE_CANONICAL_MANIFEST_LENGTH_OR_DUPLICATE/);
});
test('CP88 tampered 054, 055, 062, Coupon 065 or swapped Inventory versions fail closed',async()=>{
 const source=await candidate();
 for(const i of [49,50,57,60,63,64,65,66,67,68,69,70,71,72]){
   const changed=[...source];
   changed[i]='999_unapproved_sql.sql';
   assert.throws(()=>assertDealerRecoveryLineage(changed),
     /RESTORE_CANONICAL_DEALER_SECURITY_SUFFIX_MISMATCH|RESTORE_CANONICAL_MANIFEST_LENGTH_OR_DUPLICATE/);
 }
 const reorder=[...source];
 [reorder[63],reorder[64]]=[reorder[64],reorder[63]];
 assert.throws(()=>assertDealerRecoveryLineage(reorder),
   /RESTORE_CANONICAL_DEALER_SECURITY_SUFFIX_MISMATCH|RESTORE_CANONICAL_MANIFEST_LENGTH_OR_DUPLICATE/);
});
