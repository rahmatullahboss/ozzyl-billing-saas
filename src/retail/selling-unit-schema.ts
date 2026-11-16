import {z} from 'zod';

/** MUS-01 input only. Money is decimal-string integer poisha, never JS float. */
const unitCode=z.string().trim().min(1).max(20).transform(value=>value.toUpperCase())
  .pipe(z.string().regex(/^[A-Z][A-Z0-9_-]{0,19}$/));
const money=z.string().regex(/^(?:0|[1-9][0-9]*)$/).max(20);
const positiveInteger=z.string().regex(/^[1-9][0-9]*$/).max(20);
const positiveQuantity=z.string().regex(/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/);
const barcode=z.string().trim().max(128)
  .refine(value=>!/[\x00-\x1f\x7f]/.test(value),'Invalid barcode')
  .nullable();

export const sellingUnitBody=z.object({
  code:unitCode,
  label:z.string().trim().min(1).max(60),
  baseUnitsPerUnit:positiveInteger,
  retailPriceMinor:money,
  wholesalePriceMinor:money.nullable(),
  wholesaleMinQuantity:positiveQuantity.nullable(),
  parentCode:unitCode.nullable(),
  barcode:barcode,
  active:z.boolean()
}).strict().superRefine((value,ctx)=>{
  if((value.wholesalePriceMinor===null)!==(value.wholesaleMinQuantity===null))
    ctx.addIssue({code:'custom',message:'Wholesale price and minimum quantity must be paired'});
});
export const sellingUnitUpdateBody=sellingUnitBody.safeExtend({
  expectedVersion:z.number().int().min(1).max(2_147_483_646),
  reason:z.string().trim().min(3).max(240)
}).strict();
export const sellingUnitParams=z.object({
  shopId:z.string().uuid(),
  productId:z.string().uuid(),
  unitId:z.string().uuid()
}).strict();
export const sellingProductParams=sellingUnitParams.omit({unitId:true});
export type SellingUnitInput=z.infer<typeof sellingUnitBody>;
export type SellingUnitUpdate=z.infer<typeof sellingUnitUpdateBody>;
export type SellingUnitView={
  id:string;productId:string;code:string;label:string;
  baseUnitsPerUnit:string;retailPriceMinor:string;
  wholesalePriceMinor:string|null;wholesaleMinQuantity:string|null;
  wholesaleAvailable:boolean;parentCode:string|null;parentUnitId:string|null;barcode:string|null;
  active:boolean;isDefault:boolean;version:number;
};
