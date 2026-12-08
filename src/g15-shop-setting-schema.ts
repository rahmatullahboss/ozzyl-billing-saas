import{z}from'zod';
const uuid=z.uuid();
export const g15ShopParams=z.strictObject({shopId:uuid});
export const g15OfflineDraftPublish=z.strictObject({
 requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
 expectedVersion:z.number().int().safe().min(0),
 enabled:z.boolean()
});
export const g15OfflineDraftSetting=z.strictObject({
 enabled:z.boolean(),version:z.number().int().safe().min(0),
 deploymentReady:z.boolean(),draftOnly:z.literal(true),
 offlineFinancialPosting:z.literal(false),automaticSync:z.literal(false)
});
export type G15OfflineDraftSetting=z.infer<typeof g15OfflineDraftSetting>;
