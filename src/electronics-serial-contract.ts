import {z} from 'zod';
export const electronicsUuid=z.string().uuid();
export const electronicsProfileInput=z.object({
  manufacturer:z.string().trim().max(120),
  brand:z.string().trim().max(120),
  model:z.string().trim().max(120),
  serialTrackingEnabled:z.boolean(),
  brandWarrantyMonths:z.number().int().min(0).max(120),
  shopWarrantyMonths:z.number().int().min(0).max(120),
  brandTerms:z.string().trim().max(500),
  shopTerms:z.string().trim().max(500)
}).strict();
export const electronicsSerialSearch=z.object({
  search:z.string().trim().max(120).default(''),
  status:z.enum(['ALL','AVAILABLE','ALLOCATED','DELIVERED','RETURN_QUARANTINE','RETURN_NONSTOCK','SUPPLIER_RETURNED','TRANSFER_LOST','STOCK_DISPOSED']).default('ALL')
}).strict();
export type ElectronicsProfile=z.infer<typeof electronicsProfileInput>&{
 productId:string;productName:string;sku:string|null;
 trackStock:boolean;stockOnHand:string;reservedPieces:string;unitCode:string;
};
export type ElectronicsSerialRow={
 id:string;productId:string;productName:string;manufacturer:string;brand:string;model:string;
 serialNumber:string;state:string;invoiceLineId:string|null;handoverLineId:string|null;
 receiptLineId:string;receiptId:string;acquiredAt:string;
 invoiceNumber:string|null;brandWarrantyMonths:number|null;shopWarrantyMonths:number|null;
 startedAt:string|null;brandExpiresAt:string|null;shopExpiresAt:string|null;
};
