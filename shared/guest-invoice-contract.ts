/**
 * Standalone guest invoice (not a POS sale / verified payment / tax document).
 * This module is shared by the website and bundled Capacitor React app.
 * POS stock, tenant invoice numbering, cash and ledgers are not accessed.
 */
export const guestCurrencies={
  BDT:2,USD:2,EUR:2,GBP:2,INR:2,JPY:0,KWD:3
} as const;
export type GuestCurrency=keyof typeof guestCurrencies;
export type GuestLanguage='bn'|'en';
export type GuestTemplate='classic'|'minimal'|'modern'|'ledger'|'blue'|'emerald';
export type GuestPaper='A4'|'A5'|'LETTER';
export type GuestInvoiceLine={id:string;description:string;unit:string;quantity:string;unitPrice:string};
export type GuestInvoice={
  schema:1;
  id:string;
  number:string; // LOCAL, never a merchant/server/fiscal invoice serial
  updatedAt:string;
  businessName:string;businessAddress:string;businessPhone:string;
  customerName:string;customerAddress:string;customerPhone:string;
  issueDate:string;dueDate:string;
  currency:GuestCurrency;language:GuestLanguage;template:GuestTemplate;paper:GuestPaper;
  lines:GuestInvoiceLine[];
  discount:string;taxRate:string;shipping:string;paid?:string; // recorded manually, never a POS payment
  notes:string;terms:string;
};
export type GuestTotals={
  currency:GuestCurrency;scale:number;
  lines:{id:string;amountMinor:bigint}[];
  subtotalMinor:bigint;discountMinor:bigint;taxMinor:bigint;
  shippingMinor:bigint;totalMinor:bigint;paidMinor:bigint;dueMinor:bigint;
};

