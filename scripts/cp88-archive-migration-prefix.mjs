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
    candidateFiles.length!==66||candidateChecksums.length!==candidateFiles.length||
    candidateFiles[60]!=='065_g11_coupon_financial_ledger.sql'||
     candidateFiles[65]!=='080_product_manufacturer_barcode_aliases.sql')
   throw Error('CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED');
 // Pin all reviewed 040–080 migrations before any restored-archive upgrade.
  // An unapproved 066–069 name must never be executed even transiently.
  try{assertDealerRecoveryLineage(candidateFiles);}
  catch{throw Error('CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED');}
  if(rows.length<61||rows.length>candidateFiles.length)
   throw Error('CP88_ARCHIVE_LEDGER_TOO_OLD_OR_UNEXPECTED');
 // Only the exact 61-row Coupon065 prefix plus an independently installed
  // Barcode 080 may precede A00 066–069; all other gaps fail closed.
  const earlyBarcode080=rows.length===62&&
    rows[61]?.filename==='080_product_manufacturer_barcode_aliases.sql';
  for(let i=0;i<rows.length;i++){
    const sourceIndex=earlyBarcode080&&i===61?65:i;
   if(rows[i]?.filename!==candidateFiles[sourceIndex]||
     !SHA256.test(rows[i]?.checksum??'')||
     rows[i].checksum!==candidateChecksums[sourceIndex])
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
