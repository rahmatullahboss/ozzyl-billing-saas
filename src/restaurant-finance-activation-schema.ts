import {z} from 'zod';
export const restaurantFinanceActivationParams=z.strictObject({shopId:z.uuid()});
export const restaurantFinanceActivationPublish=z.strictObject({
 requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
 expectedVersion:z.number().int().safe().min(0),
 kind:z.enum(['PREPARED','REFUND']),
 enabled:z.boolean()
});
export const restaurantFinanceActivationState=z.strictObject({
 version:z.number().int().safe().min(0),
 preparedEnabled:z.boolean(),
 refundEnabled:z.boolean(),
 restaurantEnabled:z.boolean(),
 g16Active:z.boolean(),
 platformPreparedAvailable:z.boolean(),
 platformRefundAvailable:z.boolean()
});
export type RestaurantFinanceActivationState=z.infer<typeof restaurantFinanceActivationState>;
