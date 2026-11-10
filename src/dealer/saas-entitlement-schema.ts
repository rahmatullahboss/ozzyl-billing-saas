import {z} from 'zod';
import {dealerUuid,requestKey} from './dealer-schema.js';
/** A merchant subscription cannot specify Shop, price, date or new expiry. */
export const saasEntitlementInput=z.strictObject({
  receiptId:dealerUuid,priceCertificateId:dealerUuid,
  reason:z.string().trim().min(8).max(500),requestKey
});
export type SaasEntitlementInput=z.infer<typeof saasEntitlementInput>;
