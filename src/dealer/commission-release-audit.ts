/**
 * CP79 — deterministic Finance-only release-blocker classification.
 * Derived solely from existing CP73 owner-reviewed *internal* receipts.
 * Explicitly NOT a provider-verified collection or an accrued liability.
 */
import type {ControlTx} from './dealer-repository.js';
import {listNetCommissionReadiness} from './net-commission-readiness-repository.js';

export const commissionAuditBlockers=[
 'PROVIDER_AUTHENTICATED_SETTLEMENT_MISSING',
 'APPROVED_SNAPSHOT_ROUNDING_AND_POLICY_MISSING',
 'ACTIVATED_SUBSCRIPTION_MISSING',
 'SIGNED_ATTRIBUTION_MISSING',
 'SETTLEMENT_ATTRIBUTION_RECHECK_FAILED',
 'REFUND_REVIEW_AND_REVERSAL_REQUIRED',
 'NO_NET_RECEIVED_AFTER_REFUNDS'
] as const;
export type CommissionAuditBlocker=typeof commissionAuditBlockers[number];

export type AuditedCommissionSource={
 receiptId:string;shopId:string;dealerId:string|null;
 grossMinor:string;refundedMinor:string;netMinor:string;
 settledAt:string;provisionalCommissionFloorMinor:string|null;
 commissionRateBps:number|null;fractionalPaisaBps:number;
 blockers:CommissionAuditBlocker[];
 disposition:'BLOCKED_NOT_EARNED';
 providerAuthenticated:false;earningPosted:false;payoutAuthorized:false;
};
type Source=Awaited<ReturnType<typeof listNetCommissionReadiness>>['items'][number];

/** Avoid any "ready" verdict while provider contracts, signed policy snapshots,
 * payout/reversal mandates and external settlement verification are absent. */
export function explainCommissionBlockers(row:Source):AuditedCommissionSource{
 const blockers:CommissionAuditBlocker[]=[
  'PROVIDER_AUTHENTICATED_SETTLEMENT_MISSING',
  'APPROVED_SNAPSHOT_ROUNDING_AND_POLICY_MISSING'
 ];
 if(row.activationId===null)blockers.push('ACTIVATED_SUBSCRIPTION_MISSING');
 if(row.previewId===null||row.dealerId===null||row.commissionRateBps===null)
  blockers.push('SIGNED_ATTRIBUTION_MISSING');
 if(!row.attributionAtSettlementMatches)
  blockers.push('SETTLEMENT_ATTRIBUTION_RECHECK_FAILED');
 if(row.refundReviewRequired)
  blockers.push('REFUND_REVIEW_AND_REVERSAL_REQUIRED');
 if(row.netMinor==='0')blockers.push('NO_NET_RECEIVED_AFTER_REFUNDS');
 return{
  receiptId:row.receiptId,shopId:row.shopId,dealerId:row.dealerId,
  grossMinor:row.grossMinor,refundedMinor:row.refundedMinor,
  netMinor:row.netMinor,settledAt:row.settledAt,
  provisionalCommissionFloorMinor:row.provisionalCommissionFloorMinor,
  commissionRateBps:row.commissionRateBps,
  fractionalPaisaBps:row.commissionFractionalBps??row.fractionalPaisaBps,
  blockers,disposition:'BLOCKED_NOT_EARNED',
  providerAuthenticated:false,earningPosted:false,payoutAuthorized:false
 };
}

export async function listCommissionReleaseAudit(
 tx:ControlTx,cursor:string|undefined,limit:number
){
 const source=await listNetCommissionReadiness(tx,cursor,limit);
 const items=source.items.map(explainCommissionBlockers);
 const blockingCounts=Object.fromEntries(commissionAuditBlockers.map(b=>[
  b,items.filter(item=>item.blockers.includes(b)).length
 ])) as Record<CommissionAuditBlocker,number>;
 return{items,hasNext:source.hasNext,nextCursor:source.nextCursor,
  blockingCounts,sourceStatus:'OWNER_REVIEWED_STATEMENT_ONLY' as const,
  certifiedProviderSettlement:false as const,
  eligibleForPosting:0 as const,earningPosted:false as const,
  payoutAuthorized:false as const};
}
