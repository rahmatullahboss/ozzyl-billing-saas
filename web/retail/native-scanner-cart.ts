import {defaultCartQuantity,quantityToBaseUnits,baseUnitsToQuantity} from '../../shared/quantity-units.js';
import {normalizeProductBarcode} from './barcode-capture.js';
import {activeSellingUnits} from '../commerce/selling-unit-presentation.js';
import type {ShopProduct} from '../StoreTools.js';

export type NativeSelection={barcode:string;steps:number};
/** Exact MUS A00 frozen v1 authoritative quote, provided by authenticated server only. */
export type ServerSellingUnitQuote={
  productId:string;
  sellingUnitId:string;
  sellingUnitVersion:number;
  sellingUnitCode:string;
  sellingQuantity:string;
  sellingFactor:string;
  sellingUnitPriceMinor:string;
  priceMode:'RETAIL'|'WHOLESALE';
  baseStockUnits:string;
  lineTotalMinor:string;
};
/** Only attach a sellingUnitQuote resolved by the authenticated server scanner/quote routes. */
export type ServerScaleScanQuote={
  barcode:string;quantity:string;unitPriceMinor:number;baseUnits:string;
  unitCode:NonNullable<ShopProduct['unitCode']>;
};
export type ResolvedSelection={selection:NativeSelection;product:ShopProduct;
  sellingUnitQuote?:ServerSellingUnitQuote;scaleQuote?:ServerScaleScanQuote};
export type CartLine={
  id:string;description:string;quantity:string;price:string;productId?:string;
  sellingUnitId?:string;sellingUnitQuoteVerified?:boolean;
  sellingFactor?:string;sellingUnitVersion?:number;priceTier?:'RETAIL'|'WHOLESALE';
  scaleBarcode?:string;scaleQuoteVerified?:boolean;bundleRecipeId?:string
};
const FACTOR=/^[1-9][0-9]{0,17}$/;
const MINOR=/^(?:0|[1-9][0-9]{0,10})$/;
const INTEGER_QUANTITY=/^[1-9][0-9]{0,8}$/;

export function checkNativeScanSelection(input:unknown,allowSellingUnits=false):NativeSelection[]{
  if(!Array.isArray(input)||input.length>60)throw Error('একবারে সর্বোচ্চ ৬০ ধরনের পণ্য স্ক্যান করুন');
  const seen=new Set<string>();
  return input.map((part:unknown)=>{
    if(!part||typeof part!=='object')throw Error('স্ক্যান তালিকা সঠিক নয়');
    const {barcode,steps}=part as {barcode:unknown;steps:unknown};
    const canonical=typeof barcode==='string' &&
      (normalizeProductBarcode(barcode)===barcode ||
        (allowSellingUnits && barcode.length<=128 && barcode.length>=1 &&
         barcode===barcode.trim() && /^[A-Za-z0-9_-]+$/.test(barcode)));
    if(!canonical||
      typeof steps!=='number'||!Number.isSafeInteger(steps)||steps<1||steps>999||
      seen.has(barcode))throw Error('স্ক্যান তালিকার কোড বা পরিমাণ সঠিক নয়');
    seen.add(barcode);
    return {barcode,steps};
  });
}

function baseForCartLine(line:CartLine,product:ShopProduct):bigint{
  if(line.sellingUnitId){
    // The factor is only an advisory stock estimate, never a price/posting
    // authorization. Requoted rows must remain visible while price is pending.
    if(!line.sellingFactor||!FACTOR.test(line.sellingFactor)||
       !INTEGER_QUANTITY.test(line.quantity))throw Error('Unit factor/quantity requires refresh');
    return BigInt(line.quantity)*BigInt(line.sellingFactor);
  }
  return BigInt(quantityToBaseUnits(line.quantity,product.unitCode??'PCS'));
}

/**
 * Atomic, frontend-only scanner cart merge. A00 must resolve selling-unit
 * barcode + quote on the authenticated API before using the new branch.
 * Neither this display price nor any client factor is financial authority:
 * the canonical checkout must independently enforce the selected unit.
 */
