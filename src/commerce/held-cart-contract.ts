/**
 * G12 durable Hold: editor DTO + safe resume preflight for A00 integration.
 * No routes, SQL schema, checkout, payment or reservation writer lives here.
 * Server identity/shop ownership and checkout repricing remain authoritative.
 */
import {z} from 'zod';
import {quantityToBaseUnits,type UnitCode} from '../../shared/quantity-units.js';
import {takaToMinor} from '../money.js';

const draftRow=z.strictObject({
  id:z.string().uuid(),
  description:z.string().trim().max(200),
  quantity:z.string().max(20).regex(/^(?:[0-9]{0,7})(?:\.[0-9]{0,3})?$/),
  price:z.string().max(20).regex(/^(?:[0-9]{0,9})(?:\.[0-9]{0,2})?$/),
  productId:z.string().uuid().optional(),
  sellingUnitId:z.string().uuid().optional(),
  sellingPriceMode:z.enum(['RETAIL','WHOLESALE']).optional(),
  bundleRecipeId:z.string().uuid().optional(),
  bundleRecipeVersion:z.string().regex(/^[1-9][0-9]{0,9}$/).optional(),
  bundleQuantity:z.string().regex(/^[1-9][0-9]{0,5}$/).optional(),
  scaleBarcode:z.string().regex(/^[0-9]{13}$/).optional(),
  sellingUnitRevision:z.number().int().safe().positive().optional()
}).superRefine((row,ctx)=>{
  // Accept older G12 draft unit IDs for safe review; G15 local synchronization
  // requires both unit ID and revision before any server transfer.
  if(row.sellingUnitRevision&&!row.sellingUnitId)
    ctx.addIssue({code:'custom',message:'MUS_UNIT_SELECTION_INCOMPLETE'});
});
const draftCustomer=z.strictObject({
  id:z.string().uuid().optional(),
  name:z.string().trim().max(120),
  phone:z.string().trim().max(24),
  address:z.string().trim().max(260)
});
export const heldCartEditor=z.strictObject({
  rows:z.array(draftRow).min(1).max(50),
  customer:draftCustomer,
  discountMode:z.enum(['NONE','FIXED','PERCENT']),
  discountValue:z.string().max(20).regex(/^[0-9]{0,12}(?:\.[0-9]{0,2})?$/),
  method:z.enum(['CASH','MANUAL_MOBILE','MANUAL_BANK'])
}).superRefine((value,ctx)=>{
  if(new Set(value.rows.map(row=>row.id)).size!==value.rows.length)
    ctx.addIssue({code:'custom',path:['rows'],message:'Duplicate cart editor row ID'});
  if(!value.rows.some(row=>row.description||row.productId))
    ctx.addIssue({code:'custom',path:['rows'],message:'At least one draft item required'});
  if(value.discountMode==='NONE'&&value.discountValue.trim()!==''&&
    value.discountValue!=='0')
    ctx.addIssue({code:'custom',path:['discountValue'],message:'No discount mode requires an empty/zero draft discount'});
});
export type HeldCartEditor=z.infer<typeof heldCartEditor>;

/** Fail closed on unexpected financial keys. An in-progress editor is NOT a sale. */
export function parseHeldCartEditor(value:unknown):HeldCartEditor{
  const parsed=heldCartEditor.parse(value);
  if(new TextEncoder().encode(JSON.stringify(parsed)).byteLength>16_384)
    throw new Error('HELD_CART_SIZE_LIMIT');
  return parsed;
}

export type AuthoritativeDraftProduct={
  shopId:string;
  id:string;
  active:boolean;
  unitCode:UnitCode;
  unitPriceMinor:number;
  trackStock:boolean;
  /** Current physical stock minus reserved quantity, not physical stock alone. */
  availableBaseUnits:number;
};
export type DraftReviewCode=
  'PRODUCT_UNAVAILABLE'|'PRODUCT_INACTIVE'|'QUANTITY_INVALID'|'PRICE_REVALIDATION'|
  'PRICE_CHANGED'|'STOCK_SHORTAGE'|'CUSTOMER_RECHECK'|'MANUAL_LINE_REVIEW'|
  'LINE_INCOMPLETE'|'MUS_UNIT_RECHECK'|'UNIT_UNAVAILABLE'|'BUNDLE_UNAVAILABLE'|'CHECKOUT_SERVER_QUOTE_REQUIRED';
export type DraftReviewIssue={code:DraftReviewCode;rowId?:string;productId?:string};

