/**
 * POS-SMS-04: pure, provider-independent transactional SMS contracts.
 * Do not import G11 marketing consent/campaign types: transactional purpose is separate.
 * Text is composed immediately before a verified provider submission, not stored with a bearer URL.
 */
import {createHash} from 'node:crypto';

export type TransactionalSmsEvent =
  'SALE_CONFIRMED'|'EMI_DUE'|'EMI_EARLY_3'|'EMI_EARLY_1'|
  'EMI_OVERDUE'|'PAYMENT_RECEIVED'|'EMI_COMPLETED';
export type SmsLanguage='bn'|'en';
export type SmsProviderOutcome=
  |{kind:'ACCEPTED';providerMessageId:string}
  |{kind:'RETRYABLE_REJECTED';code:string}
  |{kind:'DEFINITIVE_REJECTED';code:string}
  |{kind:'UNKNOWN_ACCEPTANCE';code:string};
export type VerifiedDelivery='SENT'|'DELIVERED'|'FAILED';

const events:ReadonlySet<string>=new Set([
  'SALE_CONFIRMED','EMI_DUE','EMI_EARLY_3','EMI_EARLY_1',
  'EMI_OVERDUE','PAYMENT_RECEIVED','EMI_COMPLETED'
]);
export function isTransactionalSmsEvent(value:string):value is TransactionalSmsEvent{
  return events.has(value);
}
export function dhakaDate(instant:Date):string{
  if(!Number.isFinite(instant.getTime()))throw new RangeError('Invalid instant');
  // Bangladesh has no DST. ISO UTC shifting avoids server-local date/time settings.
  return new Date(instant.getTime()+6*60*60*1000).toISOString().slice(0,10);
}
export function calendarDaysBetween(from:string,to:string):number{
  const valid=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&
    new Date(s+'T00:00:00.000Z').toISOString().slice(0,10)===s;
  if(!valid(from)||!valid(to))throw new RangeError('Invalid calendar date');
  return Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000);
}
export function currencyMinor(value:number|string|bigint):string{
  const n=BigInt(value);
  if(n<0n||n>9007199254740991n)throw new RangeError('Unsafe money amount');
  const whole=n/100n, cents=(n%100n).toString().padStart(2,'0');
  return whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+cents;
}
export function normalizedBdPhone(phone:string):string|null{
  const n=phone.replace(/[\s()-]/g,'');
  if(/^\+8801[3-9]\d{8}$/.test(n))return n;
  if(/^01[3-9]\d{8}$/.test(n))return '+88'+n;
  if(/^8801[3-9]\d{8}$/.test(n))return '+'+n;
  return null;
}
export function smsDedupeKey(parts:readonly string[]):string{
  if(!parts.length||parts.some(x=>!x||x.length>200))throw new RangeError('Invalid SMS identity');
  return createHash('sha256').update(JSON.stringify(['POS_SMS_04',...parts])).digest('hex');
}
export function retryDelaySeconds(attempt:number):number{
  if(!Number.isInteger(attempt)||attempt<1||attempt>5)throw new RangeError('Invalid attempt');
  return Math.min(3600,30*2**attempt);
}
export interface SmsDueEvidence{
  invoiceStatus:string;
  deliveryStage:string;
  planStatus:string;
  effectiveStatus:string;
  revision:number;
  currentRevision:number;
  installmentRemainingMinor:number;
  invoiceRemainingMinor:number;
  hasReturnsOrRefunds:boolean;
  customerActive:boolean;
  transactionAllowed:boolean;
  phoneAtSend:string;
  phoneAtQueue:string;
}
export function reminderStillEligible(x:SmsDueEvidence):boolean{
  return x.invoiceStatus==='POSTED'&&x.deliveryStage!=='CANCELLED'&&
    x.planStatus==='ACTIVE'&&x.effectiveStatus==='ACTIVE'&&
    x.revision===x.currentRevision&&x.installmentRemainingMinor>0&&
    x.invoiceRemainingMinor>0&&!x.hasReturnsOrRefunds&&
    x.customerActive&&x.transactionAllowed&&
    !!normalizedBdPhone(x.phoneAtSend)&&
    normalizedBdPhone(x.phoneAtSend)===normalizedBdPhone(x.phoneAtQueue);
}
export interface SmsVariables{
  shopName:string;
  invoiceNo:string;
  amountMinor:number|string|bigint;
  dueDate?:string;
  invoiceUrl:string;
}
export const DEFAULT_SMS_TEMPLATES:Readonly<Record<SmsLanguage,Readonly<Record<TransactionalSmsEvent,string>>>>={
  en:{
    SALE_CONFIRMED:'Dear Customer, your purchase at [Shop Name] is confirmed. Invoice: [Invoice No]. Total: Tk [Amount]. View Invoice: [Secure Link]',
    EMI_DUE:'Dear Customer, your installment of Tk [Amount] at [Shop Name] is due on [Date]. Invoice: [Secure Link]',
    EMI_EARLY_3:'Reminder: your installment of Tk [Amount] at [Shop Name] is due on [Date]. Invoice: [Secure Link]',
    EMI_EARLY_1:'Reminder: your installment of Tk [Amount] at [Shop Name] is due tomorrow ([Date]). Invoice: [Secure Link]',
    EMI_OVERDUE:'Your installment of Tk [Amount] at [Shop Name] is overdue since [Date]. Invoice: [Secure Link]',
    PAYMENT_RECEIVED:'[Shop Name] received Tk [Amount] for invoice [Invoice No]. Receipt: [Secure Link]',
    EMI_COMPLETED:'Thank you. Your installments at [Shop Name] for invoice [Invoice No] are fully paid. Statement: [Secure Link]'
  },
  bn:{
    SALE_CONFIRMED:'প্রিয় গ্রাহক, [Shop Name]-এ আপনার কেনাকাটা সম্পন্ন হয়েছে। ইনভয়েস: [Invoice No]। মোট: [Amount] টাকা। ইনভয়েস: [Secure Link]',
    EMI_DUE:'প্রিয় গ্রাহক, [Shop Name]-এ আপনার [Amount] টাকার কিস্তির শেষ তারিখ [Date]। ইনভয়েস: [Secure Link]',
    EMI_EARLY_3:'স্মরণিকা: [Shop Name]-এ [Amount] টাকার কিস্তি [Date] তারিখে পরিশোধযোগ্য। ইনভয়েস: [Secure Link]',
    EMI_EARLY_1:'স্মরণিকা: [Shop Name]-এ [Amount] টাকার কিস্তি আগামীকাল ([Date]) পরিশোধযোগ্য। ইনভয়েস: [Secure Link]',
    EMI_OVERDUE:'[Shop Name]-এ আপনার [Amount] টাকার কিস্তি [Date] থেকে বকেয়া। ইনভয়েস: [Secure Link]',
    PAYMENT_RECEIVED:'[Shop Name] আপনার ইনভয়েস [Invoice No]-এর [Amount] টাকা পেমেন্ট পেয়েছে। রসিদ: [Secure Link]',
    EMI_COMPLETED:'ধন্যবাদ। [Shop Name]-এ ইনভয়েস [Invoice No]-এর সব কিস্তি পরিশোধ হয়েছে। বিবরণ: [Secure Link]'
  }
};
function clean(value:string,max:number):string{
  return value.replace(/[\r\n\t\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max);
}
export function renderTransactionalSms(event:TransactionalSmsEvent,language:SmsLanguage,
  v:SmsVariables,override?:string):string{
  const origin=new URL(v.invoiceUrl);
  if(origin.protocol!=='https:'&&!(origin.protocol==='http:'&&
    ['localhost','127.0.0.1'].includes(origin.hostname)))throw new Error('INVOICE_LINK_UNSAFE');
  if(origin.username||origin.password||origin.search)throw new Error('INVOICE_LINK_UNSAFE');
  const template=override??DEFAULT_SMS_TEMPLATES[language][event];
  if(template.length>900)throw new RangeError('SMS_TEMPLATE_TOO_LONG');
  const replacements:Record<string,string>={
    '[Shop Name]':clean(v.shopName,80),
    '[Invoice No]':clean(v.invoiceNo,48),
    '[Amount]':currencyMinor(v.amountMinor),
    '[Date]':clean(v.dueDate??'',20),
    '[Secure Link]':v.invoiceUrl
  };
  if(!v.shopName.trim()||!v.invoiceNo.trim()||!v.invoiceUrl||
    ((event==='EMI_DUE'||event.startsWith('EMI_EARLY')||event==='EMI_OVERDUE')&&!v.dueDate))
    throw new Error('SMS_REQUIRED_FIELD_MISSING');
  let result=template;
  for(const [token,value] of Object.entries(replacements))result=result.split(token).join(value);
  if(/\[[A-Za-z ]+\]/.test(result))throw new Error('SMS_UNKNOWN_PLACEHOLDER');
  if(result.length>1200)throw new RangeError('SMS_RENDERED_TOO_LONG');
  return result;
}
