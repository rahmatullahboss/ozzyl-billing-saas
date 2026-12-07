import type {ControlTx} from './dealer-repository.js';

/** Read-only, owner-certified INTERNAL sources. This is NOT a provider-API
 * verified collection or a Dealer earning. Never joins merchant POS money.
 * The CP66 preview was created at a CLAIMED payment time: re-check the full
 * signed attribution against CP68's owner-reviewed settlement timestamp.
 */
export async function listNetCommissionReadiness(
 tx:ControlTx,cursor:string|undefined,limit:number
){
 const result=await tx.query(
   'SELECT r.id AS receipt_id,r.allocation_candidate_id,a.id AS activation_id,'+
   'r.shop_id,p.id AS preview_id,p.dealer_id,p.commission_rate_bps,'+
   'r.received_minor::text AS gross_minor,'+
   'refunds.refunded_minor::text AS refunded_minor,'+
   'r.verified_settled_at,'+
   '(p.id IS NOT NULL AND x.id IS NOT NULL AND d.id IS NOT NULL AND '+
   "d.status='ACTIVE' AND c.status='SIGNED' AND c.commission_bps=p.commission_rate_bps AND "+
   'c.dealer_id=p.dealer_id AND x.dealer_id=p.dealer_id AND '+
   'x.shop_id=r.shop_id AND x.contract_id=p.contract_id AND '+
   'x.territory_grant_id=p.territory_grant_id AND '+
   'g.dealer_id=p.dealer_id AND g.contract_id=p.contract_id AND '+
   "g.status='ACTIVE' AND "+
   'x.effective_from<=r.verified_settled_at AND '+
   '(x.effective_to IS NULL OR r.verified_settled_at<x.effective_to) AND '+
   'c.term_start<=r.verified_settled_at AND '+
   'r.verified_settled_at<c.term_end AND '+
   'g.effective_from<=r.verified_settled_at AND '+
   '(g.effective_to IS NULL OR r.verified_settled_at<g.effective_to)) '+
   'AS attribution_at_settlement '+
   'FROM saas_manual_collection_receipts r '+
   'LEFT JOIN saas_subscription_entitlement_activations a ON a.receipt_id=r.id '+
   'LEFT JOIN dealer_commission_eligibility_previews p '+
   'ON p.allocation_candidate_id=r.allocation_candidate_id '+
   'LEFT JOIN dealer_shop_attributions x ON x.id=p.attribution_id '+
   'LEFT JOIN dealer_contracts c ON c.id=p.contract_id '+
   'LEFT JOIN dealer_territory_grants g ON g.id=p.territory_grant_id '+
   'LEFT JOIN dealers d ON d.id=p.dealer_id '+
   'CROSS JOIN LATERAL (SELECT COALESCE(SUM(e.refund_minor),0)::bigint AS refunded_minor '+
   'FROM saas_manual_receipt_refunds e WHERE e.receipt_id=r.id) refunds '+
   'WHERE ($1::uuid IS NULL OR r.id>$1::uuid) ORDER BY r.id LIMIT $2',
   [cursor??null,limit+1]
 );
 const hasNext=result.rows.length>limit;
 const rows=result.rows.slice(0,limit);
 const items=rows.map(row=>{
   const grossText=String(row.gross_minor);
   const refundedText=String(row.refunded_minor);
   if(!/^[1-9]\d{0,14}$/.test(grossText)||
      !/^(0|[1-9]\d{0,14})$/.test(refundedText))
     throw new Error('CP73_INVALID_SOURCE_MONEY');
   const gross=BigInt(grossText),refunded=BigInt(refundedText);
   if(refunded>gross)throw new Error('CP73_OVER_REFUNDED_SOURCE');
   if(typeof row.attribution_at_settlement!=='boolean')
     throw new Error('CP73_INVALID_ATTRIBUTION_STATUS');
   const net=gross-refunded;
   const rate=row.commission_rate_bps===null?null:Number(row.commission_rate_bps);
   if(rate!==null&&(!Number.isInteger(rate)||rate<0||rate>10000))throw Error('CP73_INVALID_COMMISSION_RATE');
   const exact=rate===null?null:net*BigInt(rate);
   // Half a poisha is never silently rounded into an amount owed.
   // Positive provisional net is NOT verified provider settlement.
   return {
     receiptId:String(row.receipt_id),
     allocationCandidateId:String(row.allocation_candidate_id),
     activationId:row.activation_id===null?null:String(row.activation_id),
     shopId:String(row.shop_id),
     previewId:row.preview_id===null?null:String(row.preview_id),
     dealerId:row.dealer_id===null?null:String(row.dealer_id),
     grossMinor:grossText,refundedMinor:refundedText,netMinor:net.toString(),
     provisionalHalfFloorMinor:(net/2n).toString(),
     commissionRateBps:rate,
     provisionalCommissionFloorMinor:exact===null?null:(exact/10000n).toString(),
     commissionFractionalBps:exact===null?null:Number(exact%10000n),
     fractionalPaisaBps:Number(net%2n)*5000,
     settledAt:new Date(row.verified_settled_at).toISOString(),
     attributionAtSettlementMatches:row.attribution_at_settlement as boolean,
     refundReviewRequired:refunded>0n,
     sourceStatus:'OWNER_REVIEWED_STATEMENT_ONLY' as const,
     externalProviderApiVerified:false as const,
     earningPosted:false as const,
     payoutAuthorized:false as const
   };
 });
 return {
   items,hasNext,nextCursor:hasNext?items.at(-1)?.receiptId??null:null,
   sourceStatus:'OWNER_REVIEWED_STATEMENT_ONLY' as const,
   externalProviderApiVerified:false as const,
   earningPosted:false as const,payoutAuthorized:false as const,
   roundingPolicyApproved:false as const,
   refundDecisionApproved:false as const
 };
}
