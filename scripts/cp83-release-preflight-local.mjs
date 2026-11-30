/** CP83 combined Dealer + RI02/RI03 + POSNEXT source release gate.
 * LOCAL READ-ONLY; it never runs migration or deploys. Invoke with:
 *  CP83_SOURCE_QA_LOCAL_ONLY=YES CP83_EXPECTED_SHA=<exact HEAD> \
 *    node --import tsx scripts/cp83-release-preflight-local.mjs
 */
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MIGRATION_FILES,findMigrationNamespaceCollisions,
  assertMigrationNamespaceCompatible} from '../src/migration-manifest.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const expected=process.env.CP83_EXPECTED_SHA??'';
const fail=message=>{throw new Error('[CP83 PREFLIGHT] '+message);};
const sha=value=>createHash('sha256').update(value).digest('hex');
function git(args,{raw=false,allowFailure=false}={}){
  const r=spawnSync('git',args,{cwd:root,encoding:'utf8',timeout:15000,maxBuffer:5*1024*1024});
  if(r.status!==0&&!allowFailure)fail('git '+args[0]+': '+(r.stderr??'').slice(-500));
  if(r.status!==0)return null;
  return raw?r.stdout:r.stdout.trim();
}
if(process.env.CP83_SOURCE_QA_LOCAL_ONLY!=='YES'||process.env.CI||
    process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS||process.env.NODE_ENV==='production')
  fail('requires local-only nonproduction opt-in');
if(!/^[0-9a-f]{40}$/.test(expected)||git(['rev-parse','HEAD'])!==expected)
  fail('exact HEAD SHA does not match; cannot claim source tests on this code');
if(git(['status','--porcelain'])!=='')fail('dirty checkout is not release evidence');
for(const folder of [root,join(root,'web')]){
  for(const name of await readdir(folder)){
    if(name!=='.env.example'&&(name==='.env'||name.startsWith('.env.')))
      fail('dotenv files are not permitted in this isolated source preflight');
  }
}
const mainRef='origin/main';
const riRef='origin/integration/a00-ri02-ri03-main-sync-20261110';
const ri05Ref='origin/task/ri05-cogs-core-implementation-20261110';
const ri07Ref='origin/task/ri07-marketing-consent-core-20261110';
const branchRefs=[mainRef,riRef,ri05Ref,ri07Ref];
for(const ref of branchRefs)if(git(['rev-parse','--verify',ref],{allowFailure:true})===null)
  fail('required local Git ref not fetched '+ref);
if(git(['merge-base','--is-ancestor',mainRef,'HEAD'],{allowFailure:true})===null)
  fail('latest fetched main is not ancestor of candidate; re-sync before release QA');
const readManifest=ref=>{
  const contents=git(['show',ref+':src/migration-manifest.ts'],{raw:true});
  const match=/export const MIGRATION_FILES=\[([\s\S]*?)\]\s*as const/.exec(contents);
  if(!match)fail('manifest not parsed at '+ref);
  return [...match[1].matchAll(/'([0-9]{3}_[a-z0-9_]+\.sql)'/g)].map(x=>x[1]);
};
const main=readManifest(mainRef);
const ri=readManifest(riRef);
assert.equal(main.length,35,'latest main has new migration(s): renumber Dealer before any merge');
assert.equal(main.at(-1),'039_supplier_paid_return_receivables.sql');
assert.equal(ri.length,35,'A00 RI02/03 source should not have new schema migrations');
assert.equal(MIGRATION_FILES.length,49);
assert.deepEqual(MIGRATION_FILES.slice(0,35),main,'POSNEXT authoritative migration prefix changed');
assert.deepEqual(findMigrationNamespaceCollisions(MIGRATION_FILES,[]),[]);
assertMigrationNamespaceCompatible(MIGRATION_FILES,main);
const originalDealer=readManifest('origin/task/dealer-cp79-migration-namespace-restore-rehearsal-20261110');
assert.deepEqual(findMigrationNamespaceCollisions(MIGRATION_FILES,originalDealer)
  .map(x=>x.version),Array.from({length:14},(_,i)=>32+i));
