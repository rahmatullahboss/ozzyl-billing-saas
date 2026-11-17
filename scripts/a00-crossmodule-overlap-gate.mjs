/**
 * A00 read-only cross-module merge overlap gate. No merge, DB, shell interpolation
 * or mutation. Shared touch != actual textual conflict: ALL shared writes require
 * human domain review. A zero-overlap result is not a release certification.
 *
 * Usage:
 *   node scripts/a00-crossmodule-overlap-gate.mjs
 *   node scripts/a00-crossmodule-overlap-gate.mjs --strict
 */
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export const ELECTRONICS='origin/integration/a00-electronics-mus-lineage-audit-20261117';
export const OTHER='origin/integration/a00-non-electronics-final-20261116';
export const PINNED_BASE='58977612f274a9f42e10a4d84e90714545a99ad2';
export const CRITICAL_PATHS=new Set([
  'src/migration-manifest.ts',
  'src/app.ts',
  'src/order-delivery-schema.ts',
  'src/order-delivery-repository.ts',
  'src/order-delivery-routes.ts',
  'src/retail/purchase-schema.ts',
  'web/BillingWorkspace.tsx',
  'web/main.tsx',
  'web/TrackedCheckout.tsx',
  'web/retail/PartialReturnDialog.tsx',
  'web/retail/SupplierPurchases.tsx'
]);

function git(...args){
  return execFileSync('git',args,{encoding:'utf8',maxBuffer:8*1024*1024}).trim();
}
export function classify(path){
  if(path==='src/migration-manifest.ts'||path.startsWith('sql/'))return 'SCHEMA_AND_CHECKSUM';
  if(path.startsWith('src/order-')||path.startsWith('src/retail/')||
    path==='src/app.ts'||path.startsWith('src/commerce/'))return 'CANONICAL_FINANCE_STOCK';
  if(path.startsWith('web/')||path.startsWith('android/'))return 'CLIENT_UI_ANDROID';
  if(path.startsWith('tests/')||path.startsWith('scripts/'))return 'QA_RUNNER';
  return 'OTHER_SHARED';
}
export function analyzeOverlaps(base,others,electronics){
  const current=new Set(others);
  const shared=[...new Set(electronics)].filter(p=>current.has(p)).sort();
  const critical=shared.filter(p=>CRITICAL_PATHS.has(p));
  const groups={};
  for(const path of shared)(groups[classify(path)]??=[]).push(path);
  return {
    status:critical.length?'HOLD_SHARED_CANONICAL_WRITERS':'SHARED_FILES_REQUIRE_INDEPENDENT_REVIEW',
    base,counts:{nonElectronics:new Set(others).size,electronics:new Set(electronics).size,
      shared:shared.length,critical:critical.length},
    critical,groups,
    conditions:[
      'Shared-touch files are NOT necessarily Git textual conflicts; independently inspect actual merge conflicts',
      'Reconcile MUS selected selling-unit snapshot AND Electronics exact serial on one canonical checkout writer',
      'Keep physical refund and post-return stock conservation in existing single writers',
      'Preserve per-product pharmacy batch custody AND serial GRN evidence without double receipt',
      'Unify serial/EMI and MUS UI props and fail-closed server-side validation',
      'Resolve 087-092 SQL collisions only after all installed applied-ledger checks',
      'Verify combined PG18 fresh/upgrade/replay, six native shards, two-shop RBAC, Web/Android on exact SHA'
    ],
    mutation:'NONE',
    certified:false
  };
}
export function inspectGitRefs(other=OTHER,electronics=ELECTRONICS){
  const base=git('merge-base',other,electronics);
  if(base!==PINNED_BASE)
    throw Error('UNEXPECTED_ANCESTRY: stop and refresh source lineage');
  const files=(ref)=>git('diff','--name-only',base,ref,'--').split('\n').filter(Boolean);
  return {
    refs:{nonElectronics:other,electronics,base},
    ...analyzeOverlaps(base,files(other),files(electronics))
  };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const strict=process.argv.includes('--strict');
  try{
    const result=inspectGitRefs();
    process.stdout.write(JSON.stringify(result,null,2)+'\n');
    if(strict&&result.counts.critical>0)process.exitCode=2;
  }catch(e){
    process.stderr.write('CROSSMODULE_OVERLAP_AUDIT_FAILED '+String(e)+'\n');
    process.exitCode=1;
  }
}
