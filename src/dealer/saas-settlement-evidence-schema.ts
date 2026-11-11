import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';

/** CP76 private document fingerprint, NOT a bank/provider signature check.
 * Request id selects the immutable CP75 record; client has no shop/receipt
 * owner authority, earned commission, refund decision or payout fields.
 */
export const saasSettlementEvidenceInput=z.strictObject({
  proofRequestId:dealerUuid,
  observedAmountMinor:z.string().regex(/^[1-9]\d{0,14}$/),
  observedPaymentChannel:z.enum(['BKASH_MERCHANT','BANK_TRANSFER']),
  observedExternalReference:z.string().regex(/^[A-Z0-9_/-]{6,64}$/),
  observedSettledAt:z.iso.datetime({offset:true}),
  evidenceSha256:z.string().regex(/^[a-f0-9]{64}$/),
  privateCustodyReference:z.string().regex(/^[A-Z0-9_-]{12,80}$/),
  reason:z.string().trim().min(8).max(500),
  requestKey
});
export type SaasSettlementEvidenceInput=z.infer<typeof saasSettlementEvidenceInput>;
