/**
 * Coupon065 release historian: exact immutable SQL SHA-256 prefix proof.
 * Read-only helper shared by the live inspection and local negative tests.
 * No connection, owner credential, schema migration or side effects.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

export const G11_COUPON_FILENAME='065_g11_coupon_financial_ledger.sql';
export const G11_COUPON_PINNED_SHA256='6eb09bfc6e04c4f671093dc115ab3ba78341c6f59f471288eb51d6b1a65048e6';
const filePattern=/^[0-9]{3}_[a-z0-9_]+\.sql$/;
const hexPattern=/^[a-f0-9]{64}$/;
const sha=buffer=>createHash('sha256').update(buffer).digest('hex');

/** Source may append independently reserved migrations after 065.
 * Keep the exact 60-file historical prefix and pinned 065 checksum immutable.
 */
export async function expectedCouponLedger(sourceRoot){
  const manifest=await readFile(join(sourceRoot,'src/migration-manifest.ts'),'utf8');
  const literal=/export\s+const\s+MIGRATION_FILES=\s*\[([\s\S]*?)\]\s*as\s+const;/m.exec(manifest);
  assert.ok(literal,'Canonical source migration manifest unavailable');
  const body=literal[1].replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\r\n]*/g,'');
  const names=[...body.matchAll(/'([^']+)'/g)].map(m=>m[1]);
  assert.ok(names.length>=60&&names.length<=100,'Unexpected canonical history length');
  assert.equal(names[59],'064_membership_row_lock_anchor.sql',
    'Historical migration prefix changed');
  assert.equal(new Set(names).size,names.length,'Duplicate migration filename');
  assert.ok(names.every(x=>filePattern.test(x)),'Invalid migration filename');
  assert.equal(new Set(names.map(x=>x.slice(0,3))).size,names.length,
    'Number namespace conflict');
  if(names.length>=61)assert.equal(names[60],G11_COUPON_FILENAME,
    'Unexpected release number 065 owner');
  const futureNames=names.slice(61);
  // 080 was independently reserved for manufacturer GTIN aliases; 070–079
  // remain unregistered candidates. Pin exact expected names/order rather
  // than requiring consecutive version numbers or allowing arbitrary SQL.
  const reviewedFuture=[
    '066_storefront_requests.sql','067_warranty_management.sql',
    '068_g07_cycle_count.sql','069_g08_product_variants.sql',
    '080_product_manufacturer_barcode_aliases.sql',
    '081_retail_smart_pack_groups.sql',
    '082_storefront_courier.sql','083_storefront_custom_domains.sql',
    '084_merchant_pathao_courier.sql','085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql',
    '087_product_selling_unit_profiles.sql','088_invoice_selling_unit_snapshots.sql',
    '089_physical_pack_allocations.sql','090_mixed_bundle_invoice_snapshots.sql',
    '091_scale_plu_weight_checkout.sql',
    '092_pharmacy_batch_custody.sql',
    '093_pharmacy_supplier_grn_custody.sql','094_pharmacy_partial_original_return.sql'
  ];
  for(const [i,name] of futureNames.entries())
    assert.equal(name,reviewedFuture[i],
      'Future migration must match the reviewed forward-only suffix');
  assert.ok(!names.slice(0,60).includes(G11_COUPON_FILENAME),
    'Coupon candidate cannot precede 064');
  const candidateSql=await readFile(join(sourceRoot,'sql',G11_COUPON_FILENAME));
  const candidateDigest=sha(candidateSql);
  assert.equal(candidateDigest,G11_COUPON_PINNED_SHA256,
    'Candidate 065 SHA-256 changed since certified PG18/recovery tests');
  const all=new Map();
  for(const name of names.slice(0,60)){
    const sql=await readFile(join(sourceRoot,'sql',name));
    all.set(name,sha(sql));
  }
  all.set(G11_COUPON_FILENAME,candidateDigest);
  for(const name of futureNames){
    const sql=await readFile(join(sourceRoot,'sql',name));
    all.set(name,sha(sql));
  }
  return {canonicalCount:60,manifestCount:names.length,
    names:names.slice(0,60),futureNames,checksums:all,
    candidateFilename:G11_COUPON_FILENAME,candidateSha256:candidateDigest,
    sourceCandidateRegistered:names.length>=61};
}

/** Compare every recorded filename and immutable SQL digest; never infer
 * readiness from count, filename-only or a previous backup marker.
 */
