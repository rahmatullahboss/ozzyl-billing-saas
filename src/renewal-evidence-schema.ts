import{z}from'zod';
const uuid=z.uuid(),date=z.iso.datetime({offset:true});
export const renewalEvidenceQuery=z.strictObject({
 limit:z.coerce.number().int().min(1).max(20).default(20),
 beforeAt:date.optional(),beforeId:uuid.optional()
}).refine(v=>(v.beforeAt===undefined)===(v.beforeId===undefined),{
 message:'BOTH_RENEWAL_CURSORS_REQUIRED'
});
export const renewalEvidenceRow=z.strictObject({
 requestId:uuid,shopId:uuid,shopName:z.string().min(1).max(200),
 planVersion:z.number().int().positive(),
 planId:z.string().regex(/^[a-z][a-z0-9_-]{1,47}$/),
 billingMonths:z.number().int().min(1).max(36),
 amountMinor:z.string().regex(/^(0|[1-9]\d{0,14})$/),
 createdAt:date,
 matchingInternalReceiptCount:z.number().int().nonnegative(),
 matchingUnrefundedReceiptCount:z.number().int().nonnegative(),
 matchingOwnerChargeCount:z.number().int().nonnegative(),
 matchingActivationCount:z.number().int().nonnegative(),
 disposition:z.literal('UNPAID_REQUEST_NOT_LINKED'),
 amountMatchIsProof:z.literal(false),
 providerAuthenticated:z.literal(false),
 activationAuthorizedByThisRequest:z.literal(false),
 payoutAuthorized:z.literal(false)
});
export const renewalEvidencePage=z.strictObject({
 items:z.array(renewalEvidenceRow).max(20),
 hasNext:z.boolean(),
 nextCursor:z.strictObject({beforeAt:date,beforeId:uuid}).nullable(),
 sourceStatus:z.literal('OWNER_REVIEWED_INTERNAL_CANDIDATES_ONLY'),
 linkedPaymentCount:z.literal(0),
 providerVerified:z.literal(false),renewalApplied:z.literal(false),
 commissionAccrued:z.literal(false)
});
export type RenewalEvidencePage=z.infer<typeof renewalEvidencePage>;
