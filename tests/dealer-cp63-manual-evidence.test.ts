import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {
  createManualClaim,reviewManualEvidence,loadManualClaims,fingerprintEvidence
} from '../web/platform-dealers/manual-evidence-admin-api.js';
import {manualClaimInput,manualReviewInput} from '../src/dealer/manual-evidence-schema.js';
const shop='11111111-1111-4111-8111-111111111111';
const claimId='22222222-2222-4222-8222-222222222222';
const user='33333333-3333-4333-8333-333333333333';
const reviewer='44444444-4444-4444-8444-444444444444';
const sha='a'.repeat(64);
const body={
  shopId:shop,paymentChannel:'BKASH_MERCHANT' as const,
  externalReference:'Cp63Ref001',amountMinor:'12345',
  paidAt:'2026-11-09T07:50:00Z',
  subscriptionFrom:'2026-11-01',subscriptionTo:'2026-12-01',
  statementSha256:sha,reason:'Proof recorded, not collection verified',
  requestKey:'synthetic_cp63_key_123456'
};
const review={
  decision:'EVIDENCE_CHECKED' as const,
  confirmedExternalReference:'CP63REF001',confirmedAmountMinor:'12345',
  reviewedStatementSha256:'b'.repeat(64),
  reason:'Checked independent merchant statement, still unverified finance',
  requestKey:'synthetic_cp63_review_123456'
};
const response=(status:number,payload:unknown)=>new Response(JSON.stringify(payload),
  {status,headers:{'content-type':'application/json'}});
