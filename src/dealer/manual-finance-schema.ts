import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';
const reason=z.string().trim().min(8).max(500);
export const manualFinanceInput=z.strictObject({
  settlementReference:z.string().trim().toUpperCase().pipe(
    z.string().regex(/^[A-Z0-9_/-]{6,64}$/)),
  grossReceivedMinor:z.string().regex(/^[1-9]\d{0,14}$/),
  statementSha256:z.string().regex(/^[a-f0-9]{64}$/),
  statementCheckedAt:z.iso.datetime({offset:true}),
  reason,requestKey
});
export const manualFinanceParams=z.strictObject({claimId:dealerUuid});
export type ManualFinanceInput=z.infer<typeof manualFinanceInput>;
