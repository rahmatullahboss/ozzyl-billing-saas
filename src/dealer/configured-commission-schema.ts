import {z} from 'zod';
const scope=z.string().trim().min(1).max(160);
const minor=z.string().regex(/^(0|[1-9]\d{0,14})$/);
const rate=z.number().int().min(0).max(10000);
const event=z.enum(['FIRST','RENEWAL']);
const time=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const configuredCommissionRuleInput=z.strictObject({
 policyId:scope,partnerId:z.uuid().optional(),groupId:scope.optional(),planId:scope.optional(),event:event.optional(),
 terms:z.discriminatedUnion('mode',[
  z.strictObject({mode:z.literal('DISABLED')}),
  z.strictObject({mode:z.literal('PERCENT'),rateBps:rate}),
  z.strictObject({mode:z.literal('FIXED'),fixedMinor:minor}),
  z.strictObject({mode:z.literal('COMBINED'),rateBps:rate,fixedMinor:minor})
 ]),rounding:z.enum(['FLOOR','HALF_UP'])
}).refine(v=>!v.partnerId||!v.groupId,{message:'Partner and group scopes cannot be combined'});
export const configuredCommissionRules=z.array(configuredCommissionRuleInput).max(500);
export const configuredCommissionPublishInput=z.strictObject({
 expectedVersion:time,effectiveFromMs:time,requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
 reason:z.string().trim().min(8).max(500),rules:configuredCommissionRules
});
export const configuredCommissionPreviewInput=z.strictObject({
 partnerId:z.uuid(),groupIds:z.array(scope).max(100),planId:scope,event,
 settledAtMs:time,eligibleMinor:minor
});
export type ConfiguredCommissionPublishInput=z.infer<typeof configuredCommissionPublishInput>;
export type ConfiguredCommissionPreviewInput=z.infer<typeof configuredCommissionPreviewInput>;
