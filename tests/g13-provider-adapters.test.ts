import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {G13_ACTIVE_PROVIDER_ADAPTERS,G13ProviderDisabledError,G13ProviderEvidenceError,
  authenticateG13ProviderWebhook,type G13OfficialProviderAdapter,
  type G13ProviderActivation} from '../src/retail/g13-provider-adapters.js';

const shop1='11111111-1111-4111-8111-111111111111';
const shop2='22222222-2222-4222-8222-222222222222';
const config=(overrides:Partial<G13ProviderActivation>={}):G13ProviderActivation=>({
  shopId:shop1,providerCode:'MOCK',merchantAccountKey:'merchant-for-qa',
  approvedContractId:'QA-CONTRACT',credentialsReference:'LOCAL-FIXTURE',
  ownerApproved:true,externalMoneyMovementEnabled:false,enabled:true,...overrides
});
const event={
  eventId:'event-1',transactionReference:'txn-001',transactionKind:'PAYMENT' as const,
  status:'SUCCEEDED' as const,grossMinor:'12345',feeMinor:'100',currency:'BDT' as const,
  occurredAt:'2026-11-15T12:00:00Z',settlementReference:'settlement-1',
  merchantAccountKey:'merchant-for-qa'
};
const signature=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const adapter:G13OfficialProviderAdapter={
  providerCode:'MOCK',contractId:'QA-CONTRACT',
  async verifySignedWebhook({rawBody,headers,credentialsReference}){
    assert.equal(credentialsReference,'LOCAL-FIXTURE');
    // A test double only. NOT a real cryptographic provider implementation.
    return {valid:headers['x-qa-proof']===signature(rawBody),
      event:JSON.parse(new TextDecoder().decode(rawBody)) as unknown};
  }
};
function payload(value:unknown=event){
  const rawBody=new TextEncoder().encode(JSON.stringify(value));
  return {rawBody,headers:{'x-qa-proof':signature(rawBody)}};
}
test('No official provider adapters enabled',()=>{
  assert.equal(G13_ACTIVE_PROVIDER_ADAPTERS.size,0);
});
test('Provider activation fails closed without approved contract or owner',async()=>{
  const input=payload();
  for(const override of [
    {enabled:false},{ownerApproved:false},{approvedContractId:null},
    {credentialsReference:null},{providerCode:'WRONG'},{approvedContractId:'WRONG'}
  ]){
    await assert.rejects(authenticateG13ProviderWebhook(config(override),
      adapter,input.rawBody,input.headers),G13ProviderDisabledError);
  }
  await assert.rejects(authenticateG13ProviderWebhook(config(),
    undefined,input.rawBody,input.headers),G13ProviderDisabledError);
});
test('Authenticated QA event is evidence only; no financial posting',async()=>{
  const input=payload();
  const result=await authenticateG13ProviderWebhook(config(),
    adapter,input.rawBody,input.headers);
  assert.equal(result.providerVerified,true);
  assert.equal(result.evidenceClass,'AUTHENTICATED_PROVIDER_EVENT');
  assert.equal(result.moneyPosted,false);
  assert.equal(result.refundPosted,false);
  assert.equal(result.event.grossMinor,'12345');
  assert.equal(result.event.feeMinor,'100');
});
test('Bytes, identity, schema and authenticity are checked before evidence',async()=>{
  const input=payload();
  const altered=new TextEncoder().encode(JSON.stringify({...event,status:'FAILED'}));
  await assert.rejects(authenticateG13ProviderWebhook(config(),adapter,
    altered,input.headers),G13ProviderEvidenceError);
  await assert.rejects(authenticateG13ProviderWebhook(config(),adapter,
    input.rawBody,{}),G13ProviderEvidenceError);
  await assert.rejects(authenticateG13ProviderWebhook(config(),adapter,
    new Uint8Array(),{}),G13ProviderEvidenceError);
  for(const bad of [
    {...event,merchantAccountKey:'other'},
    {...event,providerVerified:true},
    {...event,status:'WRONG'},
    {...event,grossMinor:'0'},
    {...event,grossMinor:'1.99'},
    {...event,feeMinor:'0.01'},
    {...event,feeMinor:'9007199254740992'},
    {...event,currency:'USD'}
  ]){
    const x=payload(bad);
    await assert.rejects(authenticateG13ProviderWebhook(config(),adapter,
      x.rawBody,x.headers),G13ProviderEvidenceError);
  }
});
test('Replay identity is shop scoped; changed same-ID payload has different digest',async()=>{
  const a=payload();
  const first=await authenticateG13ProviderWebhook(config(),adapter,a.rawBody,a.headers);
  const repeated=await authenticateG13ProviderWebhook(config(),adapter,a.rawBody,a.headers);
  const other=await authenticateG13ProviderWebhook(config({shopId:shop2}),
    adapter,a.rawBody,a.headers);
  assert.equal(first.deduplicationKey,repeated.deduplicationKey);
  assert.notEqual(first.deduplicationKey,other.deduplicationKey);
  const b=payload({...event,status:'REVERSED'});
  const changed=await authenticateG13ProviderWebhook(config(),adapter,b.rawBody,b.headers);
  assert.equal(first.deduplicationKey,changed.deduplicationKey);
  assert.notEqual(first.eventSha256,changed.eventSha256);
});
test('Payment/refund success pending failed reversed are evidence states',async()=>{
  for(const status of ['SUCCEEDED','PENDING','FAILED','REVERSED'] as const){
    const p=payload({...event,status,transactionKind:'REFUND'});
    const result=await authenticateG13ProviderWebhook(config(),adapter,p.rawBody,p.headers);
    assert.equal(result.event.status,status);
    assert.equal(result.event.transactionKind,'REFUND');
    assert.equal(result.refundPosted,false);
  }
});
