import {z} from 'zod';
const uuid = z.uuid();
export const restaurantShopParams = z.strictObject({shopId: uuid});
export const restaurantSettingPublish = z.strictObject({
  requestKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
  expectedVersion: z.number().int().safe().min(0),
  enabled: z.boolean()
});
export const restaurantSetting = z.strictObject({
  enabled: z.boolean(),
  version: z.number().int().safe().min(0),
  deploymentReady: z.boolean(),
  // REST-01a scaffold only: no order/KOT/stock/payment posting enabled by this setting.
  restaurantPostingEnabled: z.literal(false),
  kitchenRoutingEnabled: z.literal(false)
});
export type RestaurantSetting = z.infer<typeof restaurantSetting>;
