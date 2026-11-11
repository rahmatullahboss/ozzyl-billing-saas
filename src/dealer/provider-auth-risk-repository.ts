import type {ControlTx} from './dealer-repository.js';
import {providerAuthenticationReadiness} from './provider-authentication-contract.js';

/** CP78 source-of-truth risk from a read-only SQL security-barrier view.
 * Never expose the underlying digest, private archive ref or document body.
 */
export async function listProviderAuthRiskReadiness(
 tx:ControlTx,cursor:string|undefined,limit:number
){
 const r=await tx.query(
   'SELECT submission_id,proof_request_id,receipt_id,shop_id,'+
   'submitted_at,review_status,last_reviewed_at,'+
   'amount_matches,channel_matches,reference_matches,settled_at_matches,'+
   'fingerprint_reused_across_requests,awaiting_more_than_seven_days,'+
   'risk_status,provider_adapter_status,external_auth_status,'+
   'provider_api_verified,independently_accepted,dealer_earning_posted,payout_authorized '+
   'FROM saas_settlement_provider_auth_readiness '+
   'WHERE ($1::uuid IS NULL OR submission_id>$1::uuid) '+
   'ORDER BY submission_id LIMIT $2',
   [cursor??null,limit+1]
 );
 const hasNext=r.rows.length>limit;
 const items=r.rows.slice(0,limit);
 return {
   items,hasNext,nextCursor:hasNext?items.at(-1)?.submission_id??null:null,
   sourceStatus:'OWNER_REVIEWED_AND_UNVERIFIED_METADATA_ONLY' as const,
   bankAdapter:providerAuthenticationReadiness('BANK_TRANSFER'),
   bkashMerchantAdapter:providerAuthenticationReadiness('BKASH_MERCHANT'),
   externalProviderAuthenticated:false as const,
   independentProofAccepted:false as const,
   dealerCommissionPosted:false as const,
   payoutAuthorized:false as const
 };
}
