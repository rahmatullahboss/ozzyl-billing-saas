/** Agent13 G20: observational LIVE historical ledger check only.
 * Does NOT examine a restored archive. Never promotes this result to CP88 PASS.
 * Strictly BEGIN READ ONLY; no live config, SQL writes, secrets or archive access.
 */
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {expectedManifestFiles,expectedMigrationChecksum} from './cp87-backup-evidence.mjs';
import {verifyRestoredArchiveMigrationPrefix} from './cp88-archive-migration-prefix.mjs';
if(process.env.A13_G20_LEDGER_READONLY!=='YES')
  throw Error('A13_G20_LIVE_LEDGER_READONLY_OPT_IN_REQUIRED');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source=await readFile(resolve(root,'src/migration-manifest.ts'),'utf8');
const files=expectedManifestFiles(source);
if(files.length!==73||files[60]!=='065_g11_coupon_financial_ledger.sql'||
   files[64]!=='069_g08_product_variants.sql'||
   files[65]!=='080_product_manufacturer_barcode_aliases.sql'||
   files[66]!=='081_retail_smart_pack_groups.sql'||
    files[67]!=='082_storefront_courier.sql'||
    files[68]!=='083_storefront_custom_domains.sql'||
    files[69]!=='084_merchant_pathao_courier.sql'||
    files[70]!=='085_courier_environment_evidence.sql'||
     files[71]!=='086_auth_session_delete_lockdown.sql'||
     files[72]!=='087_product_sale_units.sql')
  throw Error('A13_G20_A00_CANDIDATE_MANIFEST_DRIFT');
const checksums=await Promise.all(files.map(async name=>
  expectedMigrationChecksum(await readFile(resolve(root,'sql',name),'utf8'))));
const sql=`BEGIN READ ONLY;
SELECT coalesce(json_agg(json_build_object('filename',filename,'checksum',checksum)
  ORDER BY filename),'[]'::json)::text FROM public.schema_migrations;
COMMIT;`;
const r=spawnSync('docker',['exec','ozzyl-billing-postgres-1','psql',
 '-X','-v','ON_ERROR_STOP=1','-U','ozzyl_owner',
 '-d','ozzyl_billing','-tA','-c',sql],{
 encoding:'utf8',timeout:20000,maxBuffer:4*1024*1024
});
if(r.error||r.status!==0)throw Error('A13_G20_READ_ONLY_LIVE_POSTGRES_UNAVAILABLE');
const lines=(r.stdout??'').trim().split(/\r?\n/).filter(line=>line.startsWith('['));
if(lines.length!==1)throw Error('A13_G20_LIVE_LEDGER_RESPONSE_MISSING');
const live=JSON.parse(lines[0]);
if(!Array.isArray(live)||![61,62].includes(live.length))
 throw Error('A13_G20_LIVE_LEDGER_COUNT_OUTSIDE_CURRENT_065_BASELINE');
const {preUpgradeBarcode080EarlyVerified}=verifyRestoredArchiveMigrationPrefix(live,files,checksums);
if(live.length===62&&!preUpgradeBarcode080EarlyVerified)
 throw Error('A13_G20_LIVE_080_PREFIX_UNEXPECTED');
console.log(JSON.stringify({
  status:'LIVE_READ_ONLY_HISTORICAL_SOURCE_SHA256_PARITY_PASS',
  observedAtUtc:new Date().toISOString(),
  liveHistoricalLedgerEntries:live.length,
  independentBarcode080Recorded:preUpgradeBarcode080EarlyVerified,
  liveLastLedgerFilename:live.at(-1)?.filename,
  liveLastHistoricalMigration:files[60],
  reviewedCandidateEntries:files.length,
  forwardMigrationGap:files.length-live.length,
  immutableHistoricalChecksumsMatch:true,
  archiveWasIndependentlyRestored:false,
  privateMediaBytesCertified:false,
  achievedRpoCertified:false,
  productionDatabaseChanged:false
}));
