import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {G10_FINANCIAL_REPORT_SURFACES,auditG10ReleaseScope}
  from '../scripts/a00-audit-g10-release-scope.mjs';

async function sources(){
 const paths=[...new Set([...G10_FINANCIAL_REPORT_SURFACES,
   'src/migration-manifest.ts','src/commerce/exchange-canonical-writer-ports.ts'])];
 return Object.fromEntries(await Promise.all(paths.map(async path=>[
   path,await readFile(new URL('../'+path,import.meta.url),'utf8')
 ])));
}
test('G10 report source coverage is complete but release remains HOLD until real acceptance',async()=>{
 const r=auditG10ReleaseScope(await sources());
 assert.equal(r.status,'G10_G12_RELEASE_HOLD');
 assert.equal(r.sourceOnly,true);
 assert.equal(r.productionGo,false);
 assert.equal(r.actualExchangeCreditPostingEnabled,false);
 assert.deepEqual(r.missingFinancialClassifiers,[]);
 assert.equal(r.blockedConditions.includes('NONCASH_REPORT_EXPORT_CLASSIFICATION_INCOMPLETE'),false);
 assert.equal(r.financialReportSurfacesReviewed,7);
 assert.equal(r.externalFinanceProviderCertified,false);
 assert.equal(r.effectiveProductionPermissionsCertified,false);
 assert.equal(r.blockedConditions.includes('G10_POSTING_ROUTE_MOUNTED_BEFORE_FINANCIAL_CERTIFICATION'),false);
 assert.equal(r.blockedConditions.includes('G10_079_MIGRATION_REGISTERED_BEFORE_RELEASE_REVIEW'),false);
 assert.equal(r.blockedConditions.includes('G12_070_MIGRATION_REGISTERED_BEFORE_AUTH_REVIEW'),false);
 assert.equal(r.blockedConditions.includes('G12_PURGE_ROUTE_MOUNTED_BEFORE_RETENTION_APPROVAL'),false);
});
test('G10 audit flags forbidden premature 070/079 registration and routes without permitting posting',async()=>{
 const s=await sources();
 const bad={...s,
   'src/app.ts':s['src/app.ts']+'\nregisterG10AtomicExchangeRoutes(app,deps);\nregisterG12ExpiryRoutes(app,deps);',
   'src/migration-manifest.ts':s['src/migration-manifest.ts']+
     '\n070_g12_held_carts.sql\n079_g10_non_cash_exchange_allocation.sql'
 };
 const r=auditG10ReleaseScope(bad);
 for(const label of ['G10_POSTING_ROUTE_MOUNTED_BEFORE_FINANCIAL_CERTIFICATION',
   'G12_PURGE_ROUTE_MOUNTED_BEFORE_RETENTION_APPROVAL',
   'G10_079_MIGRATION_REGISTERED_BEFORE_RELEASE_REVIEW',
   'G12_070_MIGRATION_REGISTERED_BEFORE_AUTH_REVIEW'])
   assert.ok(r.blockedConditions.includes(label),label);
 assert.equal(r.productionGo,false);
});
test('G10 source keyword coverage never pretends to certify financial report correctness',async()=>{
 const s=await sources();
 const copy={...s};
 for(const path of G10_FINANCIAL_REPORT_SURFACES)
   copy[path]+='\n// EXCHANGE_CREDIT: example only, no accounting change';
 const r=auditG10ReleaseScope(copy);
 assert.equal(r.missingFinancialClassifiers.length,0);
 assert.equal(r.productionGo,false);
 assert.equal(r.externalFinanceProviderCertified,false);
});
