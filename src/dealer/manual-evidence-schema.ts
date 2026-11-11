import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';

const reason=z.string().trim().min(8).max(500);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const amount=z.string().regex(/^[1-9]\d{0,14}$/);
const channel=z.enum(['BKASH_MERCHANT','BANK_TRANSFER']);
const reference=z.string().trim().toUpperCase().pipe(
  z.string().regex(/^[A-Z0-9_/-]{6,64}$/));
const date=z.iso.date();
export const manualClaimInput=z.strictObject({
  shopId:dealerUuid,paymentChannel:channel,externalReference:reference,
  amountMinor:amount,paidAt:z.iso.datetime({offset:true}),
  subscriptionFrom:date,subscriptionTo:date,
  statementSha256:digest,reason,requestKey
}).refine(x=>x.subscriptionFrom<x.subscriptionTo,{message:'Invalid subscription period'});
export const manualReviewInput=z.strictObject({
  decision:z.enum(['EVIDENCE_CHECKED','REJECTED']),
  confirmedExternalReference:reference,confirmedAmountMinor:amount,
  reviewedStatementSha256:digest,reason,requestKey
});
export const manualClaimParams=z.strictObject({claimId:dealerUuid});
export type ManualClaimInput=z.infer<typeof manualClaimInput>;
export type ManualReviewInput=z.infer<typeof manualReviewInput>;
