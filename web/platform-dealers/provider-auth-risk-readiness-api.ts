import {z} from 'zod';

const uuid=z.string().uuid();
const no=z.literal(false);
const adapter=z.strictObject({
 channel:z.enum(['BANK_TRANSFER','BKASH_MERCHANT']),
 adapterStatus:z.literal('NOT_CONFIGURED'),
 externalAuthStatus:z.literal('EXTERNAL_AUTH_NOT_PERFORMED'),
 officialProviderCredentialBound:no,
 cryptographicProviderResponseValidated:no,
 independentProofAccepted:no,
 dealerEarningPosted:no,
 payoutAuthorized:no
});
const risk=z.enum([
 'REVOKED_EVIDENCE','REJECTED_EVIDENCE',
 'FINGERPRINT_REUSED_ACROSS_REQUESTS','CLAIM_METADATA_MISMATCH',
 'PENDING_INDEPENDENT_REVIEW','STALE_UNAUTHENTICATED_EVIDENCE',
 'HELD_AWAITING_PROVIDER_AUTH'
]);
const review=z.enum([
 'PENDING_REVIEW','HOLD_FOR_PROVIDER_AUTHENTICATION',
 'REJECT_EVIDENCE','REVOKE_EVIDENCE'
]);
const item=z.strictObject({
 submission_id:uuid,proof_request_id:uuid,receipt_id:uuid,shop_id:uuid,
 submitted_at:z.iso.datetime({offset:true}),
 review_status:review,last_reviewed_at:z.iso.datetime({offset:true}).nullable(),
 amount_matches:z.boolean(),channel_matches:z.boolean(),
 reference_matches:z.boolean(),settled_at_matches:z.boolean(),
 fingerprint_reused_across_requests:z.boolean(),
 awaiting_more_than_seven_days:z.boolean(),
 risk_status:risk,
 provider_adapter_status:z.literal('NOT_CONFIGURED'),
 external_auth_status:z.literal('EXTERNAL_AUTH_NOT_PERFORMED'),
 provider_api_verified:no,independently_accepted:no,
 dealer_earning_posted:no,payout_authorized:no
}).superRefine((v,ctx)=>{
 if((v.review_status==='PENDING_REVIEW')!==(v.last_reviewed_at===null))
   ctx.addIssue({code:'custom',message:'Review timestamp invalid'});
 if(v.review_status==='REVOKE_EVIDENCE'&&v.risk_status!=='REVOKED_EVIDENCE'||
    v.review_status==='REJECT_EVIDENCE'&&v.risk_status!=='REJECTED_EVIDENCE')
   ctx.addIssue({code:'custom',message:'Terminal disposition ignored'});
 if(v.fingerprint_reused_across_requests&&
   !['REVOKED_EVIDENCE','REJECTED_EVIDENCE',
     'FINGERPRINT_REUSED_ACROSS_REQUESTS'].includes(v.risk_status))
   ctx.addIssue({code:'custom',message:'Cross-request fingerprint collision ignored'});
 if(v.review_status==='PENDING_REVIEW'&&v.risk_status==='HELD_AWAITING_PROVIDER_AUTH')
   ctx.addIssue({code:'custom',message:'Unreviewed evidence cannot be held'});
});
const page=z.strictObject({
 items:z.array(item).max(20),hasNext:z.boolean(),
 nextCursor:uuid.nullable(),
 sourceStatus:z.literal('OWNER_REVIEWED_AND_UNVERIFIED_METADATA_ONLY'),
 bankAdapter:adapter,
 bkashMerchantAdapter:adapter,
 externalProviderAuthenticated:no,independentProofAccepted:no,
 dealerCommissionPosted:no,payoutAuthorized:no
}).superRefine((v,ctx)=>{
 if(v.bankAdapter.channel!=='BANK_TRANSFER'||
    v.bkashMerchantAdapter.channel!=='BKASH_MERCHANT')
   ctx.addIssue({code:'custom',message:'Adapter/channel mismatch'});
 if(v.hasNext?(!v.items.length||v.nextCursor!==v.items.at(-1)?.submission_id):
    v.nextCursor!==null)
   ctx.addIssue({code:'custom',message:'Invalid risk cursor'});
});
export type ProviderRiskRow=z.infer<typeof item>;
export type ProviderRiskPage=z.infer<typeof page>;
export async function loadProviderAuthRiskReadiness(cursor?:string):Promise<ProviderRiskPage>{
 if(cursor&&!uuid.safeParse(cursor).success)throw new Error('Invalid risk cursor');
 let response:Response;
 try{
   response=await fetch('/api/platform/saas-provider-auth-risk-readiness?limit=20'+
     (cursor?'&cursor='+cursor:''),{
     method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',
     headers:{Accept:'application/json','x-ozzyl-client':'1'}
   });
 }catch{throw new Error('Risk review unavailable; no provider authentication was performed.');}
 if(!response.ok)throw new Error(
   response.status===503?'Risk feature or provider readiness gate disabled.':
   response.status===401||response.status===403?'Finance access denied.':
   'Risk evidence unavailable; do not treat any settlement as verified.');
 const result=page.parse(await response.json() as unknown);
 if(result.hasNext&&result.nextCursor===cursor)throw new Error('Nonadvancing risk cursor');
 return result;
}
