import {isUnitCode,quantityToBaseUnits,type UnitCode} from './quantity-units.js';

/**
 * G08 phase 0 only. No variant table, SKU allocation, invoice API or stock write
 * is activated by this contract. Tenant/parent identity and uniqueness MUST be
 * enforced by the future database constraints and locked posting transaction.
 */
export type VariantDefinition={size?:string|null;color?:string|null;sku:string};
export type VariantIdentity={
  size:string|null;color:string|null;
  combinationKey:string;sku:string;normalizedSku:string;
};
const normalize=(s:string)=>s.trim().replace(/\s+/gu,' ').normalize('NFC');
function option(raw:string|null|undefined,field:string):string|null{
  if(raw==null)return null;
  if(typeof raw!=='string')throw new RangeError('VARIANT_'+field+'_INVALID');
  const s=normalize(raw);
  if(s.length>60)throw new RangeError('VARIANT_'+field+'_TOO_LONG');
  return s||null;
}
export function defineVariant(input:VariantDefinition):VariantIdentity{
  const size=option(input.size,'SIZE'),color=option(input.color,'COLOR');
  if(!size&&!color)throw new RangeError('VARIANT_OPTION_REQUIRED');
  if(typeof input.sku!=='string')throw new RangeError('VARIANT_SKU_INVALID');
  const sku=input.sku.trim();
  if(!sku||sku.length>48)throw new RangeError('VARIANT_SKU_INVALID');
  const keyPart=(s:string|null)=>s?normalize(s).toLocaleLowerCase('en'):'';
  // Delimiters cannot collide because each segment is length-prefixed.
  const a=keyPart(size),b=keyPart(color);
  return Object.freeze({
    size,color,sku,normalizedSku:sku.toLocaleLowerCase('en'),
    combinationKey:a.length+':'+a+b.length+':'+b
  });
}
export type VariantInvoiceStockSnapshot={
  variantId:string;productId:string;shopId:string;sku:string;barcodeCode:string;
  size:string|null;color:string|null;combinationKey:string;
  unitCode:UnitCode;quantity:string;baseUnits:string;
};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function snapshotVariantStock(input:{
  variantId:string;productId:string;shopId:string;sku:string;barcodeCode:string;
  size?:string|null;color?:string|null;
  unitCode:UnitCode;quantity:string;
}):VariantInvoiceStockSnapshot{
  if(!uuid.test(input.shopId)||!uuid.test(input.productId)||!uuid.test(input.variantId))
    throw new RangeError('VARIANT_REFERENCE_INVALID');
  if(!isUnitCode(input.unitCode))throw new RangeError('VARIANT_UNIT_INVALID');
  const sku=input.sku?.trim(),code=input.barcodeCode?.trim();
  if(!sku||sku.length>48||!code||code.length>128)
    throw new RangeError('VARIANT_CODE_INVALID');
  const identity=defineVariant({size:input.size,color:input.color,sku});
  const baseUnits=quantityToBaseUnits(input.quantity,input.unitCode);
  if(baseUnits<=0)throw new RangeError('VARIANT_QUANTITY_INVALID');
  return Object.freeze({
    variantId:input.variantId,productId:input.productId,shopId:input.shopId,
    sku,barcodeCode:code,size:identity.size,color:identity.color,
    combinationKey:identity.combinationKey,
    unitCode:input.unitCode,quantity:input.quantity,baseUnits:String(baseUnits)
  });
}
