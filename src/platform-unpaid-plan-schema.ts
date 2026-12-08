import {z} from 'zod';
export const platformUnpaidPlanQuery=z.strictObject({
 limit:z.coerce.number().int().min(1).max(50).default(20),
 beforeAt:z.iso.datetime({offset:true}).optional(),
 beforeId:z.uuid().optional()
}).refine(q=>(q.beforeAt===undefined)===(q.beforeId===undefined),{
 message:'BOTH_CURSOR_FIELDS_REQUIRED'
});
const uuid=z.uuid(),safeMoney=z.string().regex(/^(0|[1-9]\d{0,14})$/);
export const platformUnpaidPlanRow=z.strictObject({
 requestId:uuid,shopId:uuid,shopName:z.string().min(1).max(200),
 planVersion:z.number().int().positive(),planId:z.string().regex(/^[a-z][a-z0-9_-]{1,47}$/),
 billingMonths:z.number().int().min(1).max(36),amountMinor:safeMoney,
 createdAt:z.iso.datetime({offset:true}),currency:z.literal('BDT'),
 status:z.literal('REQUESTED_UNPAID')
});
export type PlatformUnpaidPlanRow=z.infer<typeof platformUnpaidPlanRow>;
