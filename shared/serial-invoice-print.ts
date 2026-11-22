/** Immutable sale-specific serial/warranty facts. Never derive from current stock state or product configuration. */
export type OriginalInvoiceSerial={
 unitId:string;serialNumber:string;brand:string;model:string;
 brandWarrantyMonths:number;shopWarrantyMonths:number;brandTerms:string;shopTerms:string;
 startedAt:string|null;brandExpiresAt:string|null;shopExpiresAt:string|null;
 handoverId:string|null;
 warrantyId?:string;invoiceId?:string;invoiceNumber?:string;deliveredRecordedAt?:string|null;handedOverOn?:string|null;
 carryoverFromWarrantyId?:string|null;carryoverClaimId?:string|null;
 carryoverSerialNumber?:string|null;carryoverInvoiceNumber?:string|null;
};
export function originalSerialPrintLines(serials:readonly OriginalInvoiceSerial[]|undefined,language:'bn'|'en',handoverId?:string):string[]{
 const bn=language==='bn';
 const fmt=(day:string|null)=>day?new Date(day).toLocaleDateString(bn?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',year:'numeric',month:'short',day:'numeric'}):null;
 const out:string[]=[];
 for(const s of serials??[]){
   if(handoverId&&s.handoverId!==handoverId)continue;
   out.push('Serial / IMEI: '+s.serialNumber+(s.brand||s.model?' · '+[s.brand,s.model].filter(Boolean).join(' '):''));
   if(!s.startedAt){out.push(bn?'মূল বরাদ্দ · ওয়ারেন্টি শুরু হয়নি':'Original allocation · warranty not activated');continue;}
   if(s.handedOverOn)out.push((bn?'প্রকৃত হস্তান্তর: ':'Physical handover: ')+fmt(s.handedOverOn));
   else if(s.deliveredRecordedAt)out.push((bn?'হস্তান্তর নথিভুক্ত: ':'Delivery recorded: ')+fmt(s.deliveredRecordedAt));
   if(s.carryoverFromWarrantyId){
     out.push(bn?'প্রতিস্থাপন: মূল ওয়ারেন্টির অবশিষ্ট মেয়াদ (মেয়াদ পুনরায় শুরু হয়নি)':'Replacement: remaining original warranty (no restart)');
     if(s.carryoverSerialNumber)out.push((bn?'পূর্বের Serial / IMEI: ':'Previous Serial / IMEI: ')+s.carryoverSerialNumber);
     if(s.carryoverInvoiceNumber)out.push((bn?'পূর্বের মেমো: ':'Previous invoice: ')+s.carryoverInvoiceNumber);
   }
   out.push((bn?'মূল ওয়ারেন্টি শুরু: ':'Original warranty start: ')+fmt(s.startedAt));
   if(s.brandWarrantyMonths>0)out.push((bn?'ব্র্যান্ড: ':'Brand: ')+s.brandWarrantyMonths+(bn?' মাস':' months')+(s.brandExpiresAt?' · '+(bn?'শেষ: ':'Until: ')+fmt(s.brandExpiresAt):''));
   if(s.shopWarrantyMonths>0)out.push((bn?'দোকান: ':'Shop: ')+s.shopWarrantyMonths+(bn?' মাস':' months')+(s.shopExpiresAt?' · '+(bn?'শেষ: ':'Until: ')+fmt(s.shopExpiresAt):''));
   if(s.brandTerms)out.push((bn?'ব্র্যান্ড শর্ত: ':'Brand terms: ')+s.brandTerms);
   if(s.shopTerms)out.push((bn?'দোকানের শর্ত: ':'Shop terms: ')+s.shopTerms);
 }
 if(out.length)out.push(bn?'মূল বিক্রয়ের ওয়ারেন্টি ইতিহাস; বর্তমান ক্লেইম যোগ্যতা নয়।':'Original sale warranty evidence; not current claim eligibility.');
 return out;
}