export function mergeNativeScanSelection(
  current:readonly CartLine[],
  batch:readonly ResolvedSelection[],
  nextId:()=>string
):CartLine[]{
  const result=current.map(line=>({...line}));
  for(const {selection,product,sellingUnitQuote:quote,scaleQuote} of batch){
    if(!product.active)throw Error('স্ক্যান করা পণ্যটি এখন সক্রিয় নয়');
    if(quote&&scaleQuote)throw Error('একটি barcode-এ একাধিক বিক্রয় ধরন গ্রহণযোগ্য নয়');
    if(scaleQuote){
      if(!product.trackStock||scaleQuote.barcode!==selection.barcode||
        scaleQuote.unitCode!==product.unitCode||
        !Number.isSafeInteger(scaleQuote.unitPriceMinor)||
        scaleQuote.unitPriceMinor<0||scaleQuote.unitPriceMinor>10_000_000_000)
        throw Error('Scale barcode-এর product/price evidence অসম্পূর্ণ');
      const base=quantityToBaseUnits(scaleQuote.quantity,scaleQuote.unitCode);
      if(String(base)!==scaleQuote.baseUnits||base<=0)
        throw Error('Scale barcode-এর পরিমাণ মিলছে না');
      if(selection.steps>30)throw Error('স্ক্যানের সংখ্যা অবৈধ');
      for(let i=0;i<selection.steps;i++){
        const blank=result.find(line=>!line.description.trim()&&!line.productId);
        const next:CartLine={id:blank?.id??nextId(),productId:product.id,
          description:product.name,quantity:scaleQuote.quantity,
          price:(scaleQuote.unitPriceMinor/100).toFixed(2),
          scaleBarcode:selection.barcode,scaleQuoteVerified:true};
        if(blank)Object.assign(blank,next);
        else result.push(next);
      }
    }else if(quote){
      const unit=activeSellingUnits(product).find(item=>item.id===quote.sellingUnitId);
      // Scan cannot itself grant wholesale; the separate manual tier/quote path
      // must be explicitly authorized. Never accept a browser-derived factor/price.
      if(!unit||!unit.barcode||unit.barcode!==selection.barcode||
        quote.productId!==product.id||quote.sellingUnitVersion!==unit.version||
        quote.sellingUnitCode!==unit.code||quote.sellingFactor!==unit.baseUnitsPerUnit||
        !FACTOR.test(quote.sellingFactor)||!MINOR.test(quote.sellingUnitPriceMinor)||
        BigInt(quote.sellingUnitPriceMinor)>10_000_000_000n||
        quote.priceMode!=='RETAIL'||
        quote.sellingQuantity!==String(selection.steps)||
        quote.baseStockUnits!==(BigInt(quote.sellingFactor)*BigInt(selection.steps)).toString()||
        !MINOR.test(quote.lineTotalMinor)||
        BigInt(quote.lineTotalMinor)!==BigInt(quote.sellingUnitPriceMinor)*BigInt(selection.steps))
        throw Error('Selling-unit barcode or authoritative server quote is invalid');
      const matches=(line:CartLine)=>line.productId===product.id &&
        line.sellingUnitId===unit.id&&(line.priceTier??'RETAIL')===quote.priceMode;
      const existing=result.find(matches);
      const count=(existing?BigInt(existing.quantity):0n)+BigInt(selection.steps);
      if(count<=0n||count>1_000_000_000n)throw Error('স্ক্যানের পরিমাণ সীমার বাইরে');
      // A quote for the new scans cannot certify the combined old+new quantity.
      const quoteMatchesTotal=count===BigInt(selection.steps);
      const updated:CartLine={
        id:existing?.id??nextId(),productId:product.id,description:product.name,
        quantity:count.toString(),price:quoteMatchesTotal
          ?(Number(quote.sellingUnitPriceMinor)/100).toFixed(2):'',
        sellingUnitId:unit.id,sellingFactor:unit.baseUnitsPerUnit,
        sellingUnitVersion:unit.version,
        sellingUnitQuoteVerified:quoteMatchesTotal,priceTier:quote.priceMode
      };
      if(existing)Object.assign(existing,updated);
      else {
        const empty=result.find(line=>!line.description.trim()&&!line.productId);
        if(empty)Object.assign(empty,updated);
        else result.push(updated);
      }
    }else{
      if(product.barcodeCode!==selection.barcode)
        throw Error('স্ক্যান করা পণ্যটি এখন সক্রিয় নয়');
      const unit=product.unitCode??'PCS';
      const step=quantityToBaseUnits(defaultCartQuantity(unit),unit);
      const existing=result.find(line=>line.productId===product.id&&!line.sellingUnitId&&
        !line.scaleBarcode&&!line.bundleRecipeId);
      const currentBase=existing?quantityToBaseUnits(existing.quantity,unit):0;
      const combined=currentBase+step*selection.steps;
      if(!Number.isSafeInteger(combined)||combined<=0||combined>1_000_000_000)
        throw Error('স্ক্যানের পরিমাণ সীমার বাইরে');
      if(existing)existing.quantity=baseUnitsToQuantity(combined,unit);
      else{
        const empty=result.find(line=>!line.description.trim()&&!line.productId);
        const next:CartLine={
          id:empty?.id??nextId(),productId:product.id,
          description:product.name,quantity:baseUnitsToQuantity(combined,unit),
          price:(product.unitPriceMinor/100).toFixed(2)
        };
        if(empty)Object.assign(empty,next);
        else result.push(next);
      }
    }
    if(result.length>50)throw Error('এক বিলে সর্বোচ্চ ৫০টি লাইন');
    // Check aggregate canonical base consumption across the same product.
    // Piece and Box are separate cart rows but draw from ONE physical balance.
    if(product.trackStock){
      if(!Number.isSafeInteger(product.availablePieces)||product.availablePieces!<0)
        throw Error(product.name+'-এর পর্যাপ্ত স্টক নেই');
      let totalBase=0n;
      for(const line of result)if(line.productId===product.id)
        totalBase+=baseForCartLine(line,product);
      if(totalBase>BigInt(product.availablePieces!))
        throw Error(product.name+'-এর পর্যাপ্ত স্টক নেই');
    }
  }
  return result;
}
