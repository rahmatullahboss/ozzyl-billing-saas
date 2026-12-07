import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  createCommissionPreview,loadCommissionPreviews
} from '../web/platform-dealers/commission-eligibility-preview-api.js';
import {commissionPreviewInput} from '../src/dealer/commission-eligibility-preview-schema.js';
const source='11111111-1111-4111-8111-111111111111';
const id='22222222-2222-4222-8222-222222222222';
const dealer='33333333-3333-4333-8333-333333333333';
const shop='44444444-4444-4444-8444-444444444444';
const contract='55555555-5555-4555-8555-555555555555';
const input={
  allocationCandidateId:source,reason:'Synthetic checked contract eligibility only',
  requestKey:'cp66_preview_request_123456'
};
const receipt={
  previewId:id,allocationCandidateId:source,shopId:shop,dealerId:dealer,
  candidateGrossMinor:'12345',grossHalfFloorMinor:'6172',fractionalPaisaBps:5000,
  commissionRateBps:5000,commissionFloorMinor:'6172',commissionFractionalBps:5000,
  status:'ELIGIBILITY_PREVIEW',collectionVerified:false,earningPosted:false,
  payoutAuthorized:false
};
const response=(status:number,data:unknown)=>new Response(JSON.stringify(data),
  {status,headers:{'content-type':'application/json'}});
async function mocked<T>(handler:(url:string,options:RequestInit)=>Promise<Response>,
  task:()=>Promise<T>):Promise<T>{
  const before=globalThis.fetch;
  globalThis.fetch=async(url,options)=>handler(String(url),options??{});
  try{return await task();}finally{globalThis.fetch=before;}
}
test('strict preview input refuses user-selected dealer, money and commission rate',()=>{
  assert.equal(commissionPreviewInput.parse(input).allocationCandidateId,source);
  for(const forged of [
    {dealerId:dealer},{shopId:shop},{commissionMinor:'999999'},
    {commissionBps:10000},{payoutAuthorized:true},
    {sourcePaidAt:'2020-01-01T00:00:00Z'}
  ])assert.equal(commissionPreviewInput.safeParse({...input,...forged}).success,false);
});
test('preview POST uses only source ID, reason and key; exact odd-paisa 50% verified',async()=>{
  await mocked(async(url,options)=>{
    assert.equal(url,'/api/platform/dealer-commission-eligibility-previews');
    assert.equal(options.method,'POST');
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.cache,'no-store');
    assert.deepEqual(JSON.parse(String(options.body)),input);
    return response(201,receipt);
  },async()=>{
    const result=await createCommissionPreview(input);
    assert.equal(result.grossHalfFloorMinor,'6172');
    assert.equal(result.fractionalPaisaBps,5000);
    assert.equal(result.earningPosted,false);
  });
});
test('fake approved earnings, payout, wrong 50% or hidden financial fields are rejected',async()=>{
  const corrupt=[
    {...receipt,status:'EARNED'},
    {...receipt,collectionVerified:true},
    {...receipt,earningPosted:true},
    {...receipt,payoutAuthorized:true},
    {...receipt,grossHalfFloorMinor:'6173'},
    {...receipt,fractionalPaisaBps:0},
    {...receipt,dealerId:'invalid'},
    {...receipt,ledgerId:'extra-money'},
    {...receipt,allocationCandidateId:dealer}
  ];
  for(const v of corrupt)await mocked(async()=>response(201,v),
    async()=>assert.rejects(createCommissionPreview(input),/যাচাই হয়নি/));
});

test('published contract percent 12.5% uses new source-derived floor while 50% legacy column is unchanged',async()=>{
 const candidate={...receipt,commissionRateBps:1250,commissionFloorMinor:'1543',commissionFractionalBps:1250};
 await mocked(async()=>response(201,candidate),async()=>{
  const result=await createCommissionPreview(input);
  assert.equal(result.commissionFloorMinor,'1543');
  assert.equal(result.grossHalfFloorMinor,'6172');
  assert.equal(result.collectionVerified,false);
 });
 for(const patch of [{commissionFloorMinor:'1544'},{commissionFractionalBps:0},{commissionRateBps:10001},{commissionRateBps:12.5}])
  await mocked(async()=>response(201,{...candidate,...patch}),async()=>assert.rejects(createCommissionPreview(input),/যাচাই হয়নি/));
});

test('even poisha uses exact 50% with no remainder; forged half is denied',async()=>{
  await mocked(async()=>response(201,{
    ...receipt,candidateGrossMinor:'20000',grossHalfFloorMinor:'10000',fractionalPaisaBps:0,
    commissionFloorMinor:'10000',commissionFractionalBps:0
  }),async()=>assert.equal((await createCommissionPreview(input)).fractionalPaisaBps,0));
  await mocked(async()=>response(201,{
    ...receipt,candidateGrossMinor:'20000',grossHalfFloorMinor:'9999',fractionalPaisaBps:0,
    commissionFloorMinor:'10000',commissionFractionalBps:0
  }),async()=>assert.rejects(createCommissionPreview(input),/যাচাই হয়নি/));
});
test('bounded history validates exact 50% math, scope and no payable/collection fields',async()=>{
  const row={
    id,allocation_candidate_id:source,shop_id:shop,dealer_id:dealer,
    contract_id:contract,candidate_gross_minor:'12345',gross_half_floor_minor:'6172',
    fractional_paisa_bps:5000,commission_rate_bps:5000,
    commission_floor_minor:'6172',commission_fractional_bps:5000,
    created_at:'2026-11-09T12:00:00Z'
  };
  await mocked(async(url)=>{
    assert.equal(url,'/api/platform/dealer-commission-eligibility-previews?limit=20');
    return response(200,{
      items:[row],hasNext:false,nextCursor:null,
      collectionVerified:false,earningPosted:false,payoutAuthorized:false
    });
  },async()=>assert.equal((await loadCommissionPreviews()).items.length,1));
  for(const corrupt of [
    {items:[{...row,merchantPOSPayment:'private'}],hasNext:false,nextCursor:null,
      collectionVerified:false,earningPosted:false,payoutAuthorized:false},
    {items:[{...row,gross_half_floor_minor:'6173'}],hasNext:false,nextCursor:null,
      collectionVerified:false,earningPosted:false,payoutAuthorized:false},
    {items:[row],hasNext:false,nextCursor:null,
      collectionVerified:false,earningPosted:true,payoutAuthorized:false},
    {items:[],hasNext:true,nextCursor:null,
      collectionVerified:false,earningPosted:false,payoutAuthorized:false}
  ])await mocked(async()=>response(200,corrupt),
    async()=>assert.rejects(loadCommissionPreviews(),/যাচাই হয়নি/));
});
