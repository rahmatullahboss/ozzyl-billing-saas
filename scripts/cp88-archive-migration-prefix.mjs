import {assertDealerRecoveryLineage} from './cp88-candidate-recovery-lineage.mjs';

/**
 * CP88 independent archive *pre-upgrade* ledger proof.
 * The first 61 names/checksums (through immutable 065) must come from the
 * restored encrypted archive, not from the live DB or a log marker.
 * No new migrations may execute before this evidence has passed.
 */
const SHA256=/^[a-f0-9]{64}$/;
export function verifyRestoredArchiveMigrationPrefix(
  rows,candidateFiles,candidateChecksums
){
 if(!Array.isArray(rows)||!Array.isArray(candidateFiles)||
    !Array.isArray(candidateChecksums)||
    candidateFiles.length!==73||candidateChecksums.length!==candidateFiles.length||
    candidateFiles[60]!=='065_g11_coupon_financial_ledger.sql'||
    candidateFiles[64]!=='069_g08_product_variants.sql'||
    candidateFiles[65]!=='080_product_manufacturer_barcode_aliases.sql'||
    candidateFiles[66]!=='081_retail_smart_pack_groups.sql'||
     candidateFiles[67]!=='082_storefront_courier.sql'||
     candidateFiles[68]!=='083_storefront_custom_domains.sql'||
     candidateFiles[69]!=='084_merchant_pathao_courier.sql'||
     candidateFiles[70]!=='085_courier_environment_evidence.sql'||
     candidateFiles[71]!=='086_auth_session_delete_lockdown.sql'||
     candidateFiles[72]!=='087_product_sale_units.sql')
   throw Error('CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED');
 // Pin every reviewed 040–085 migration before restored-archive upgrade.
  try{assertDealerRecoveryLineage(candidateFiles);}
  catch{throw Error('CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED');}
  if(rows.length<61||rows.length>candidateFiles.length)
   throw Error('CP88_ARCHIVE_LEDGER_TOO_OLD_OR_UNEXPECTED');
  // A separate source release applied GTIN 080 immediately after 065.
  // This narrow read-only recognition never authorizes a live migration.
  const earlyBarcode080=rows.length===62&&
    rows[61]?.filename==='080_product_manufacturer_barcode_aliases.sql';
 for(let i=0;i<rows.length;i++){
   if(rows[i]?.filename!==candidateFiles[earlyBarcode080&&i===61?65:i]||
     !SHA256.test(rows[i]?.checksum??'')||
     rows[i].checksum!==candidateChecksums[earlyBarcode080&&i===61?65:i])
     throw Error('CP88_ARCHIVE_LEDGER_PREFIX_OR_SHA256_MISMATCH');
 }
 return Object.freeze({
   preUpgradeArchiveLedgerEntries:rows.length,
   preUpgradeArchivePrefixSha256Parity:true,
   preUpgradeCoupon065Verified:true,
   sourceWasIndependentlyRestoredArchive:true,
   preUpgradeBarcode080EarlyVerified:earlyBarcode080
 });
}
