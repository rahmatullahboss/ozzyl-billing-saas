import {takaToMinor} from '../src/money.js';

/** Read-only FEFO suggestions applied only to an unposted, simple PCS draft.
 * The canonical checkout still validates actual batch allocation, price,
 * invoice money and stock inside its original transaction.
 */
export type BatchPriceSuggestion={
 productId:string;locationId:string;sellingUnitId:string|null;factor:string;
 configuredPriceMinor:string;totalMinor:string;unknownMrpQuantity:string;
 advisoryOnly:true;saleAllowed:false;requiresManualReview:boolean;
 quoteDigest:string;
 lines:ReadonlyArray<{quantity:string;unitPriceMinor:string;batchIds:readonly string[]}>;
 allocations:ReadonlyArray<{batchId:string;quantity:string;baseUnits:string;ceilingMinor:string|null}>;
};
export type BatchSplitRow={
 id:string;productId?:string;description:string;quantity:string;price:string;
 sellingUnitId?:string;sellingUnitQuoteVerified?:boolean;priceTier?:'RETAIL'|'WHOLESALE';
 bundleRecipeId?:string;scaleBarcode?:string;serialNumbers?:readonly string[];
 physicalPackIds?:readonly string[];saveToCatalog?:boolean;
};
const positive=(v:string)=>/^[1-9][0-9]{0,8}$/.test(v);
const money=(v:string)=>/^(0|[1-9][0-9]{0,10})$/.test(v)&&BigInt(v)<=10000000000n;
const asTaka=(v:bigint)=>(v/100n).toString()+'.'+(v%100n).toString().padStart(2,'0');
function fail():never{throw Error('PHARMACY_PRICE_SPLIT_REQUOTE_REQUIRED');}

export function buildBatchPriceDraftSplit<T extends BatchSplitRow>(input:{
 row:T;locationId:string;quote:BatchPriceSuggestion;cartLineCount:number;
 newId:()=>string;
}):T[]{
 const {row,quote}=input;
 if(!row.productId||!input.locationId||quote.advisoryOnly!==true||quote.saleAllowed!==false||
    quote.productId!==row.productId||quote.locationId!==input.locationId||
    quote.sellingUnitId!==null||quote.factor!=='1'||quote.requiresManualReview||
    quote.unknownMrpQuantity!=='0'||!positive(row.quantity)||
    row.sellingUnitId||row.bundleRecipeId||row.scaleBarcode||row.priceTier==='WHOLESALE'||
    row.serialNumbers?.length||row.physicalPackIds?.length||
    !Array.isArray(quote.lines)||!quote.lines.length||quote.lines.length>50||
    !Array.isArray(quote.allocations)||!quote.allocations.length||
    !Number.isInteger(input.cartLineCount)||input.cartLineCount+quote.lines.length-1>50)fail();
 let original:bigint;
 try{original=BigInt(takaToMinor(row.price));}catch{fail();}
 if(original===0n||!money(quote.configuredPriceMinor)||
    BigInt(quote.configuredPriceMinor)!==original||
    !money(quote.totalMinor))fail();
 let quantity=0n,total=0n;
 const flattened:string[]=[];
 for(const l of quote.lines){
   if(!positive(l.quantity)||!money(l.unitPriceMinor)||!Array.isArray(l.batchIds)||
      !l.batchIds.length||l.batchIds.some((id:string)=>typeof id!=='string'||!id))fail();
   const q=BigInt(l.quantity),price=BigInt(l.unitPriceMinor);
   if(price===0n||price>original)fail();
   quantity+=q;total+=price*q;
   flattened.push(...l.batchIds);
 }
 if(quantity!==BigInt(row.quantity)||total!==BigInt(quote.totalMinor))fail();
 if(flattened.join('|')!==quote.allocations.map(a=>a.batchId).join('|'))fail();
 if(quote.allocations.some(a=>!positive(a.quantity)||!positive(a.baseUnits)||
    (a.ceilingMinor!==null&&!money(a.ceilingMinor))))fail();
 // Recompute from the quote's exact lot ordering; never accept an unexpected
 // duplicate or leftover batch as proof of a valid split.
 const batches=new Set<string>();let allocated=0n;
 for(const a of quote.allocations){
   if(batches.has(a.batchId))fail();
   batches.add(a.batchId);allocated+=BigInt(a.quantity);
   if(a.baseUnits!==a.quantity)fail();
 }
 if(allocated!==quantity)fail();
 return quote.lines.map((l,index)=>({
   ...row,id:index===0?row.id:input.newId(),quantity:l.quantity,
   price:asTaka(BigInt(l.unitPriceMinor)),saveToCatalog:false
 }));
}
