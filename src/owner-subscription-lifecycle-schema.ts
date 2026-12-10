import {z} from 'zod';
import {subscriptionPackageFeatureKeys} from './subscription-plan-settings-schema.js';
const uuid=z.uuid();
const iso=z.iso.datetime({offset:true});
export const lifecycleShopParams=z.strictObject({shopId:uuid});
export const lifecycleStatus=z.enum([
 'TRIAL_ACTIVE','TRIAL_EXPIRED','MANAGED_ACTIVE','MANAGED_EXPIRED','ONGOING','DISABLED'
]);
export const packageEvidenceState=z.enum([
 'LEGACY_UNCHANGED','UNPAID_REQUEST_ONLY','BOUND_NOT_ACTIVATED',
 'REFUND_REVIEW_REQUIRED','HISTORICAL_SOURCE_ONLY','POLICY_UNCONFIGURED',
 'UNLINKED_LATEST_ACTIVATION',
 'LINKED_ACTIVATION_REVIEW_ONLY'
]);
export const subscriptionPackageEvidence=z.strictObject({
 state:packageEvidenceState,
 activationId:z.uuid().nullable(),planVersion:z.number().int().positive().nullable(),
 planId:z.string().nullable(),
 featureKeys:z.array(z.enum(subscriptionPackageFeatureKeys)).max(8).refine(x=>new Set(x).size===x.length).nullable(),
 ownerReviewedSource:z.boolean(),providerAuthenticated:z.literal(false),
 featureAccessApplied:z.literal(false)
});
export type SubscriptionPackageEvidence=z.infer<typeof subscriptionPackageEvidence>;
export const ownerSubscriptionLifecycle=z.strictObject({
 shopId:uuid,subscriptionMode:z.enum(['FIXED','ONGOING']),
 subscriptionKind:z.enum(['TRIAL','MANAGED']),trialDaysGranted:z.number().int().min(0).max(90),
 activeUntil:iso,asOf:iso,disabled:z.boolean(),status:lifecycleStatus,
 remainingDays:z.number().int().nonnegative().max(365000),
 latestApprovedActivation:z.strictObject({
  id:uuid,approvedAt:iso,approvedUntil:iso
 }).nullable(),
 packageEvidence:subscriptionPackageEvidence,
 autoRenewalEnabled:z.literal(false),
 providerPaymentVerified:z.literal(false),
 pendingRequestDoesNotChangeSubscription:z.literal(true),
 accessOrExpiryChanged:z.literal(false)
});
export type OwnerSubscriptionLifecycle=z.infer<typeof ownerSubscriptionLifecycle>;