/**
 * Read-only display assessment. It never decides whether a checkout can post.
 * The replacement checkout must re-fetch and lock catalog + stock under a new
 * authenticated transaction; this array is advisory and can become stale.
 */
export function assessHeldCartRestore(
  draft:HeldCartEditor,shopId:string,products:readonly AuthoritativeDraftProduct[]
):{postingAllowed:false;requiresFreshCheckoutQuote:true;issues:DraftReviewIssue[]}{
  const issues:DraftReviewIssue[]=[];
  const validProducts=new Map(products.filter(p=>p.shopId===shopId).map(p=>[p.id,p]));
  const quantities=new Map<string,number>();
  const firstRowByProduct=new Map<string,string>();
  for(const row of draft.rows){
    if(row.scaleBarcode){
      const source=row.productId?validProducts.get(row.productId):null;
      if(!source?.active||row.sellingUnitId||row.bundleRecipeId){
        issues.push({code:'PRODUCT_UNAVAILABLE',rowId:row.id});continue;
      }
      issues.push({code:'CHECKOUT_SERVER_QUOTE_REQUIRED',rowId:row.id,productId:source.id});
      continue;
    }
    if(row.bundleRecipeId){
      if(row.productId||row.sellingUnitId||!row.bundleQuantity||!row.bundleRecipeVersion||
         row.quantity!==row.bundleQuantity){
        issues.push({code:'BUNDLE_UNAVAILABLE',rowId:row.id});continue;
      }
      // A held bundle never reuses its original price or its stale component graph.
      // Both recipe and stock must be re-quoted within the original shop.
      issues.push({code:'CHECKOUT_SERVER_QUOTE_REQUIRED',rowId:row.id});
      continue;
    }
    if(row.sellingUnitId||row.sellingUnitRevision)
      issues.push({code:'MUS_UNIT_RECHECK',rowId:row.id,productId:row.productId});
    if(row.sellingUnitId){
      if(!row.productId){issues.push({code:'PRODUCT_UNAVAILABLE',rowId:row.id});continue;}
      // A saved selling unit's pack factor and price must NEVER be inferred from
      // catalog base-unit fields. Resume is only an editor, always re-quote.
      const source=validProducts.get(row.productId);
      if(!source){issues.push({code:'PRODUCT_UNAVAILABLE',rowId:row.id});continue;}
      if(!source.active){issues.push({code:'PRODUCT_INACTIVE',rowId:row.id});continue;}
      issues.push({code:'CHECKOUT_SERVER_QUOTE_REQUIRED',rowId:row.id,productId:row.productId});
      continue;
    }
    if(!row.description&&!row.productId){issues.push({code:'LINE_INCOMPLETE',rowId:row.id});continue;}
    if(!row.productId){issues.push({code:'MANUAL_LINE_REVIEW',rowId:row.id});continue;}
    const product=validProducts.get(row.productId);
    if(!product){issues.push({code:'PRODUCT_UNAVAILABLE',rowId:row.id});continue;}
    if(!product.active){issues.push({code:'PRODUCT_INACTIVE',rowId:row.id});continue;}
    let baseUnits:number;
    try{
      baseUnits=quantityToBaseUnits(row.quantity,product.unitCode);
      if(baseUnits<=0)throw Error('INVALID');
    }catch{
      issues.push({code:'QUANTITY_INVALID',rowId:row.id});continue;
    }
    quantities.set(product.id,(quantities.get(product.id)??0)+baseUnits);
    if(!firstRowByProduct.has(product.id))firstRowByProduct.set(product.id,row.id);
    let enteredPrice:number;
    try{enteredPrice=takaToMinor(row.price);}
    catch{issues.push({code:'PRICE_REVALIDATION',rowId:row.id});continue;}
    if(!Number.isSafeInteger(product.unitPriceMinor)||product.unitPriceMinor<0||
       enteredPrice!==product.unitPriceMinor)
      issues.push({code:'PRICE_CHANGED',rowId:row.id});
  }
  for(const [id,total] of quantities){
    const product=validProducts.get(id)!;
    if(product.trackStock&&(!Number.isSafeInteger(product.availableBaseUnits)||
       product.availableBaseUnits<0||total>product.availableBaseUnits))
      issues.push({code:'STOCK_SHORTAGE',rowId:firstRowByProduct.get(id),productId:id});
  }
  if(draft.customer.id||draft.customer.name||draft.customer.phone)
    issues.push({code:'CUSTOMER_RECHECK'});
  issues.push({code:'CHECKOUT_SERVER_QUOTE_REQUIRED'});
  return {postingAllowed:false,requiresFreshCheckoutQuote:true,issues};
}