const MAX_MINOR=99999999999999n;
function isDate(v:string):boolean{
  if(!/^20\d\d-\d\d-\d\d$/.test(v))return false;
  const d=new Date(v+'T00:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
function decimalParts(value:string,scale:number):bigint{
  if(typeof value!=='string'||value.length>20||!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,9})?$/.test(value))
    throw Error('টাকার পরিমাণ সঠিক নয়');
  const [whole,fraction='']=value.split('.');
  if(fraction.length>scale&&/[^0]/.test(fraction.slice(scale)))
    throw Error('নির্বাচিত মুদ্রায় অতিরিক্ত দশমিক ঘর আছে');
  const normalized=(fraction.slice(0,scale)).padEnd(scale,'0');
  const result=BigInt(whole)*10n**BigInt(scale)+BigInt(normalized||'0');
  if(result>MAX_MINOR)throw Error('টাকার পরিমাণ সীমার বাইরে');
  return result;
}
function quantityThousandths(value:string):bigint{
  if(typeof value!=='string'||!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(value))
    throw Error('পরিমাণ ৩ দশমিক পর্যন্ত লিখুন');
  const [whole,fraction='']=value.split('.');
  const result=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  if(result<=0n)throw Error('পরিমাণ শূন্য হতে পারে না');
  return result;
}
function halfUp(numerator:bigint,denominator:bigint):bigint{
  return (numerator+denominator/2n)/denominator;
}
export function calculateGuestInvoice(invoice:GuestInvoice):GuestTotals {
  const scale=guestCurrencies[invoice.currency];
  if(scale===undefined)throw Error('মুদ্রা সমর্থিত নয়');
  if(invoice.lines.length<1||invoice.lines.length>50)
    throw Error('একটি থেকে ৫০টি আইটেম দিতে পারবেন');
  let subtotalMinor=0n;
  const lines=invoice.lines.map(line=>{
    if(!line.description.trim()||line.description.length>240)throw Error('প্রতিটি আইটেমের নাম লিখুন');
    const unit=decimalParts(line.unitPrice,scale);
    const qty=quantityThousandths(line.quantity);
    const amountMinor=halfUp(unit*qty,1000n);
    subtotalMinor+=amountMinor;
    return {id:line.id,amountMinor};
  });
  const discountMinor=decimalParts(invoice.discount||'0',scale);
  const shippingMinor=decimalParts(invoice.shipping||'0',scale);
  const taxBasis=subtotalMinor-discountMinor;
  if(taxBasis<0n)throw Error('ডিসকাউন্ট মোট মূল্যের বেশি হতে পারে না');
  if(!/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/.test(invoice.taxRate||'0'))
    throw Error('ট্যাক্সের হার সঠিক নয়');
  const [taxWhole,taxFrac='']=(invoice.taxRate||'0').split('.');
  const taxBps=BigInt(taxWhole)*100n+BigInt(taxFrac.padEnd(2,'0'));
  if(taxBps>10000n)throw Error('ট্যাক্সের হার ১০০% এর বেশি হতে পারে না');
  const taxMinor=halfUp(taxBasis*taxBps,10000n);
  const totalMinor=taxBasis+taxMinor+shippingMinor;
  if(totalMinor>MAX_MINOR)throw Error('মোট টাকার পরিমাণ সীমার বাইরে');
  const paidMinor=decimalParts(invoice.paid??'0',scale);
  if(paidMinor>totalMinor)throw Error('পরিশোধিত অর্থ মোটের বেশি হতে পারে না');
  return {currency:invoice.currency,scale,lines,subtotalMinor,discountMinor,taxMinor,shippingMinor,totalMinor,paidMinor,dueMinor:totalMinor-paidMinor};
}
export function formatGuestMoney(minor:bigint,currency:GuestCurrency,language:GuestLanguage):string{
  const scale=guestCurrencies[currency];
  const base=10n**BigInt(scale);
  const whole=minor/base;
  const frac=minor%base;
  const decimal=Number(whole)+(scale?Number(frac)/Number(base):0);
  if(!Number.isSafeInteger(Number(whole)))throw Error('টাকার পরিমাণ সীমার বাইরে');
  return new Intl.NumberFormat(language==='bn'?'bn-BD':'en-US',{
    style:'currency',currency,minimumFractionDigits:scale,maximumFractionDigits:scale
  }).format(decimal);
}
export function validateGuestInvoice(invoice:GuestInvoice):void {
  if(invoice.schema!==1||!/^LOCAL-[A-Za-z0-9-]{8,70}$/.test(invoice.number)||
    !/^[a-f0-9-]{36}$/i.test(invoice.id))throw Error('লোকাল ডকুমেন্ট পরিচয় সঠিক নয়');
  if(!invoice.businessName.trim()||!invoice.customerName.trim()||
    invoice.businessName.length>150||invoice.customerName.length>150)
    throw Error('ব্যবসা ও গ্রাহকের নাম প্রয়োজন');
  if(!isDate(invoice.issueDate)||!isDate(invoice.dueDate)||invoice.dueDate<invoice.issueDate)
    throw Error('ইস্যু ও নির্ধারিত তারিখ সঠিক নয়');
  if(!['bn','en'].includes(invoice.language)||!['A4','A5','LETTER'].includes(invoice.paper)||
     !['classic','minimal','modern','ledger','blue','emerald'].includes(invoice.template))
    throw Error('ডকুমেন্টের বিন্যাস সঠিক নয়');
  for(const key of ['businessAddress','businessPhone','customerAddress','customerPhone','notes','terms'] as const)
    if(invoice[key].length>1500)throw Error('ডকুমেন্টে অতিরিক্ত বড় লেখা রয়েছে');
  calculateGuestInvoice(invoice);
}
export function newGuestInvoice():GuestInvoice{
  const now=new Date();
  // Guest Invoice Maker is global: use the device's local calendar date,
  // not the Bangladesh server's timezone.
  const date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),
    String(now.getDate()).padStart(2,'0')].join('-');
  const id=crypto.randomUUID();
  return {schema:1,id,number:'LOCAL-'+id.slice(0,8).toUpperCase(),updatedAt:new Date().toISOString(),
    businessName:'',businessAddress:'',businessPhone:'',customerName:'',customerAddress:'',
    customerPhone:'',issueDate:date,dueDate:date,currency:'BDT',language:'bn',paper:'A4',
    template:'classic',lines:[{id:crypto.randomUUID(),description:'',unit:'pcs',quantity:'1',unitPrice:'0'}],
    discount:'0',taxRate:'0',shipping:'0',paid:'0',notes:'',terms:''};
}
