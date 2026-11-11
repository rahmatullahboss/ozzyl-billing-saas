import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';
export const manualClearingInput=z.strictObject({
  allocationCandidateId:dealerUuid,
  receivingAccountId:dealerUuid,
  statementSha256:z.string().regex(/^[a-f0-9]{64}$/),
  observedSettledAt:z.iso.datetime({offset:true}),
  reason:z.string().trim().min(8).max(500),
  requestKey
});
export type ManualClearingInput=z.infer<typeof manualClearingInput>;
