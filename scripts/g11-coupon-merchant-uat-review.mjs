/**
 * Inspect offline G11 merchant physical UAT records. NO network/database,
 * no mutation, no real devices inspected, no customer/merchant PII printed.
 * This is evidence completeness ONLY, not a release signing tool.
 *
 * node scripts/g11-coupon-merchant-uat-review.mjs /secure/path/report.json <frozen-source-SHA>
 * node scripts/g11-coupon-merchant-uat-review.mjs --template <frozen-source-SHA>
 */
import assert from 'node:assert/strict';
import {lstat,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {
  G11_COUPON_UAT_IDS,inspectG11CouponMerchantUat
} from './a00-039-uat-contract.mjs';

const SHA=/^[a-f0-9]{40}$/;
const CANDIDATE='6eb09bfc6e04c4f671093dc115ab3ba78341c6f59f471288eb51d6b1a65048e6';
const template=(sha)=>({
  sourceSha:sha,candidate065Sha256:CANDIDATE,
  environment:'isolated-merchant-qa',
  performedAt:'',signedAt:'',
  siteLabel:'',ownerWitness:'',technician:'',
  signedAttestation:{reference:'',sha256:''},
  devices:['pos58','pos80','scanner','cutter'].map(type=>({
    type,model:'',connection:'',evidence:{reference:'',sha256:''}
  })),
  cases:[...G11_COUPON_UAT_IDS,
    ...(process.env.G11_ANDROID_UAT_REQUIRED==='YES'?
      ['G11_ANDROID_CAMERA_REAL_DEVICE']:[])
  ].map(id=>({
    id,kind:id.startsWith('G11_HW_')||
      id==='G11_ANDROID_CAMERA_REAL_DEVICE'?
      'physical-device':'authenticated-merchant-qa',
    status:'NOT_TESTED',performedAt:'',
    evidence:{reference:'',sha256:''},witnessInitials:''
  }))
});
let response;
try{
  const [file,sourceSha]=process.argv.slice(2);
  assert.match(sourceSha??'',SHA,'Frozen source SHA required');
  if(file==='--template'){
    console.log(JSON.stringify(template(sourceSha),null,2));
  }else{
    assert.equal(typeof file,'string');
    const path=resolve(file);
    // Evidence belongs outside tracked source and should never contain
    // credentials or raw customer data. Restrict to a regular small file.
    assert.ok(path.endsWith('.json')&&!path.includes('/node_modules/'),
      'Expected local JSON evidence manifest');
    const st=await lstat(path);
    assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.size>1&&
      st.size<=128*1024,'Not a safely bounded evidence file');
    const input=JSON.parse(await readFile(path,'utf8'));
    const evaluated=inspectG11CouponMerchantUat(input,{
      expectedSourceSha:sourceSha,
      requireAndroid:process.env.G11_ANDROID_UAT_REQUIRED==='YES'
    });
    response={
      ...evaluated,sourceSha,
      inspectionDoesNotVerifyEvidenceFiles:true,
      signedReleaseWindowApproved:false
    };
    if(evaluated.failures.length)process.exitCode=2;
    console.log(JSON.stringify(response));
  }
}catch(error){
  process.exitCode=2;
  response={
    status:'HOLD_G11_PHYSICAL_UAT_EVIDENCE_INVALID',
    // Do not forward arbitrary OS paths, JSON content or witness data.
    reason:error?.code==='ENOENT'?'EVIDENCE_FILE_NOT_FOUND':'INVALID_EVIDENCE_INPUT',
    certifiedPhysicalHardware:false,productionGo:false
  };
  console.log(JSON.stringify(response));
}