export function auditCouponLedgerHistory(rows,expected){
  assert.ok(Array.isArray(rows)&&expected?.names?.length===60,
    'Missing independently sourced migration history');
  const futureNames=Array.isArray(expected.futureNames)?expected.futureNames:[];
  const canonical=new Set(expected.names);
  const future=new Set(futureNames);
  const seen=new Set();
  const errors=[];
  for(const item of rows){
    const name=item?.filename,checksum=item?.checksum;
    if(typeof name!=='string'||!filePattern.test(name)||
      typeof checksum!=='string'||!hexPattern.test(checksum)){
      errors.push('INVALID_LEDGER_ROW');continue;
    }
    if(seen.has(name))errors.push('DUPLICATE_LEDGER_ROW');
    seen.add(name);
    if(!canonical.has(name)&&name!==G11_COUPON_FILENAME&&!future.has(name)){
      errors.push('UNKNOWN_MIGRATION');continue;
    }
    const expectedHash=expected.checksums.get(name);
    if(expectedHash!==checksum)errors.push(name===G11_COUPON_FILENAME?
      'COUPON_065_CHECKSUM_MISMATCH':future.has(name)?
        'FUTURE_MIGRATION_CHECKSUM_MISMATCH':'HISTORICAL_CHECKSUM_MISMATCH');
  }
  const recordedCanonical=expected.names.filter(name=>seen.has(name));
  if(recordedCanonical.length!==60)errors.push('CANONICAL_PREFIX_INCOMPLETE');
  if(rows.length!==seen.size)errors.push('LEDGER_NOT_UNIQUE');
  if(rows.length<60||rows.length>expected.manifestCount)
    errors.push('UNEXPECTED_LEDGER_LENGTH');
  if(seen.has(G11_COUPON_FILENAME)&&recordedCanonical.length!==60)
    errors.push('COUPON_WITH_MISSING_PREVIOUS_MIGRATION');
  const installed=seen.has(G11_COUPON_FILENAME);
  // Barcode 080 was separately installed on live production after 065,
  // before A00's 066–069 were deployed. Recognize only that exact checked
  // ledger shape, never treat arbitrary future-number gaps as authorized.
  const earlyBarcode080=installed&&recordedCanonical.length===60&&
    errors.length===0&&rows.length===62&&
    futureNames.length===19&&
    futureNames[0]==='066_storefront_requests.sql'&&
    futureNames[1]==='067_warranty_management.sql'&&
    futureNames[2]==='068_g07_cycle_count.sql'&&
    futureNames[3]==='069_g08_product_variants.sql'&&
    futureNames[4]==='080_product_manufacturer_barcode_aliases.sql'&&
    futureNames[5]==='081_retail_smart_pack_groups.sql'&&
    futureNames.slice(0,4).every(name=>!seen.has(name))&&
    seen.has('080_product_manufacturer_barcode_aliases.sql');
  let missingEarlier=!installed;
  for(const name of futureNames){
    if(seen.has(name)){
      if(missingEarlier&&!(earlyBarcode080&&name==='080_product_manufacturer_barcode_aliases.sql'))
        errors.push('FUTURE_MIGRATION_PREFIX_GAP');
    }else missingEarlier=true;
  }
  if(installed&&!expected.sourceCandidateRegistered)
    errors.push('CANDIDATE_INSTALLED_BUT_NOT_REGISTERED_IN_SOURCE_MANIFEST');
  if(!installed&&expected.sourceCandidateRegistered)
    errors.push('MANIFEST_065_PENDING_ON_PRODUCTION');
  if(installed&&rows.length<expected.manifestCount)
    errors.push('SOURCE_MANIFEST_PENDING_ON_PRODUCTION');
  const uniqueErrors=[...new Set(errors)];
  return {
    status:uniqueErrors.length===0?
      (installed?'G11_065_EXACT_LEDGER_INSTALLED':
        'G11_065_EXACT_60_PREFIX_PREINSTALL'):'G11_065_LEDGER_HOLD',
    errors:uniqueErrors,
    canonicalHistoryLength:recordedCanonical.length,
    recordedEntries:rows.length,
    candidateInstalled:installed,
    candidateRegistered:expected.sourceCandidateRegistered,
    allRecordedChecksumsMatch:!uniqueErrors.some(e=>e.includes('CHECKSUM_MISMATCH')),
    exactLedgerPass:uniqueErrors.length===0,
    earlyBarcode080Verified:earlyBarcode080,
    productionGo:false
  };
}

/** Accept only the records explicitly prefixed by the read-only inspector.
 * psql BEGIN/ROLLBACK and aggregate lines cannot be mistaken for SQL rows.
 */
export function parseCouponLedgerProof(raw){
  const prefix='G11_065_LEDGER|';
  const rows=String(raw).split(/\r?\n/).filter(x=>x.startsWith(prefix));
  return rows.map(x=>{
    const parts=x.slice(prefix.length).split('|');
    assert.equal(parts.length,2,'Invalid ledger evidence field count');
    const [filename,checksum]=parts;
    assert.match(filename,filePattern);
    assert.match(checksum,hexPattern);
    return {filename,checksum};
  });
}
