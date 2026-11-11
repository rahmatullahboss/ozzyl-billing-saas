import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authenticateExternalSettlement,providerAuthenticationReadiness}
 from '../src/dealer/provider-authentication-contract.js';
import {listProviderAuthRiskReadiness}
 from '../src/dealer/provider-auth-risk-repository.js';
import {loadProviderAuthRiskReadiness}
 from '../web/platform-dealers/provider-auth-risk-readiness-api.js';
import type {ControlTx} from '../src/dealer/dealer-repository.js';

const submission='11111111-1111-4111-8111-111111111111';
const proof='22222222-2222-4222-8222-222222222222';
const receipt='33333333-3333-4333-8333-333333333333';
const shop='44444444-4444-4444-8444-444444444444';
const row={
 submission_id:submission,proof_request_id:proof,receipt_id:receipt,shop_id:shop,
 submitted_at:'2026-11-10T12:00:00Z',
 review_status:'PENDING_REVIEW',last_reviewed_at:null,
 amount_matches:true,channel_matches:true,reference_matches:true,settled_at_matches:true,
 fingerprint_reused_across_requests:false,awaiting_more_than_seven_days:false,
 risk_status:'PENDING_INDEPENDENT_REVIEW',
 provider_adapter_status:'NOT_CONFIGURED',
 external_auth_status:'EXTERNAL_AUTH_NOT_PERFORMED',
 provider_api_verified:false,independently_accepted:false,
 dealer_earning_posted:false,payout_authorized:false
};
const bank=providerAuthenticationReadiness('BANK_TRANSFER');
const bkash=providerAuthenticationReadiness('BKASH_MERCHANT');
const page={
 items:[row],hasNext:false,nextCursor:null,
 sourceStatus:'OWNER_REVIEWED_AND_UNVERIFIED_METADATA_ONLY',
 bankAdapter:bank,bkashMerchantAdapter:bkash,
 externalProviderAuthenticated:false,independentProofAccepted:false,
 dealerCommissionPosted:false,payoutAuthorized:false
};
const respond=(status:number,data:unknown)=>new Response(JSON.stringify(data),
 {status,headers:{'content-type':'application/json'}});
async function mock<T>(res:unknown,task:()=>Promise<T>,code=200){
 const previous=globalThis.fetch;
 globalThis.fetch=async()=>respond(code,res);
 try{return await task();}finally{globalThis.fetch=previous;}
}
const tx=(rows:Record<string,unknown>[],observe?:(sql:string,p:unknown[])=>void)=>
 ({query:async(sql:string,p:unknown[])=>{observe?.(sql,p);
 return {rows,rowCount:rows.length};}} as unknown as ControlTx);

test('CP78 Bank and bKash provider authentication fail closed without official connector',()=>{
 for(const channel of ['BANK_TRANSFER','BKASH_MERCHANT'] as const){
   const state=providerAuthenticationReadiness(channel);
   assert.equal(state.adapterStatus,'NOT_CONFIGURED');
   assert.equal(state.externalAuthStatus,'EXTERNAL_AUTH_NOT_PERFORMED');
   assert.equal(state.officialProviderCredentialBound,false);
   assert.equal(state.cryptographicProviderResponseValidated,false);
   assert.equal(state.independentProofAccepted,false);
   assert.equal(state.payoutAuthorized,false);
   assert.equal(Object.isFrozen(state),true);
 }
 assert.throws(authenticateExternalSettlement,(e:unknown)=>{
   const err=e as Error&{code:string,statusCode:number};
   return err.code==='PROVIDER_AUTH_NOT_CONFIGURED'&&err.statusCode===503;
 });
 assert.throws(()=>providerAuthenticationReadiness('UNTRUSTED' as never),/Unsupported/);
});
test('CP78 DB queue read-only and omits original private SHA256/custody refs',async()=>{
 const result=await listProviderAuthRiskReadiness(tx([row],(sql,params)=>{
   assert.match(sql,/saas_settlement_provider_auth_readiness/);
   assert.doesNotMatch(sql,/private_custody_reference|evidence_sha256|bank_account/);
   assert.doesNotMatch(sql,/\bUPDATE\b|\bINSERT\b|\bDELETE\b/);
   assert.deepEqual(params,[null,21]);
 }),undefined,20);
 assert.deepEqual(result,page);
});
test('CP78 bounded cursor pagination and never payables on duplicate or revoked risk',async()=>{
 const second='55555555-5555-4555-8555-555555555555';
 const rows=[{...row,risk_status:'REVOKED_EVIDENCE',
   review_status:'REVOKE_EVIDENCE',last_reviewed_at:'2026-11-10T12:05:00Z'},
   {...row,submission_id:second,risk_status:'FINGERPRINT_REUSED_ACROSS_REQUESTS',
   fingerprint_reused_across_requests:true}];
 const r=await listProviderAuthRiskReadiness(tx(rows,(sql,params)=>{
   assert.match(sql,/LIMIT \$2/);
   assert.deepEqual(params,[null,2]);
 }),undefined,1);
 assert.equal(r.hasNext,true);assert.equal(r.nextCursor,submission);
 assert.equal(r.items[0].risk_status,'REVOKED_EVIDENCE');
 assert.equal(r.externalProviderAuthenticated,false);
});
test('CP78 strict browser GET parses only trusted risk and unconfigured provider adapters',async()=>{
 await mock(page,async()=>{
   const result=await loadProviderAuthRiskReadiness();
   assert.deepEqual(result,page);
 });
 await assert.rejects(loadProviderAuthRiskReadiness('bad'),/Invalid risk cursor/);
});
test('CP78 browser contract rejects forged paid, bank-verified, terminal and fingerprint risk',async()=>{
 const mutations=[
   {...page,externalProviderAuthenticated:true},
   {...page,independentProofAccepted:true},
   {...page,dealerCommissionPosted:true},
   {...page,payoutAuthorized:true},
   {...page,bankAdapter:{...bank,adapterStatus:'ACTIVE'}},
   {...page,bkashMerchantAdapter:{...bkash,cryptographicProviderResponseValidated:true}},
   {...page,bankAdapter:{...bank,channel:'BKASH_MERCHANT'}},
   {...page,items:[{...row,provider_api_verified:true}]},
   {...page,items:[{...row,payout_authorized:true}]},
   {...page,items:[{...row,risk_status:'PROVIDER_AUTHENTICATED'}]},
   {...page,items:[{...row,private_custody_reference:'secret'}]},
   {...page,items:[{...row,fingerprint_reused_across_requests:true}]},
   {...page,items:[{...row,review_status:'REVOKE_EVIDENCE'}]},
   {...page,hasNext:true,nextCursor:null}
 ];
 for(const altered of mutations)await mock(altered,
   async()=>assert.rejects(loadProviderAuthRiskReadiness()));
});
test('CP78 endpoint is strictly disabled and cannot infer verified settlement from 403/503',async()=>{
 await mock({code:'DEALER_NOT_AVAILABLE'},
   async()=>assert.rejects(loadProviderAuthRiskReadiness(),/disabled/),503);
 await mock({code:'FINANCE_PERMISSION_REQUIRED'},
   async()=>assert.rejects(loadProviderAuthRiskReadiness(),/Finance access denied/),403);
});
