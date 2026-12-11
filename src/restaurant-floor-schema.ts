import {z} from 'zod';
const uuid = z.uuid();
const name = z.string().trim().min(1).max(80);
export const restaurantShopParams = z.strictObject({shopId: uuid});
export const restaurantFloorParams = restaurantShopParams.extend({floorId: uuid});
export const restaurantTableParams = restaurantShopParams.extend({tableId: uuid});
export const floorCreateSchema = z.strictObject({name, sortOrder: z.number().int().min(-32768).max(32767).optional()});
export const floorUpdateSchema = z.strictObject({
  name: name.optional(),
  sortOrder: z.number().int().min(-32768).max(32767).optional(),
  active: z.boolean().optional()
}).refine(v => v.name !== undefined || v.sortOrder !== undefined || v.active !== undefined, {message: 'EMPTY_UPDATE'});
export const tableCreateSchema = z.strictObject({name, seats: z.number().int().min(1).max(200).optional()});
export const tableUpdateSchema = z.strictObject({
  name: name.optional(),
  seats: z.number().int().min(1).max(200).optional(),
  status: z.enum(['FREE','OCCUPIED','BILL_REQUESTED','CLOSED']).optional(),
  active: z.boolean().optional()
}).refine(v => v.name !== undefined || v.seats !== undefined || v.status !== undefined || v.active !== undefined, {message: 'EMPTY_UPDATE'});
export type FloorRow = {id:string; shopId:string; name:string; sortOrder:number; active:boolean};
export type TableRow = {id:string; shopId:string; floorId:string; name:string; seats:number; status:'FREE'|'OCCUPIED'|'BILL_REQUESTED'|'CLOSED'; active:boolean; version:number};
