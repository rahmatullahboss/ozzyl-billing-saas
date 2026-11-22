import {planPurchaseReceiptQuantity} from '../../shared/purchase-receiving-quantity.js';
import {physicalPackReceipt,emptySerialPackReceipt,type SerialPackReceiptDraft} from './SerialPackReceiptEditor.js';
import type {ExplicitSerialPackReceipt} from '../../src/commerce/serial-physical-pack-persistence.js';

export type PharmacyReceiptBatch={batchNumber:string;expiresOn:string;sourceReference:string;manufacturer?:string};
export type ReceivingAuthority={locations:{id:string;name:string;code:string}[];packRequired:boolean;packReady:boolean};
export type ReceiptLineDraftSource={purchaseOrderLineId:string;productName:string;packQuantity:string;baseUnitsPerPack:string;
  receivedBaseUnits:string;pharmacyBatchRequired:boolean;manufacturerRequired?:boolean;serialPackRequired?:boolean};
export type ReceiptPayload={reference:string|null;destinationLocationId?:string;lines:Array<{
  purchaseOrderLineId:string;receivePacks:string;pharmacyBatch?:PharmacyReceiptBatch;serialNumbers?:string[];physicalPack?:ExplicitSerialPackReceipt}>};

/** UI validation only. The original locked GRN transaction remains authoritative. */
export function buildPurchaseReceiptDraft(input:{
  lines:ReceiptLineDraftSource[];receiving?:ReceivingAuthority;destination:string;reference:string;
  receivePacks:Record<string,string>;pharmacyReceipt:Record<string,PharmacyReceiptBatch>;
  serialCapability:boolean;serialText:Record<string,string>;packDrafts:Record<string,SerialPackReceiptDraft>;
}):ReceiptPayload{
  const {receiving,destination}=input;
  if(receiving&&!receiving.locations.some(l=>l.id===destination))throw Error('Select an available receiving location / প্রাপ্তির লোকেশন নির্বাচন করুন');
  const seen=new Set<string>();
  const lines:ReceiptPayload['lines']=[];
  for(const line of input.lines){
    const id=line.purchaseOrderLineId,receivePacks=input.receivePacks[id]?.trim();
    if(!receivePacks)continue;
    let expected:string;
    try{
      // Cost is intentionally zero: only exact quantity validation belongs to UI.
      expected=planPurchaseReceiptQuantity({orderedPacks:line.packQuantity,baseUnitsPerPack:line.baseUnitsPerPack,
        receivedBeforeBaseUnits:line.receivedBaseUnits,receivePacks,costPerPackMinor:'0'}).receivedBaseUnits;
    }catch(e){throw Error(line.productName+': '+(e as Error).message);}
    const selected:ReceiptPayload['lines'][number]={purchaseOrderLineId:id,receivePacks};
    if(line.pharmacyBatchRequired){
      const batch=input.pharmacyReceipt[id];
      if(!batch||batch.batchNumber.trim().length<2||batch.sourceReference.trim().length<8||
        !/^\d{4}-\d{2}-\d{2}$/.test(batch.expiresOn))throw Error(line.productName+': Medicine Batch, Expiry ও Supplier Lot Reference বাধ্যতামূলক');
      const manufacturer=batch.manufacturer?.trim();
      if(line.manufacturerRequired&&(!manufacturer||manufacturer.length<2||manufacturer.length>160))
        throw Error(line.productName+': Manufacturer / প্রস্তুতকারক বাধ্যতামূলক');
      selected.pharmacyBatch={batchNumber:batch.batchNumber.trim(),expiresOn:batch.expiresOn,sourceReference:batch.sourceReference.trim(),...(line.manufacturerRequired?{manufacturer}: {})};
    }
    if(line.serialPackRequired){
      if(!receiving?.packReady||!input.serialCapability)throw Error('Serial pack writer is not available');
      Object.assign(selected,physicalPackReceipt(input.packDrafts[id]??emptySerialPackReceipt(),destination));
    }else if(input.serialCapability){
      selected.serialNumbers=(input.serialText[id]||'').split(/[\r\n,]+/).map(s=>s.trim()).filter(Boolean);
    }
    if(selected.serialNumbers?.length&&(selected.serialNumbers.length>500||BigInt(selected.serialNumbers.length)!==BigInt(expected)))
      throw Error(line.productName+': Exact serial count must match received base units ('+expected+')');
    for(const serial of selected.serialNumbers??[]){
      if(serial.length<4||serial.length>120||/[\x00-\x1F\x7F]/.test(serial))throw Error(line.productName+': Invalid serial length');
      // Match the existing GRN normalizer (trim + uppercase).
      const normalized=serial.toUpperCase();
      if(seen.has(normalized))throw Error('Duplicate serial in receipt: '+serial);
      seen.add(normalized);
    }
    lines.push(selected);
  }
  if(!lines.length)throw Error('যে পণ্য বাস্তবে পেয়েছেন তার প্যাকেট সংখ্যা লিখুন');
  return {reference:input.reference.trim()||null,lines,...(receiving?{destinationLocationId:destination}:{})};
}
