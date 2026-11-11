import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';
/** CP75 is a request to obtain authenticated bank evidence, never a certification. */
export const saasSettlementProofRequestInput=z.strictObject({
  receiptId:dealerUuid,reason:z.string().trim().min(8).max(500),requestKey
});
export type SaasSettlementProofRequestInput=z.infer<typeof saasSettlementProofRequestInput>;
