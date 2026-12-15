/** REST-09: recover the exact original request after a navigation or lost HTTP reply.
 * Browser sessionStorage is scoped to the current tab and origin; nothing is
 * persisted on the server or sent to another device. Invalid saved state fails
 * closed rather than inventing a new money request or idempotency key.
 */
export type RecordedRefundMethod='CASH'|'MANUAL_BANK'|'MANUAL_MOBILE';
export type RecordedRefundPayload={
 expectedTotalMinor:number;method:RecordedRefundMethod;reason:string;reference:string|null
};
export type RecordedRefundPending={idempotencyKey:string;payload:RecordedRefundPayload};
export type RefundPendingRead=
 |{kind:'empty'}|{kind:'invalid'}|{kind:'pending';pending:RecordedRefundPending};

/** Invoice identity stays pinned throughout one mounted money-action form.
 * A reused React component must never carry a pending key or successful receipt
 * to another invoice/tenant, even if both invoices have the same amount. */
export type RecordedRefundSourceIdentity={
 shopId:string;invoiceId:string;originalTotalMinor:string
};
export const sameRecordedRefundSource=(a:RecordedRefundSourceIdentity,b:RecordedRefundSourceIdentity)=>
 a.shopId===b.shopId&&a.invoiceId===b.invoiceId&&
 a.originalTotalMinor===b.originalTotalMinor;

const prefix='ozzyl:restaurant:recorded-refund:v1:';
export const recordedRefundStorageKey=(shopId:string,invoiceId:string)=>
 prefix+shopId+':'+invoiceId;
const validPayload=(p:RecordedRefundPayload,amount:string)=>
 Number.isSafeInteger(p.expectedTotalMinor) &&
 String(p.expectedTotalMinor)===amount &&
 p.expectedTotalMinor>0 &&
 ['CASH','MANUAL_BANK','MANUAL_MOBILE'].includes(p.method) &&
 typeof p.reason==='string' &&
 p.reason===p.reason.trim() && p.reason.length>=4 && p.reason.length<=300 &&
 (p.reference===null ||
  (typeof p.reference==='string' && p.reference===p.reference.trim() &&
   p.reference.length>=1 && p.reference.length<=120));

export function readRecordedRefundPending(
 storage:Pick<Storage,'getItem'>,shopId:string,invoiceId:string,amount:string
):RefundPendingRead{
 try{
  const raw=storage.getItem(recordedRefundStorageKey(shopId,invoiceId));
  if(raw===null)return {kind:'empty'};
  if(raw.length>2048)return {kind:'invalid'};
  const value:unknown=JSON.parse(raw);
  if(!value||typeof value!=='object')return {kind:'invalid'};
  const v=value as {version?:unknown;shopId?:unknown;invoiceId?:unknown;
   pending?:{idempotencyKey?:unknown;payload?:RecordedRefundPayload}};
  if(v.version!==1||v.shopId!==shopId||v.invoiceId!==invoiceId||
    !v.pending||typeof v.pending!=='object'||
    typeof v.pending.idempotencyKey!=='string'||
    !/^[A-Za-z0-9_-]{16,100}$/.test(v.pending.idempotencyKey)||
    !v.pending.payload||typeof v.pending.payload!=='object'||
    !validPayload(v.pending.payload,amount))
   return {kind:'invalid'};
  return {kind:'pending',pending:v.pending as RecordedRefundPending};
 }catch{return {kind:'invalid'};}
}

export function saveRecordedRefundPending(
 storage:Pick<Storage,'getItem'|'setItem'>,shopId:string,invoiceId:string,
 pending:RecordedRefundPending
):boolean{
 const amount=String(pending.payload.expectedTotalMinor);
 if(!validPayload(pending.payload,amount)||
   !/^[A-Za-z0-9_-]{16,100}$/.test(pending.idempotencyKey))return false;
 const previous=readRecordedRefundPending(storage,shopId,invoiceId,amount);
 if(previous.kind==='invalid')return false;
 if(previous.kind==='pending')
  return JSON.stringify(previous.pending)===JSON.stringify(pending);
 try{
  storage.setItem(recordedRefundStorageKey(shopId,invoiceId),
   JSON.stringify({version:1,shopId,invoiceId,pending}));
  const saved=readRecordedRefundPending(storage,shopId,invoiceId,amount);
  return saved.kind==='pending'&&JSON.stringify(saved.pending)===JSON.stringify(pending);
 }catch{return false;}
}
export function clearRecordedRefundPending(
 storage:Pick<Storage,'removeItem'>,shopId:string,invoiceId:string
):void{
 try{storage.removeItem(recordedRefundStorageKey(shopId,invoiceId));}
 catch{/* A historical request remains safe to replay if the browser rejects removal. */}
}
