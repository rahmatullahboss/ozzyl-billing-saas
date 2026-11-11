import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';
/** Intentionally no Shop, amount, period, decision, settlement or payout. */
export const saasRefundReviewCaseInput=z.strictObject({
 refundId:dealerUuid,reason:z.string().trim().min(8).max(500),requestKey
});
export type SaasRefundReviewCaseInput=z.infer<typeof saasRefundReviewCaseInput>;
