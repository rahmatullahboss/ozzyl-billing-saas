import {z} from 'zod';
const uuid=z.uuid();
const iso=z.iso.datetime({offset:true});
export const lifecycleShopParams=z.strictObject({shopId:uuid});
export const lifecycleStatus=z.enum([
 'TRIAL_ACTIVE','TRIAL_EXPIRED','MANAGED_ACTIVE','MANAGED_EXPIRED','ONGOING','DISABLED'
]);
export const ownerSubscriptionLifecycle=z.strictObject({
 shopId:uuid,subscriptionMode:z.enum(['FIXED','ONGOING']),
 subscriptionKind:z.enum(['TRIAL','MANAGED']),trialDaysGranted:z.number().int().min(0).max(90),
 activeUntil:iso,asOf:iso,disabled:z.boolean(),status:lifecycleStatus,
 remainingDays:z.number().int().nonnegative().max(365000),
 latestApprovedActivation:z.strictObject({
  id:uuid,approvedAt:iso,approvedUntil:iso
 }).nullable(),
 autoRenewalEnabled:z.literal(false),
 providerPaymentVerified:z.literal(false),
 pendingRequestDoesNotChangeSubscription:z.literal(true),
 accessOrExpiryChanged:z.literal(false)
});
export type OwnerSubscriptionLifecycle=z.infer<typeof ownerSubscriptionLifecycle>;
