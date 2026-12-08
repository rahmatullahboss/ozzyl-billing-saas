import{z}from'zod';
const uuid=z.uuid(),time=z.iso.datetime({offset:true});
export const manualPlanLinkInput=z.strictObject({
 requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
 planRequestId:uuid,receiptId:uuid,priceCertificateId:uuid,
 reason:z.string().trim().min(12).max(500)
});
export const manualPlanLinkQuery=z.strictObject({
 limit:z.coerce.number().int().min(1).max(20).default(20),
 beforeId:uuid.optional()
});
export const manualPlanLinkItem=z.strictObject({
 linkId:uuid,planRequestId:uuid,receiptId:uuid,priceCertificateId:uuid,
 shopId:uuid,planVersion:z.number().int().positive(),
 planId:z.string().regex(/^[a-z][a-z0-9_-]{1,47}$/),
 amountMinor:z.string().regex(/^[1-9]\d{0,14}$/),createdAt:time,
 hasRefund:z.boolean(),hasActivation:z.boolean(),
 sourceMode:z.literal('OWNER_REVIEWED_PROVIDER_STATEMENT'),
 providerAuthenticated:z.literal(false),linkChangesSubscription:z.literal(false),
 commissionPosted:z.literal(false),payoutAuthorized:z.literal(false)
});
export const manualPlanLinkPage=z.strictObject({
 items:z.array(manualPlanLinkItem).max(20),
 hasNext:z.boolean(),nextCursor:uuid.nullable(),bindingEnabled:z.boolean(),
 sourceMode:z.literal('OWNER_REVIEWED_PROVIDER_STATEMENT'),
 providerAuthenticated:z.literal(false),autoRenewalApplied:z.literal(false),
 commissionPosted:z.literal(false)
});
export type ManualPlanLinkItem=z.infer<typeof manualPlanLinkItem>;
