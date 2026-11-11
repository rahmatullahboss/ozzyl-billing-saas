import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';
export const commissionPreviewInput=z.strictObject({
  allocationCandidateId:dealerUuid,
  reason:z.string().trim().min(8).max(500),
  requestKey
});
export type CommissionPreviewInput=z.infer<typeof commissionPreviewInput>;