async function mocked<T>(handler:(url:string,init:RequestInit)=>Promise<Response>,
  callback:()=>Promise<T>):Promise<T>{
  const before=globalThis.fetch;
  globalThis.fetch=async (url,init)=>handler(String(url),init??{});
  try{return await callback();}finally{globalThis.fetch=before;}
}
test('manual bKash reference normalized, signed origin POST, PENDING-only receipt',async()=>{
  const parsed=manualClaimInput.parse(body);
  assert.equal(parsed.externalReference,'CP63REF001');
  await mocked(async(url,init)=>{
    assert.equal(url,'/api/platform/manual-subscription-claims');
    assert.equal(init.method,'POST');
    assert.equal(init.credentials,'same-origin');
    assert.equal(init.cache,'no-store');
    assert.equal((init.headers as Record<string,string>)['x-ozzyl-client'],'1');
    const submitted=JSON.parse(String(init.body));
    assert.equal(submitted.externalReference,'CP63REF001');
    assert.equal(submitted.amountMinor,'12345');
    assert.equal(submitted.statementSha256,sha);
    assert.equal(JSON.stringify(submitted).includes('fileBytes'),false);
    return response(201,{claimId,status:'PENDING',collectionVerified:false,commissionPosted:false});
  },async()=>assert.equal((await createManualClaim({...parsed})).status,'PENDING'));
});
test('manual claim receipt never accepts verified/money status or hidden fields',async()=>{
  const rejects=[
    {claimId,status:'VERIFIED',collectionVerified:false,commissionPosted:false},
    {claimId,status:'PENDING',collectionVerified:true,commissionPosted:false},
    {claimId,status:'PENDING',collectionVerified:false,commissionPosted:true},
    {claimId,status:'PENDING',collectionVerified:false,commissionPosted:false,commissionMinor:'6000'},
    {claimId:'not-uuid',status:'PENDING',collectionVerified:false,commissionPosted:false},
  ];
  for(const bad of rejects)await mocked(async()=>response(201,bad),
    async()=>assert.rejects(createManualClaim(body),/যাচাই করা যায়নি/));
});
test('separate review confirms exact reference/amount and refuses fake verified status',async()=>{
  const parsed=manualReviewInput.parse({...review,confirmedExternalReference:'cp63ref001'});
  assert.equal(parsed.confirmedExternalReference,'CP63REF001');
  await mocked(async(url,init)=>{
    assert.equal(url,'/api/platform/manual-subscription-claims/'+claimId+'/review');
    assert.equal(init.method,'POST');
    const submitted=JSON.parse(String(init.body));
    assert.equal(submitted.confirmedExternalReference,'CP63REF001');
    assert.equal(submitted.confirmedAmountMinor,'12345');
    return response(201,{claimId,reviewId:reviewer,status:'EVIDENCE_CHECKED',
      collectionVerified:false,commissionPosted:false});
  },async()=>assert.equal((await reviewManualEvidence(claimId,parsed)).status,'EVIDENCE_CHECKED'));
  for(const payload of [
    {claimId,reviewId:reviewer,status:'VERIFIED',collectionVerified:false,commissionPosted:false},
    {claimId,reviewId:reviewer,status:'EVIDENCE_CHECKED',collectionVerified:true,commissionPosted:false},
    {claimId,reviewId:reviewer,status:'EVIDENCE_CHECKED',collectionVerified:false,commissionPosted:true},
    {claimId:shop,reviewId:reviewer,status:'EVIDENCE_CHECKED',collectionVerified:false,commissionPosted:false}
  ])await mocked(async()=>response(201,payload),
    async()=>assert.rejects(reviewManualEvidence(claimId,review),/যাচাই করা যায়নি/));
});
test('claim inbox validates only bounded minimal data, never fake paid/commission metrics',async()=>{
  const item={id:claimId,shop_id:shop,payment_channel:'BKASH_MERCHANT',
    external_reference:'CP63REF001',amount_minor:'12345',paid_at:'2026-11-09T07:50:00Z',
    subscription_from:'2026-11-01',subscription_to:'2026-12-01',
    statement_sha256:sha,created_by:user,created_at:'2026-11-09T07:51:00Z',
    status:'PENDING',reviewer_id:null,reviewed_at:null
  };
  await mocked(async(url)=>{
    assert.equal(url,'/api/platform/manual-subscription-claims?limit=20');
    return response(200,{items:[item],hasNext:false,nextCursor:null,
      collectionVerified:false,commissionPosted:false});
  },async()=>assert.equal((await loadManualClaims()).items.length,1));
  for(const bad of [
    {items:[{...item,merchantPOSInvoice:'private'}],hasNext:false,nextCursor:null,collectionVerified:false,commissionPosted:false},
    {items:[item],hasNext:false,nextCursor:null,collectionVerified:true,commissionPosted:false},
    {items:[],hasNext:true,nextCursor:null,collectionVerified:false,commissionPosted:false}
  ])await mocked(async()=>response(200,bad),
    async()=>assert.rejects(loadManualClaims(),/যাচাই করা যায়নি/));
});
test('local PNG/JPG/PDF evidence SHA fingerprints exact bytes, fake extension denied',async()=>{
  const png=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3,4]);
  const f=new File([png],'bank-proof.png',{type:'image/png'});
  assert.equal(await fingerprintEvidence(f),createHash('sha256').update(png).digest('hex'));
  for(const fake of [
    new File([png],'bank-proof.pdf',{type:'application/pdf'}),
    new File([new Uint8Array([1,2,3,4,5,6,7,8])],'bank-proof.png',{type:'image/png'}),
    new File([new Uint8Array(5*1024*1024+1)],'bank-proof.png',{type:'image/png'})
  ])await assert.rejects(fingerprintEvidence(fake),/প্রমাণ ফাইল|PNG, JPG|৫ MB/);
});
test('manual claim payload blocks invalid money, period and extra gateway fields',()=>{
  for(const invalid of [
    {...body,amountMinor:'0'},
    {...body,amountMinor:'-1'},
    {...body,amountMinor:'1.99'},
    {...body,subscriptionFrom:'2026-12-01',subscriptionTo:'2026-11-01'},
    {...body,approvedGatewayToken:'pretend-token'}
  ])assert.equal(manualClaimInput.safeParse(invalid).success,false);
});
