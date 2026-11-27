/** Extract only unambiguous, explicitly labelled OCR candidates for review. */
export type DocumentDraftFields=Record<string,string>;
const bengaliDigits='০১২৩৪৫৬৭৮৯';
export const asciiDigits=(value:string)=>value.replace(/[০-৯]/g,ch=>String(bengaliDigits.indexOf(ch)));

const names:Record<string,RegExp[]>={
 name:[/^(?:Product(?: Name)?|Item(?: Name)?|পণ্যের নাম|পণ্য)\s*[:：-]\s*(.+)$/i],
 productName:[/^(?:Product(?: Name)?|Item(?: Name)?|পণ্যের নাম|পণ্য)\s*[:：-]\s*(.+)$/i],
 sku:[/^(?:SKU|Item Code|Product Code|কোড)\s*[:：#-]\s*([\w-]{2,48})$/i],
 price:[/^(?:Sale Price|Selling Price|Unit Price|বিক্রয় মূল্য|বিক্রয় মূল্য)\s*[:：-]\s*(.+)$/i],
 unitPrice:[/^(?:Sale Price|Selling Price|Unit Price|বিক্রয় মূল্য|বিক্রয় মূল্য)\s*[:：-]\s*(.+)$/i],
 costPrice:[/^(?:Cost Price|Purchase Price|ক্রয় মূল্য|ক্রয় মূল্য)\s*[:：-]\s*(.+)$/i],
 quantity:[/^(?:Quantity|Qty|পরিমাণ|সংখ্যা)\s*[:：-]\s*([0-9০-৯.,]+)$/i],
 supplierName:[/^(?:Supplier(?: Name)?|Vendor(?: Name)?|সরবরাহকারী)\s*[:：-]\s*(.+)$/i],
 invoiceNumber:[/^(?:Invoice(?: No\.?| Number| #)?|Bill No\.?|চালান নম্বর)\s*[:：#-]\s*(\S[\w-]{1,60})$/i],
 reference:[/^(?:Reference|Ref(?:erence)? No\.?|রেফারেন্স)\s*[:：#-]\s*([\w-]{3,60})$/i],
 customerName:[/^(?:Customer(?: Name)?|Buyer|গ্রাহকের নাম|ক্রেতা)\s*[:：-]\s*(.+)$/i],
 phone:[/^(?:Mobile|Phone(?: No\.?| Number)?|মোবাইল|ফোন)\s*[:：-]\s*([+০-৯0-9\s-]{8,22})$/i],
 address:[/^(?:Address|ঠিকানা)\s*[:：-]\s*(.+)$/i],
 date:[/^(?:Date|Issue Date|তারিখ)\s*[:：-]\s*([\d০-৯/-]{6,12})$/i],
 description:[/^(?:Description|Details|Purpose|বিবরণ|উদ্দেশ্য)\s*[:：-]\s*(.+)$/i],
 purpose:[/^(?:Purpose|উদ্দেশ্য)\s*[:：-]\s*(.+)$/i],
 payee:[/^(?:Payee(?: Name)?|প্রাপকের নাম)\s*[:：-]\s*(.+)$/i],
 chequeNumber:[/^(?:Cheque(?: Number| No\.?| #)?|Check(?: No\.?| Number)?|চেক নম্বর)\s*[:：#-]\s*([\d০-৯-]{3,30})$/i],
 amount:[/^(?:Total Amount|Amount|Total|Grand Total|মোট টাকা|টাকার পরিমাণ)\s*[:：-]\s*(.+)$/i],
};
const monetary=new Set(['price','unitPrice','costPrice','amount']);
export function extractDocumentCandidates(raw:string,server:DocumentDraftFields,keys:readonly string[]):DocumentDraftFields {
  const lines=raw.slice(0,10_000).split(/[\r\n]+/).map(line=>line.trim()).filter(Boolean);
  const result:DocumentDraftFields={};
  for(const key of keys) {
    const found=new Set<string>();
    const normalized=(raw:string)=>{
      let value=asciiDigits(raw.trim().slice(0,160));
      if(monetary.has(key))value=value.replace(/(?:BDT|Tk\.?|৳)/gi,'').replace(/,/g,'').trim();
      if(key==='phone')value=value.replace(/\s/g,'');
      return value;
    };
    const direct=server[key];
    if(typeof direct==='string'&&direct.trim()&&direct.length<=160)found.add(normalized(direct));
    if(key==='price'&&typeof server.unitPrice==='string')found.add(normalized(server.unitPrice));
    if(key==='name'&&typeof server.productName==='string')found.add(normalized(server.productName));
    for(const line of lines)for(const pattern of names[key]??[]){
      const match=pattern.exec(line);
      if(match)found.add(normalized(match[1]));
    }
    if(found.size!==1)continue; // ambiguous amounts/names never auto-fill
    let value=[...found][0];
    if(monetary.has(key)){
      if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(value)||Number(value)<=0)continue;
    }
    if(key==='quantity'&&!/^\d{1,7}(?:\.\d{1,3})?$/.test(value.replace(/,/g,'')))continue;
    if(key==='phone')value=value.replace(/\s/g,'');
    result[key]=value;
  }
  return result;
}
