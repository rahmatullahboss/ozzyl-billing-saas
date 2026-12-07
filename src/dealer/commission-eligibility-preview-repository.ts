import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {CommissionPreviewInput} from './commission-eligibility-preview-schema.js';

/** Preview against claimed-paid timestamp only. No actual paid receipt exists. */
export async function createCommissionEligibilityPreview(
  tx:ControlTx,actorId:string,input:CommissionPreviewInput
){
  const q=await tx.query(
    'INSERT INTO dealer_commission_eligibility_previews('+
    'allocation_candidate_id,shop_id,dealer_id,attribution_id,contract_id,'+
    'territory_grant_id,claimed_paid_at,candidate_gross_minor,commission_rate_bps,checked_by,reason) '+
    'SELECT a.id,a.shop_id,x.dealer_id,x.id,x.contract_id,x.territory_grant_id,'+
    'c.paid_at,a.amount_minor,t.commission_bps,$2,$3 '+
    'FROM manual_saas_subscription_allocation_candidates a '+
    'JOIN manual_saas_payment_claims c ON c.id=a.claim_id '+
    'JOIN dealer_shop_attributions x ON x.shop_id=a.shop_id '+
    'AND x.effective_from<=c.paid_at '+
    'AND (x.effective_to IS NULL OR c.paid_at<x.effective_to) '+
    "JOIN dealers d ON d.id=x.dealer_id AND d.status='ACTIVE' "+
    "JOIN dealer_contracts t ON t.id=x.contract_id AND t.dealer_id=x.dealer_id "+
    "AND t.status='SIGNED' "+
    'AND t.term_start<=c.paid_at AND c.paid_at<t.term_end '+
    'JOIN dealer_territory_grants g ON g.id=x.territory_grant_id '+
    "AND g.dealer_id=x.dealer_id AND g.contract_id=t.id AND g.status='ACTIVE' "+
    'AND g.effective_from<=c.paid_at '+
    'AND (g.effective_to IS NULL OR c.paid_at<g.effective_to) '+
    'WHERE a.id=$1 '+
    'RETURNING id,shop_id,dealer_id,candidate_gross_minor::text AS gross_minor,'+
    'gross_half_floor_minor::text AS legacy_floor_minor,fractional_paisa_bps AS legacy_fractional_bps,'+
    'commission_rate_bps,commission_floor_minor::text AS floor_minor,'+
    'commission_fractional_bps',
    [input.allocationCandidateId,actorId,input.reason]);
  if(!q.rowCount)throw new HttpError(409,'NO_ELIGIBLE_ATTRIBUTION',
    'এ সময়ে কার্যকর SIGNED contract ও Shop attribution পাওয়া যায়নি');
  const row=q.rows[0];
  return {
    previewId:row.id as string,allocationCandidateId:input.allocationCandidateId,
    shopId:row.shop_id as string,dealerId:row.dealer_id as string,
    candidateGrossMinor:row.gross_minor as string,
    grossHalfFloorMinor:row.legacy_floor_minor as string,
    fractionalPaisaBps:row.legacy_fractional_bps as number,
    commissionRateBps:row.commission_rate_bps as number,
    commissionFloorMinor:row.floor_minor as string,
    commissionFractionalBps:row.commission_fractional_bps as number,
    status:'ELIGIBILITY_PREVIEW' as const,
    collectionVerified:false as const,earningPosted:false as const,
    payoutAuthorized:false as const
  };
}
export async function listCommissionEligibilityPreviews(
  tx:ControlTx,cursor:string|undefined,limit:number
){
  const r=await tx.query(
    'SELECT id,allocation_candidate_id,shop_id,dealer_id,contract_id,'+
    'candidate_gross_minor::text AS candidate_gross_minor,'+
    'gross_half_floor_minor::text AS gross_half_floor_minor,'+
    'fractional_paisa_bps,commission_rate_bps,commission_floor_minor::text AS commission_floor_minor,'+
    'commission_fractional_bps,created_at '+
    'FROM dealer_commission_eligibility_previews '+
    'WHERE ($1::uuid IS NULL OR id>$1::uuid) ORDER BY id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    collectionVerified:false as const,earningPosted:false as const,
    payoutAuthorized:false as const};
}