for(const file of main){
  const target=await readFile(join(root,'sql',file),'utf8');
  const original=git(['show',mainRef+':sql/'+file],{raw:true});
  if(sha(target)!==sha(original))fail('historical applied POSNEXT migration changed '+file);
}
const riModules=[
 'shared/customer-intelligence-contract.ts',
 'shared/product-intelligence-contract.ts',
 'src/customer-intelligence-metrics.ts',
 'src/customer-intelligence-routes.ts',
 'src/customer-intelligence-service.ts',
 'src/retail/product-intelligence-routes.ts',
 'src/retail/product-intelligence-service.ts',
 'web/CustomerIntelligenceApi.ts',
 'web/CustomerIntelligencePanel.tsx',
 'web/CustomerIntelligencePanel.css',
 'web/retail/ProductIntelligencePanel.tsx',
 'web/retail/ProductIntelligencePanel.css'
];
for(const name of riModules){
  const selected=await readFile(join(root,name),'utf8');
  const approved=git(['show',riRef+':'+name],{raw:true});
  if(sha(selected)!==sha(approved))
    fail('RI02/RI03 independently reviewed source changed without re-review: '+name);
}
const branchSQL=ref=>(git(['ls-tree','-r','--name-only',ref,'sql'])??'')
  .split('\n').filter(n=>/^sql\/0(?:4|5)\d_[a-z0-9_]+\.sql$/.test(n));
const futureConflicts=[];
for(const ref of [ri05Ref,ri07Ref]){
  const files=branchSQL(ref);
  for(const path of files){
    const version=Number(path.slice(4,7));
    const current=MIGRATION_FILES.find(name=>Number(name.slice(0,3))===version);
    if(current)futureConflicts.push({source:ref,file:path,current});
  }
}
if(futureConflicts.length)fail('conflicting unfinished agent migration numbers: '+
  JSON.stringify(futureConflicts));
const api=await readFile(join(root,'src/app.ts'),'utf8');
const web=await readFile(join(root,'web/main.tsx'),'utf8');
const customers=await readFile(join(root,'web/CustomerManagement.tsx'),'utf8');
const publicRoutes=await readFile(join(root,'web/DealerPublicRoutes.tsx'),'utf8');
const provider=await readFile(join(root,'src/dealer/provider-authentication-contract.ts'),'utf8');
const checks=[
 ['Dealer literal default-OFF route',api.includes('registerDealerRoutes(app,{})')],
 ['RI02 backend registration',api.includes('registerProductIntelligenceRoutes(app)')],
 ['RI03 backend registration',api.includes('registerCustomerIntelligenceRoutes(app)')],
 ['RI02 Owner catalog panel',web.includes('<ProductIntelligencePanel key={shop.id')],
 ['RI03 Owner customer panel',customers.includes('{owner&&<CustomerIntelligencePanel')],
 ['HID rapid barcode listener retained',web.includes('pendingScans.current')&&web.includes('normalizeProductBarcode')],
 ['Dealer public application disabled',publicRoutes.includes('DEALER_APPLICATION_ENABLED=false')],
 ['Unpublished legal disabled',publicRoutes.includes('DEALER_LEGAL_PUBLISHED=false')],
 ['Verified contact disabled',publicRoutes.includes('DEALER_CONTACT_VERIFIED=false')],
 ['Bank/PSP authentication NOT_CONFIGURED',provider.includes("adapterStatus:'NOT_CONFIGURED'")]
];
for(const [name,passed] of checks)if(!passed)fail('source guard failed: '+name);
console.log(JSON.stringify({
  status:'CP83_SOURCE_PREFLIGHT_PASS',head:expected,
  mainSha:git(['rev-parse',mainRef]),
  riSourceSha:git(['rev-parse',riRef]),
  mainMigrations:main.length,combinedMigrations:MIGRATION_FILES.length,
  originalPosnextSqlByteParity:true,riModuleByteParity:true,
  oldDealerOnlyCollisionCount:14,
  unfinishedBranchMigrationNumberCollisions:futureConflicts,
  runtimeWiringGuards:checks.map(([name])=>name),
  paymentProviderVerified:false,earnedCommissionPayable:false,
  productionDataRestoreCertified:false,physicalPrinterScannerWitnessed:false,
  productionGO:false
}));
