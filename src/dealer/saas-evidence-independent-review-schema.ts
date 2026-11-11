import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';

/** No ACCEPTED/VERIFIED/COMMISSION/PAYOUT decision permitted. */
export const saasEvidenceIndependentReviewInput=z.strictObject({
 submissionId:dealerUuid,
 action:z.enum([
  'HOLD_FOR_PROVIDER_AUTHENTICATION',
  'REJECT_EVIDENCE',
  'REVOKE_EVIDENCE'
 ]),
 reason:z.string().trim().min(12).max(500),
 requestKey
});
export type SaasEvidenceIndependentReviewInput=
  z.infer<typeof saasEvidenceIndependentReviewInput>;
