import {z} from 'zod';
const uuid=z.string().uuid();
export const restaurantRecipeMenuParams=z.object({shopId:uuid,menuProductId:uuid}).strict();
export const restaurantRecipePublishInput=z.object({
 menuProductId:uuid,
 expectedRevision:z.number().int().min(0).max(2147483646),
 components:z.array(z.object({
  ingredientProductId:uuid,
  quantity:z.string().regex(/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/)
 }).strict()).min(1).max(30)
}).strict();
