/** PRC-01: integer-poisha catalog price preview shared by Web/Android API.
 * Catalog prices are distinct from historical GRN cost, unit price events, and
 * Pharmacy's verified pack MRP. No sale authority in this module.
 */
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {UNIT_SCALE,type UnitCode} from '../../shared/quantity-units.js';

export const priceMoney=z.string().regex(/^(0|[1-9][0-9]{0,10})$/).refine(v=>BigInt(v)<=10000000000n);
export const priceRow=z.strictObject({
 productId:z.string().uuid(),oldPriceMinor:priceMoney,
 expectedCostPriceMinor:priceMoney.nullable(),expectedUnitVersion:z.number().int().min(1).max(2147483647),
 newPriceMinor:priceMoney
});
export const priceChangeInput=z.strictObject({
 reason:z.string().trim().min(8).max(240),
 rows:z.array(priceRow).min(1).max(100)
}).superRefine((v,ctx)=>{
 const seen=new Set<string>();
 for(const [i,row] of v.rows.entries()){
  if(seen.has(row.productId))ctx.addIssue({code:'custom',path:['rows',i,'productId'],message:'DUPLICATE_PRODUCT'});
  seen.add(row.productId);
  if(row.oldPriceMinor===row.newPriceMinor)ctx.addIssue({code:'custom',path:['rows',i,'newPriceMinor'],message:'UNCHANGED_PRICE'});
 }
});
export type PriceChangeInput=z.infer<typeof priceChangeInput>;
export type PriceChangeRow=PriceChangeInput['rows'][number];
export function orderedRows(rows:readonly PriceChangeRow[]){return [...rows].sort((a,b)=>a.productId.localeCompare(b.productId));}
export function previewDigest(shopId:string,input:PriceChangeInput):string{
 return createHash('sha256').update(JSON.stringify({version:1,shopId,reason:input.reason,rows:orderedRows(input.rows)})).digest('hex');
}
export function moneyRatioCeil(money:string,factor:bigint,quantity:string):string|null{
 if(!/^(0|[1-9][0-9]{0,15})$/.test(money)||!/^[1-9][0-9]{0,15}$/.test(quantity))return null;
 const qty=BigInt(quantity);
 if(!qty||factor<1n)return null;
 const value=(BigInt(money)*factor+qty-1n)/qty;
 return value>10000000000n?null:value.toString();
}
export function marginSuggestion(costMinor:string|null,currentMinor:string,marginBps:number):{
 suggestedPriceMinor:string|null;grossMarginBps:number|null;belowTarget:boolean;costUnknown:boolean
}{
 if(!Number.isInteger(marginBps)||marginBps<0||marginBps>8000)throw Error('INVALID_TARGET_MARGIN');
 if(costMinor===null)return {suggestedPriceMinor:null,grossMarginBps:null,belowTarget:false,costUnknown:true};
 const cost=BigInt(costMinor),price=BigInt(currentMinor),den=BigInt(10000-marginBps);
 const suggested=(cost*10000n+den-1n)/den;
 const gross=price===0n?null:Number((price-cost)*10000n/price);
 return {
  suggestedPriceMinor:suggested<=10000000000n?suggested.toString():null,
  grossMarginBps:gross,
  belowTarget:price<suggested,
  costUnknown:false
 };
}
export function evaluateProductPrice(input:{
 productId:string;name:string;sku:string|null;unitCode:UnitCode;currentPriceMinor:string;catalogCostMinor:string|null;
 lastReceiptCostMinor:string|null;lastReceiptBaseUnits:string|null;previousReceiptCostMinor:string|null;previousReceiptBaseUnits:string|null;
 marginBps:number;regulated:boolean
}){
 const factor=BigInt(UNIT_SCALE[input.unitCode]);
 const latest= input.lastReceiptCostMinor&&input.lastReceiptBaseUnits
  ?moneyRatioCeil(input.lastReceiptCostMinor,factor,input.lastReceiptBaseUnits):null;
 const previous=input.previousReceiptCostMinor&&input.previousReceiptBaseUnits
  ?moneyRatioCeil(input.previousReceiptCostMinor,factor,input.previousReceiptBaseUnits):null;
 const cost=latest??input.catalogCostMinor;
 const margin=marginSuggestion(cost,input.currentPriceMinor,input.marginBps);
 let movement:'INCREASE'|'DECREASE'|'SAME'|'FIRST_RECEIPT'|'NO_RECEIPT'='NO_RECEIPT';
 if(latest!==null&&previous===null)movement='FIRST_RECEIPT';
 else if(latest!==null&&previous!==null){
  // Compare exact purchase ratios, not independently rounded displayed costs.
  const left=BigInt(input.lastReceiptCostMinor!)*BigInt(input.previousReceiptBaseUnits!);
  const right=BigInt(input.previousReceiptCostMinor!)*BigInt(input.lastReceiptBaseUnits!);
  movement=left>right?'INCREASE':left<right?'DECREASE':'SAME';
 }
 return {productId:input.productId,name:input.name,sku:input.sku,unitCode:input.unitCode,
  currentPriceMinor:input.currentPriceMinor,catalogCostMinor:input.catalogCostMinor,
  latestGrnUnitCostMinor:latest,previousGrnUnitCostMinor:previous,
  costBasis:latest!==null?'LATEST_RECEIPT':input.catalogCostMinor!==null?'MANUAL_CATALOG_COST':'UNKNOWN',
  purchaseTrend:movement,regulated:input.regulated,...margin};
}
