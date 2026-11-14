/**
 * Pure, side-effect-free migration ledger assessment.
 * Existing version/checksum history must never be rewritten, relabelled or
 * bypassed to make a newer migration look like a contiguous prefix.
 */
export function assessSmartPackLedger(rows,manifest,expected){
  const names=rows.map(row=>row.filename);
  const distinct=new Set(names);
  const unexpected=names.filter(name=>!expected.has(name));
  const checksumMismatches=rows.filter(row=>
    expected.has(row.filename)&&expected.get(row.filename)!==row.checksum
  ).map(row=>row.filename);
  const missing=manifest.filter(name=>!distinct.has(name));
  const clean=rows.length>0&&distinct.size===names.length&&unexpected.length===0&&
    checksumMismatches.length===0;
  const prefix=clean&&rows.length<=manifest.length&&
    names.every((name,i)=>name===manifest[i]);
  const index080=manifest.indexOf('080_product_manufacturer_barcode_aliases.sql');
  const main080After065=clean&&index080>0&&names.length===index080-4+1&&
    names.slice(0,-1).every((name,i)=>name===manifest[i])&&
    names.at(-1)===manifest[index080]&&
    manifest[index080-5]==='065_g11_coupon_financial_ledger.sql'&&
    manifest.slice(index080-4,index080).every(name=>missing.includes(name));
  const status=prefix?'EXACT_CHECKSUM_PREFIX_READONLY':
    main080After065?'KNOWN_MAIN_080_OUT_OF_ORDER_HOLD':'PREFIX_OR_CHECKSUM_HOLD';
  return {
    status,recorded:rows.length,sourceManifest:manifest.length,
    recordedThrough:names.at(-1)??null,
    installed065:distinct.has('065_g11_coupon_financial_ledger.sql'),
    installed080:distinct.has('080_product_manufacturer_barcode_aliases.sql'),
    exactChecksumPrefix:prefix,
    pendingCount:prefix?missing.length:null,
    pendingNames:prefix?missing:[],
    historyGapNames:main080After065?manifest.slice(index080-4,index080):[],
    pendingAfter080:main080After065?manifest.slice(index080+1):[],
    unknownMigrations:unexpected,
    checksumMismatches,
    historicalChecksumsMatch:checksumMismatches.length===0,
    safelyMigratableByCanonicalRunner:prefix,
    writesPerformed:false,productionSchemaModified:false,
    backupCertified:false,releaseAuthorized:false
  };
}