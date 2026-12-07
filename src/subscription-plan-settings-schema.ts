import {z} from 'zod';
const key=z.string().regex(/^[a-z][a-z0-9_-]{1,47}$/);
const money=z.string().regex(/^(0|[1-9]\d{0,14})$/);
const price=z.strictObject({months:z.number().int().min(1).max(36),amountMinor:money});
const plan=z.strictObject({
  planId:key,name:z.string().trim().min(2).max(80),enabled:z.boolean(),
  prices:z.array(price).min(1).max(12).refine(list=>new Set(list.map(p=>p.months)).size===list.length)
});
export const subscriptionPlanSet=z.array(plan).max(30)
 .refine(list=>new Set(list.map(p=>p.planId)).size===list.length);
export const subscriptionPlanPublish=z.strictObject({
 expectedVersion:z.number().int().nonnegative(),
 effectiveFromMs:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
 requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
 reason:z.string().trim().min(8).max(300),
 plans:subscriptionPlanSet
});
export type SubscriptionPlanPublish=z.infer<typeof subscriptionPlanPublish>;
export type SubscriptionPlan=z.infer<typeof plan>;
export type SubscriptionPlanPrice=z.infer<typeof price>;
export type SubscriptionPlanSet=z.infer<typeof subscriptionPlanSet>;
// Status deliberately excludes any claimed charge/entitlement. Pricing policy is
// not a subscription purchase, a product feature grant or a verified collection.
export const subscriptionPlanResponse=z.strictObject({
  active:z.strictObject({version:z.number().int().positive(),effectiveFromMs:z.number().int().nonnegative(),plans:subscriptionPlanSet}).nullable(),
  head:z.strictObject({version:z.number().int().positive(),effectiveFromMs:z.number().int().nonnegative(),plans:subscriptionPlanSet}).nullable(),
  paymentVerified:z.literal(false),renewalApplied:z.literal(false),entitlementsChanged:z.literal(false)
});
