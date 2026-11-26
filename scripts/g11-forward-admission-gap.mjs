/**
 * Read-only G11 migration dependency audit for Agent 6 / A00.
 * Neither reserves numbers nor modifies a migration manifest or any database.
 * Re-run whenever the canonical source changes; presence is NOT approval.
 */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const mandatory=[
  {path:'sql/candidates/agent09l_rewards_unreserved.sql',sha256:'8ba97d89ad5b390a0425a2a38bb8a508d724a41b90ef081c69df380f1c3398a7',purpose:'Loyalty accounts, reward events and reversals'},
  {path:'sql/candidates/agent09l_pricing_unreserved.sql',sha256:'1d1096872f6ffb850a80552fbcbb11c9cf4a247bd17c937d6d34de3caa523485',purpose:'Membership/wholesale immutable pricing'},
  {path:'sql/candidates/g11_coupon_eligibility_unreserved.sql',sha256:'7eee4375a524ac39c2364de831f7600516f267385a9361a898129298bdc87f2b',purpose:'Product/category/season coupon eligibility'}
];
const deferredMarketing=[
  {path:'sql/candidates/agent09m_g11_marketing_campaigns.sql',sha256:'1602bc5d661f6a10317db9caca6acd2966fa0a4a664fd19f3813e8429c0961ce'},
  {path:'sql/candidates/agent09m_g11_verified_marketing_m4.sql',sha256:'72ba5e36f01aa7c2dfbecfb07873374555b1feb10c4055b54d771d806803a027'},
  {path:'sql/candidates/agent09m_g11_campaign_completion_m5.sql',sha256:'62830f6b231a4a4df8e929d57fbd165dc646a31c2c412ebc09e1e317217d1b0a'}
];
export const G11_MANDATORY_SOURCES=mandatory;
export const G11_PROVIDER_DEPENDENT_SOURCES=deferredMarketing;
export function evaluateG11ForwardPackage(manifest){
  if(!Array.isArray(manifest.registered)||!Array.isArray(manifest.forward))
    throw Error('G11_FORWARD_MANIFEST_INVALID');
  const originals=new Set(manifest.registered.map(x=>x.filename));
  const sourceOrders=new Map();
  manifest.forward.forEach((x,i)=>{
    if(typeof x.sourcePath!=='string'||sourceOrders.has(x.sourcePath))
      throw Error('G11_FORWARD_SOURCE_IDENTITY_DUPLICATE_OR_INVALID');
    sourceOrders.set(x.sourcePath,i);
  });
  const couponLedgerPresent=originals.has('065_g11_coupon_financial_ledger.sql');
  const missingMandatory=mandatory.filter(x=>!sourceOrders.has(x.path)).map(x=>x.path);
  const missingMarketing=deferredMarketing.filter(x=>!sourceOrders.has(x.path)).map(x=>x.path);
  const positions=mandatory.map(x=>sourceOrders.get(x.path));
  const dependencyOrderValid=positions.every(x=>x===undefined) ||
    (positions.every(x=>x!==undefined)&&positions.every((x,i)=>i===0||x>positions[i-1]));
  const coreSourcesPresent=missingMandatory.length===0&&dependencyOrderValid&&couponLedgerPresent;
  // Even complete QA source coverage is not production-migration admission.
  return {
    status:coreSourcesPresent?'G11_CORE_SOURCES_PRESENT_ADMISSION_REVIEW_HOLD':'G11_CORE_FORWARD_ADMISSION_GAP_HOLD',
    sourceProposal:{registered:manifest.registered.length,forward:manifest.forward.length,
      total:manifest.registered.length+manifest.forward.length,
      approved:manifest.a00NumberReservationApproved===true,
      productionSqlAuthorized:manifest.productionSqlAuthorized===true},
    existingCouponLedger065:couponLedgerPresent,
    mandatoryCoreMissing:missingMandatory,
    dependencyOrderValid,
    providerDependentMarketingMissing:missingMarketing,
    providerActivityAuthorized:false,
    productionAdmissionCertified:false
  };
}
export function verifyPinnedG11Sources(base=root){
  for(const entry of [...mandatory,...deferredMarketing]){
    const sha=createHash('sha256').update(readFileSync(resolve(base,entry.path))).digest('hex');
    if(sha!==entry.sha256)throw Error('G11_CANDIDATE_SHA_DRIFT: '+entry.path);
  }
  return true;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  // The complete 230-source proposal supersedes the finance-only 222 review.
  // This remains an admission HOLD even with all G11 sources present.
  // An explicit historic packet can be audited without modifying SQL.
  const args=process.argv.slice(2);
  if(args.length>1||(args.length===1&&!/^--manifest=docs\/coordination\/tasks\/[A-Za-z0-9_-]+\.json$/.test(args[0])))
    throw Error('G11_MANIFEST_ARGUMENT_INVALID');
  const path=args.length?args[0].slice('--manifest='.length):
    'docs/coordination/tasks/AGENT6-COMPLETE-V1-FORWARD-MANIFEST-20261126.json';
  const manifest=JSON.parse(readFileSync(resolve(root,path),'utf8'));
  verifyPinnedG11Sources();
  const result=evaluateG11ForwardPackage(manifest);
  console.log(JSON.stringify(result));
  // A release preflight must fail closed, even if sources appear in a QA packet.
  process.exitCode=2;
}
