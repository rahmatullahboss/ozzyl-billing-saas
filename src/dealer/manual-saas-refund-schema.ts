import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';
/** Caller supplies only previously certified owner evidence and an audit key. */
export const manualSaasRefundInput=z.strictObject({
  certificateId:dealerUuid,receiptId:dealerUuid,
  reason:z.string().trim().min(8).max(500),
  requestKey
});
export type ManualSaasRefundInput=z.infer<typeof manualSaasRefundInput>;
