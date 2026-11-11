import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';
export const manualAllocationInput=z.strictObject({
  financeAttestationId:dealerUuid,
  reason:z.string().trim().min(8).max(500),
  requestKey
});
export type ManualAllocationInput=z.infer<typeof manualAllocationInput>;
