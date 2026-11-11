import {defaultCartQuantity,quantityToBaseUnits,baseUnitsToQuantity} from '../../shared/quantity-units.js';
import {normalizeProductBarcode} from './barcode-capture.js';
import type {ShopProduct} from '../StoreTools.js';

export type NativeSelection={barcode:string;steps:number};
export type ResolvedSelection={selection:NativeSelection;product:ShopProduct};
export type CartLine={id:string;description:string;quantity:string;price:string;productId?:string};

export function checkNativeScanSelection(input:unknown):NativeSelection[]{
  if(!Array.isArray(input)||input.length>60)throw Error('একবারে সর্বোচ্চ ৬০ ধরনের পণ্য স্ক্যান করুন');
  const seen=new Set<string>();
  return input.map((part:unknown)=>{
    if(!part||typeof part!=='object')throw Error('স্ক্যান তালিকা সঠিক নয়');
    const {barcode,steps}=part as {barcode:unknown;steps:unknown};
    if(typeof barcode!=='string'||normalizeProductBarcode(barcode)!==barcode||
      typeof steps!=='number'||!Number.isSafeInteger(steps)||steps<1||steps>999||
      seen.has(barcode))throw Error('স্ক্যান তালিকার কোড বা পরিমাণ সঠিক নয়');
    seen.add(barcode);
    return {barcode,steps};
  });
}

/**
 * Pure, atomic merge. Products must be freshly resolved with the existing
 * tenant-scoped scanner API; no native price/stock is trusted. On any shortage,
 * do not partially mutate the bill.
 */
export function mergeNativeScanSelection(
  current:readonly CartLine[],
  batch:readonly ResolvedSelection[],
  nextId:()=>string
):CartLine[]{
  const result=current.map(line=>({...line}));
  for(const {selection,product} of batch){
    if(!product.active||product.barcodeCode!==selection.barcode)
      throw Error('স্ক্যান করা পণ্যটি এখন সক্রিয় নয়');
    const unit=product.unitCode??'PCS';
    const step=quantityToBaseUnits(defaultCartQuantity(unit),unit);
    const existing=result.find(line=>line.productId===product.id);
    const currentBase=existing?quantityToBaseUnits(existing.quantity,unit):0;
    const combined=currentBase+step*selection.steps;
    if(product.trackStock&&(!Number.isSafeInteger(product.availablePieces)||combined>(product.availablePieces??0)))
      throw Error(product.name+'-এর পর্যাপ্ত স্টক নেই');
    if(!Number.isSafeInteger(combined)||combined<=0||combined>1_000_000_000)
      throw Error('স্ক্যানের পরিমাণ সীমার বাইরে');
    if(existing){
      existing.quantity=baseUnitsToQuantity(combined,unit);
    }else{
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
  return result;
}
