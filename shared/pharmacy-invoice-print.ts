/** Original physical SALE evidence, never current available stock or acquisition cost. */
export type OriginalInvoiceBatch={
  batchNumber:string;expiresOn:string;manufacturer:string|null;soldBase:string;handoverId:string|null;
};
/** Customer capability response excludes internal handover identity. */
export type PublicInvoiceBatch=Omit<OriginalInvoiceBatch,'handoverId'>;
export function originalBatchPrintLines(batches:readonly (OriginalInvoiceBatch|PublicInvoiceBatch)[]|undefined,language:'bn'|'en',handoverId?:string):string[]{
  const bn=language==='bn',out:string[]=[];
  for(const b of batches??[]){
    if(handoverId!==undefined&&(!('handoverId' in b)||b.handoverId!==handoverId))continue;
    if(!b.batchNumber||!/^\d{4}-\d{2}-\d{2}$/.test(b.expiresOn)||! /^[1-9]\d*$/.test(b.soldBase))continue;
    out.push((bn?'মূল ব্যাচ: ':'Original batch: ')+b.batchNumber+' · '+(bn?'মেয়াদ: ':'Expiry: ')+b.expiresOn+' · '+b.soldBase+(bn?' পিস':' pcs'));
    if(b.manufacturer)out.push((bn?'প্রস্তুতকারক: ':'Manufacturer: ')+b.manufacturer);
  }
  return out;
}
