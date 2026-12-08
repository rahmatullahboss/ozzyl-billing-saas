import {z} from 'zod';
const uuid=z.uuid();
const requestKey=z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);
const planId=z.string().regex(/^[a-z][a-z0-9_-]{1,47}$/);
export const shopPlanRequestInput=z.strictObject({
 requestKey,expectedVersion:z.number().int().positive(),
 planId,billingMonths:z.number().int().min(1).max(36)
});
export const shopPlanQuery=z.strictObject({shopId:uuid});
export const shopPlanHistoryItem=z.strictObject({
 requestId:uuid,planVersion:z.number().int().positive(),planId,
 billingMonths:z.number().int().min(1).max(36),amountMinor:z.string().regex(/^(0|[1-9]\d{0,14})$/),
 currency:z.literal('BDT'),status:z.literal('REQUESTED_UNPAID'),createdAt:z.string().datetime({offset:true})
});
export type ShopPlanHistoryItem=z.infer<typeof shopPlanHistoryItem>;
