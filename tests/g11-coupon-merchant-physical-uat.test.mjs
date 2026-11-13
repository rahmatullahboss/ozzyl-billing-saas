import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {
  G11_COUPON_UAT_IDS,inspectG11CouponMerchantUat
} from '../scripts/a00-039-uat-contract.mjs';

const SHA='19d94390d454e82f0f677f6158f8ebc1a34931ee';
const GOOD_TIME='2026-11-13T06:08:00+06:00';
const SIGN_TIME='2026-11-13T06:10:00+06:00';
const NOW=Date.parse('2026-11-13T06:12:00+06:00');
const ref=n=>({
  reference:'private-evidence/G11_'+n+'_'+randomUUID().slice(0,8)+'.jpg',
  sha256:'c'.repeat(64)
});
const device=type=>({
  type,model:'TestModel-Physical-'+type,connection:'USB or BLE',
  evidence:ref('device_'+type)
});
const sample=()=>({
  sourceSha:SHA,
  candidate065Sha256:'6eb09bfc6e04c4f671093dc115ab3ba78341c6f59f471288eb51d6b1a65048e6',
  environment:'isolated-merchant-qa',
  performedAt:GOOD_TIME,signedAt:SIGN_TIME,
  siteLabel:'Synthetic merchant location',
  ownerWitness:'Test merchant witness',technician:'Test QA operator',
  signedAttestation:ref('signed_attestation'),
  devices:['pos58','pos80','scanner','cutter'].map(device),
  cases:G11_COUPON_UAT_IDS.map(id=>({
    id,kind:id.startsWith('G11_HW_')?
      'physical-device':'authenticated-merchant-qa',
    status:'PASS',performedAt:GOOD_TIME,
    evidence:ref(id),witnessInitials:'QA'
  }))
});
const audit=(data,overrides={})=>inspectG11CouponMerchantUat(data,{
  now:NOW,expectedSourceSha:SHA,...overrides
});
test('G11 physical UAT is a non-certifying evidence-completeness review',()=>{
  const s=sample(),r=audit(s);
  assert.equal(r.status,'G11_PHYSICAL_UAT_EVIDENCE_COMPLETE_PENDING_INDEPENDENT_REVIEW');
  assert.equal(r.casesVerified,G11_COUPON_UAT_IDS.length);
  assert.equal(r.certifiedPhysicalHardware,false);
  assert.equal(r.humanAuthenticityReviewed,false);
  assert.equal(r.couponPostingAuthorized,false);
  assert.equal(r.productionGo,false);
});
test('missing witness, attestation, bad artifact hash or device never passes',()=>{
  for(const mutator of [
    x=>{x.ownerWitness='';},
    x=>{x.signedAttestation={reference:'private-evidence/proof.jpg',sha256:'INVALID'};},
    x=>{x.devices=x.devices.filter(d=>d.type!=='pos80');},
    x=>{x.devices[0].evidence.sha256='INVALID';},
    x=>{x.devices[0].connection='';},
  ]){
    const x=sample();mutator(x);
    assert.equal(audit(x).status,'HOLD_G11_PHYSICAL_UAT_EVIDENCE_INVALID');
  }
});
test('wrong SQL pin, unverified source SHA or unapproved test environment blocks',()=>{
  for(const mutator of [
    x=>{x.sourceSha='0'.repeat(40);},
    x=>{x.candidate065Sha256='a'.repeat(64);},
    x=>{x.environment='production';},
  ]){
    const x=sample();mutator(x);
    assert.ok(audit(x).failures.length>0);
  }
  assert.ok(audit(sample(),{expectedSourceSha:'bad'}).failures.includes(
    'EXACT_RELEASE_SOURCE_SHA_MISMATCH'));
});
test('every physical and authenticated merchant case needs witness, artifact, kind and PASS',()=>{
  for(const mutator of [
    x=>{x.cases.pop();},
    x=>{x.cases.push({...x.cases[0]});},
    x=>{x.cases[0].kind='authenticated-merchant-qa';},
    x=>{x.cases[4].kind='physical-device';},
    x=>{x.cases[2].status='SKIPPED';},
    x=>{x.cases[5].evidence=null;},
    x=>{x.cases[6].witnessInitials='';},
  ]){
    const x=sample();mutator(x);
    assert.equal(audit(x).status,'HOLD_G11_PHYSICAL_UAT_EVIDENCE_INVALID');
  }
});
test('future dates, inverted attestation time and malformed Dhaka zone fail',()=>{
  const cases=[
    x=>{x.performedAt='2030-01-01T00:00:00+06:00';},
    x=>{x.signedAt='2026-11-12T20:00:00+06:00';},
    x=>{x.cases[1].performedAt='2026-11-13T00:00:00+00:00';},
  ];
  for(const mutate of cases){
    const x=sample();mutate(x);
    assert.equal(audit(x).status,'HOLD_G11_PHYSICAL_UAT_EVIDENCE_INVALID');
  }
});
test('Android camera physical gate is mandatory only for Android-included release',()=>{
  const x=sample();
  assert.ok(audit(x,{requireAndroid:true}).failures.includes(
    'G11_CASE_NOT_RECORDED_G11_ANDROID_CAMERA_REAL_DEVICE'));
  x.cases.push({
    id:'G11_ANDROID_CAMERA_REAL_DEVICE',kind:'physical-device',
    status:'PASS',performedAt:GOOD_TIME,
    evidence:ref('android_camera'),witnessInitials:'QA'
  });
  assert.equal(audit(x,{requireAndroid:true}).status,
    'G11_PHYSICAL_UAT_EVIDENCE_COMPLETE_PENDING_INDEPENDENT_REVIEW');
  assert.equal(audit(x).status,'HOLD_G11_PHYSICAL_UAT_EVIDENCE_INVALID');
});
test('CLI outputs no PII and no claimed hardware success for incomplete report',async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'g11-coupon-uat-test-'));
  try{
    const source=sample();
    source.ownerWitness='PRIVATE_FULL_PERSON_NAME_DO_NOT_LOG';
    source.cases[0].status='NOT_TESTED';
    const file=join(tmp,'report.json');
    await writeFile(file,JSON.stringify(source));
    const r=spawnSync(process.execPath,[
      new URL('../scripts/g11-coupon-merchant-uat-review.mjs',import.meta.url).pathname,
      file,SHA
    ],{encoding:'utf8'});
    assert.equal(r.status,2);
    const output=JSON.parse(r.stdout.trim());
    assert.equal(output.productionGo,false);
    assert.equal(output.certifiedPhysicalHardware,false);
    assert.ok(!r.stdout.includes('PRIVATE_FULL_PERSON_NAME_DO_NOT_LOG'));
  }finally{await rm(tmp,{recursive:true,force:true});}
});
