/**
 * A00 G10 integration/source-readiness audit. No DB, env changes, network or
 * provider access. A source mention is NOT finance reconciliation evidence.
 * This audit intentionally NEVER authorizes posting or production release.
 */
import {readFile} from 'node:fs/promises';

export const G10_FINANCIAL_REPORT_SURFACES=Object.freeze([
  'src/app.ts',
  'src/order-delivery-repository.ts',
  'src/report-event-export.ts',
  'src/report-cashflow.ts',
  'src/customer-routes.ts',
  'src/retail/analytics-service.ts',
  'src/retail/ri06-verified-margin-service.ts'
]);

export function auditG10ReleaseScope(sources){
  const app=sources['src/app.ts']??'';
  const manifest=sources['src/migration-manifest.ts']??'';
  const missingFinancialClassifiers=G10_FINANCIAL_REPORT_SURFACES.filter(
    path=>!String(sources[path]??'').includes('EXCHANGE_CREDIT'));
  const blockers=[];
  if(missingFinancialClassifiers.length)blockers.push('NONCASH_REPORT_EXPORT_CLASSIFICATION_INCOMPLETE');
  if(app.includes('registerG10AtomicExchangeRoutes('))
    blockers.push('G10_POSTING_ROUTE_MOUNTED_BEFORE_FINANCIAL_CERTIFICATION');
  // Static review: a single registration under the explicit default-OFF
  // G12 HOLD flag is different from an unguarded production route.
  // Fail closed for duplicate registrations or malformed/missing flag guards.
  const g12Registrations=[...app.matchAll(/\bregisterG12ExpiryRoutes\s*\(\s*app\s*,/g)];
  const g12Gates=[...app.matchAll(/\bif\s*\(\s*process\.env\.OZZYL_G12_HOLD_ENABLED\s*===\s*['"]true['"]\s*\)\s*\{/g)];
  let g12Guarded=false;
  if(g12Registrations.length===1&&g12Gates.length===1){
    const open=app.indexOf('{',g12Gates[0].index);
    let depth=0;
    for(let i=open;i<app.length;i++){
      if(app[i]==='{')depth++;
      else if(app[i]==='}'){
        depth--;
        if(depth===0){
          g12Guarded=g12Registrations[0].index>open&&g12Registrations[0].index<i;
          break;
        }
      }
    }
  }
  if(g12Registrations.length>0&&!g12Guarded)
    blockers.push('G12_PURGE_ROUTE_MOUNTED_BEFORE_RETENTION_APPROVAL');
  if(manifest.includes('079_g10_non_cash_exchange_allocation.sql'))
    blockers.push('G10_079_MIGRATION_REGISTERED_BEFORE_RELEASE_REVIEW');
  if(manifest.includes('070_g12_held_carts.sql'))
    blockers.push('G12_070_MIGRATION_REGISTERED_BEFORE_AUTH_REVIEW');
  if(!String(sources['src/commerce/exchange-canonical-writer-ports.ts']??'')
      .includes("EXCHANGE_CREDIT"))
    blockers.push('G10_CANONICAL_EXCHANGE_PORT_MISSING');
  return Object.freeze({
    status:'G10_G12_RELEASE_HOLD',sourceOnly:true,
    canonicalFinancialWritersKept:true,financialEventsReadFromProduction:false,
    financialReportSurfacesReviewed:G10_FINANCIAL_REPORT_SURFACES.length,
    missingFinancialClassifiers,
    blockedConditions:blockers,
    externalFinanceProviderCertified:false,
    actualExchangeCreditPostingEnabled:false,
    effectiveProductionPermissionsCertified:false,
    productionGo:false
  });
}

if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
  const paths=[...new Set([...G10_FINANCIAL_REPORT_SURFACES,
    'src/migration-manifest.ts','src/commerce/exchange-canonical-writer-ports.ts'])];
  const pairs=await Promise.all(paths.map(async path=>[path,
    await readFile(new URL('../'+path,import.meta.url),'utf8')]));
  const result=auditG10ReleaseScope(Object.fromEntries(pairs));
  console.log(JSON.stringify(result));
  // Source coverage alone cannot prove the true financial accounting.
  process.exitCode=2;
}
