import {z} from 'zod';
import {MAX_PIECES} from '../stock.js';
import type {UnitCode} from '../../shared/quantity-units.js';

export const stockAlertParams=z.object({shopId:z.string().uuid()});
export const stockAlertProductParams=stockAlertParams.extend({productId:z.string().uuid()});
export const stockAlertPageQuery=z.object({
  page:z.coerce.number().int().min(1).max(100000).default(1),
  pageSize:z.coerce.number().int().min(1).max(100).default(50),
  search:z.string().trim().max(100).default('')
});
export const stockThresholdInput=z.object({
  minStockPieces:z.number().int().safe().min(0).max(MAX_PIECES),
  lowStockEnabled:z.boolean()
}).strict();
export const stockDamageInput=z.object({
  quantity:z.number().int().safe().min(1).max(MAX_PIECES),
  reason:z.string().trim().min(3).max(300)
}).strict();
export const stockDamageKey=/^[A-Za-z0-9_-]{16,100}$/;
export type StockThresholdInput=z.infer<typeof stockThresholdInput>;
export type StockDamageInput=z.infer<typeof stockDamageInput>;
export type StockAlertPage=z.infer<typeof stockAlertPageQuery>;
export type StockAlertProduct={
  id:string;name:string;sku:string;active:boolean;trackStock:boolean;
  stockOnHand:number;minStockPieces:number;lowStockEnabled:boolean;barcodeCode:string;unitCode?:UnitCode
};
export type StockAlertPageResponse={
  count:number;alerts:StockAlertProduct[];page:number;pageSize:number
};
export type StockAlertSettingsResponse={
  total:number;products:StockAlertProduct[];page:number;pageSize:number
};
export type StockDamageResponse={
  ok:true;productId:string;movementId:string;beforePieces:number;afterPieces:number;
  stockOnHand:number;replayed:boolean
};
