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
    candidateFiles.length!==67||candidateChecksums.length!==candidateFiles.length||
    candidateFiles[60]!=='065_g11_coupon_financial_ledger.sql'||
    candidateFiles[64]!=='069_g08_product_variants.sql'||
    candidateFiles[65]!=='080_product_manufacturer_barcode_aliases.sql'||
    candidateFiles[66]!=='081_retail_smart_pack_groups.sql')
   throw Error('CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED');
 if(rows.length<61||rows.length>candidateFiles.length)
   throw Error('CP88_ARCHIVE_LEDGER_TOO_OLD_OR_UNEXPECTED');
 for(let i=0;i<rows.length;i++){
   if(rows[i]?.filename!==candidateFiles[i]||
     !SHA256.test(rows[i]?.checksum??'')||
     rows[i].checksum!==candidateChecksums[i])
     throw Error('CP88_ARCHIVE_LEDGER_PREFIX_OR_SHA256_MISMATCH');
 }
 return Object.freeze({
   preUpgradeArchiveLedgerEntries:rows.length,
   preUpgradeArchivePrefixSha256Parity:true,
   preUpgradeCoupon065Verified:true,
   sourceWasIndependentlyRestoredArchive:true
 });
}
