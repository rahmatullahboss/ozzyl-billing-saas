import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';
/** No caller-supplied Shop, amount, paid timestamp, tax, contract or receipt status. */
export const manualSaasReceiptInput=z.strictObject({
  certificateId:dealerUuid,clearingCandidateId:dealerUuid,
  reason:z.string().trim().min(8).max(500),requestKey
});
export type ManualSaasReceiptInput=z.infer<typeof manualSaasReceiptInput>;
