import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {scopedTx} from './db.js';
import {HttpError} from './http-error.js';
import {steadfastAdapter} from './courier-providers/steadfast.js';
import type {MerchantCourierCredentials,CourierBookingResult} from './courier-providers/contracts.js';
export {encodeTaka,steadfastPhone,steadfastTrackingLink} from './courier-providers/steadfast.js';

export const courierCredentialsInput=z.strictObject({
  autoBook:z.boolean(),
  apiKey:z.string().trim().min(8).max(260).optional(),
  secretKey:z.string().trim().min(8).max(260).optional()
}).superRefine((value,context)=>{
  if(Boolean(value.apiKey)!==Boolean(value.secretKey))
    context.addIssue({code:'custom',message:'Both courier API credentials are required'});
});
export type CourierCredentialsInput=z.infer<typeof courierCredentialsInput>;
type CourierKeys=MerchantCourierCredentials;
type Claim={id:string;shopId:string;invoiceId:string;bookingRef:string;name:string;phone:string;address:string;dueMinor:number;note:string|null;envelope:string};
export type DispatchOutcome={status:'BOOKED'|'REJECTED'|'RECONCILE_REQUIRED'|'NOT_READY';trackingCode?:string|null;invoiceId:string};
function encryptionKey():Buffer{
  const key=process.env.OZZYL_COURIER_CREDENTIAL_KEY_B64;
  if(!key)throw new HttpError(503,'COURIER_KEY_REQUIRED','Courier credential encryption key প্রস্তুত নেই');
  const decoded=Buffer.from(key,'base64');
  if(decoded.byteLength!==32||decoded.toString('base64')!==key)
    throw new HttpError(503,'COURIER_KEY_INVALID','Courier credential encryption key সঠিক নয়');
  return decoded;
}
export function sealCourierKeys(shopId:string,credentials:CourierKeys):string{
  const key=encryptionKey();
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,nonce);
  cipher.setAAD(Buffer.from('OZZYL:COURIER:'+shopId));
  const bytes=Buffer.concat([cipher.update(JSON.stringify(credentials),'utf8'),cipher.final()]);
  return 'v1.'+[nonce,bytes,cipher.getAuthTag()].map(b=>b.toString('base64url')).join('.');
}
export function openCourierKeys(shopId:string,envelope:string):CourierKeys{
  const parts=envelope.split('.');
  if(parts.length!==4||parts[0]!=='v1')throw new HttpError(503,'COURIER_KEYS_UNREADABLE','Courier credentials পুনরায় সেট করুন');
  try{
    const nonce=Buffer.from(parts[1],'base64url'),tag=Buffer.from(parts[3],'base64url');
    if(nonce.length!==12||tag.length!==16)throw Error('invalid ciphertext');
    const decipher=createDecipheriv('aes-256-gcm',encryptionKey(),nonce);
    decipher.setAAD(Buffer.from('OZZYL:COURIER:'+shopId));
    decipher.setAuthTag(tag);
    const plain=Buffer.concat([decipher.update(Buffer.from(parts[2],'base64url')),decipher.final()]);
    const value=JSON.parse(plain.toString('utf8')) as CourierKeys;
    if(!value||typeof value.apiKey!=='string'||typeof value.secretKey!=='string'||
      value.apiKey.length<8||value.secretKey.length<8)throw Error('bad envelope');
    return value;
  }catch{
    throw new HttpError(503,'COURIER_KEYS_UNREADABLE','Courier credentials পুনরায় সেট করুন');
  }
}
export async function saveCourierSettings(tx:PoolClient,shopId:string,actorId:string,input:CourierCredentialsInput){
  const saved=await tx.query(
    'SELECT credential_envelope,auto_book_on_accept FROM shop_courier_settings WHERE shop_id=$1 FOR UPDATE',[shopId]);
  const envelope=input.apiKey&&input.secretKey?sealCourierKeys(shopId,{apiKey:input.apiKey,secretKey:input.secretKey}):
    saved.rows[0]?.credential_envelope??null;
  if(input.autoBook&&!envelope)
    throw new HttpError(422,'COURIER_NOT_CONFIGURED','প্রথমে courier API key ও secret key দিন');
  if(input.autoBook)openCourierKeys(shopId,envelope);
  await tx.query(
    'INSERT INTO shop_courier_settings(shop_id,provider,credential_envelope,auto_book_on_accept,updated_by) VALUES($1,\'STEADFAST\',$2,$3,$4) ON CONFLICT(shop_id) DO UPDATE SET credential_envelope=excluded.credential_envelope,auto_book_on_accept=excluded.auto_book_on_accept,updated_by=excluded.updated_by,updated_at=clock_timestamp()',
    [shopId,envelope,input.autoBook,actorId]);
  await tx.query(
    "INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'STOREFRONT_COURIER_SETTINGS',$3::jsonb)",
    [shopId,actorId,JSON.stringify({autoBook:input.autoBook,credentialsRotated:Boolean(input.apiKey)})]);
  return {provider:'STEADFAST',autoBook:input.autoBook,configured:Boolean(envelope)};
}
export async function queueCourierAfterAcceptance(tx:PoolClient,shopId:string,requestId:string,invoiceId:string):Promise<boolean>{
  const row=await tx.query(
    'SELECT auto_book_on_accept,credential_envelope FROM shop_courier_settings WHERE shop_id=$1 FOR SHARE',
    [shopId]);
  if(!row.rows[0]?.auto_book_on_accept||!row.rows[0]?.credential_envelope)return false;
  const bookingRef='OZZ-'+invoiceId;
  await tx.query(
    "INSERT INTO storefront_courier_shipments(shop_id,request_id,invoice_id,booking_ref,provider,status) VALUES($1,$2,$3,$4,'STEADFAST','READY') ON CONFLICT (shop_id,invoice_id) DO NOTHING",
    [shopId,requestId,invoiceId,bookingRef]);
  return true;
}
async function claimShipment(shopId:string,invoiceId:string):Promise<Claim|null>{
  return scopedTx(shopId,async tx=>{
    const record=await tx.query(
      "SELECT c.id,c.booking_ref,c.status,c.attempt_count,c.request_id,s.credential_envelope,s.auto_book_on_accept,r.customer_name,r.customer_phone,r.customer_address,r.buyer_note,r.quoted_total_minor,i.status AS invoice_status,i.paid_minor,i.total_minor,i.delivery_stage FROM storefront_courier_shipments c JOIN shop_courier_settings s ON s.shop_id=c.shop_id JOIN storefront_order_requests r ON r.shop_id=c.shop_id AND r.id=c.request_id JOIN invoices i ON i.shop_id=c.shop_id AND i.id=c.invoice_id WHERE c.shop_id=$1 AND c.invoice_id=$2 FOR UPDATE OF c",
      [shopId,invoiceId]);
    if(!record.rowCount||record.rows[0].status!=='READY')return null;
    const row=record.rows[0];
    const valid=Boolean(row.auto_book_on_accept&&row.credential_envelope&&
       row.invoice_status==='POSTED'&&row.delivery_stage==='PENDING'&&
       Number(row.paid_minor)===0&&Number(row.total_minor)===Number(row.quoted_total_minor)&&
       row.customer_address&&row.attempt_count<3);
    if(!valid){
      await tx.query(
        "UPDATE storefront_courier_shipments SET status='REJECTED',error_code=$3,updated_at=clock_timestamp() WHERE shop_id=$1 AND invoice_id=$2",
        [shopId,invoiceId,row.attempt_count>=3?'PROVIDER_BUSY':'FINANCIAL_STATE_CHANGED']);
      return null;
    }
    await tx.query(
      "UPDATE storefront_courier_shipments SET status='DISPATCHING',attempt_count=attempt_count+1,claimed_at=clock_timestamp(),error_code=NULL,updated_at=clock_timestamp() WHERE shop_id=$1 AND invoice_id=$2",
      [shopId,invoiceId]);
    return {id:row.id,shopId,invoiceId,bookingRef:row.booking_ref,
      name:row.customer_name,phone:row.customer_phone,address:row.customer_address,
      dueMinor:Number(row.quoted_total_minor),note:row.buyer_note??null,
      envelope:row.credential_envelope} as Claim;
  });
}
/** Executed after canonical order COMMIT, never from inside invoice transaction. */
export async function dispatchQueuedCourier(shopId:string,invoiceId:string,transport:typeof fetch=fetch):Promise<DispatchOutcome>{
  const claim=await claimShipment(shopId,invoiceId);
  if(!claim)return {status:'NOT_READY',invoiceId};
  let result:CourierBookingResult|{kind:'rejected';code:'PROVIDER_NOT_CONFIGURED'};
  try{
    result=await steadfastAdapter.book(
      openCourierKeys(shopId,claim.envelope),
      {bookingRef:claim.bookingRef,name:claim.name,phone:claim.phone,address:claim.address,
       dueMinor:claim.dueMinor,note:claim.note},transport);
  }catch{
    result={kind:'rejected',code:'PROVIDER_NOT_CONFIGURED'};
  }
  const next=result.kind==='success'?'BOOKED':
    result.kind==='rejected'?'REJECTED':'RECONCILE_REQUIRED';
  await scopedTx(shopId,async tx=>{
    const updated=await tx.query(
      "UPDATE storefront_courier_shipments SET status=$3,external_id=$4,tracking_code=$5,error_code=$6,updated_at=clock_timestamp() WHERE shop_id=$1 AND invoice_id=$2 AND status='DISPATCHING' RETURNING id",
      [shopId,invoiceId,next,result.kind==='success'?result.id:null,
        result.kind==='success'?result.tracking:null,
        result.kind==='success'?null:result.code]);
    if(updated.rowCount){
      const request=await tx.query('SELECT request_id FROM storefront_courier_shipments WHERE shop_id=$1 AND invoice_id=$2',[shopId,invoiceId]);
      const accepted=await tx.query('SELECT i.cashier_user_id FROM invoices i WHERE i.shop_id=$1 AND i.id=$2',[shopId,invoiceId]);
      await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'STOREFRONT_COURIER_DISPATCH',$3,$4::jsonb)",
        [shopId,accepted.rows[0].cashier_user_id,invoiceId,
          JSON.stringify({shipmentId:updated.rows[0].id,requestId:request.rows[0].request_id,status:next})]);
    }
  });
  return {status:next,invoiceId,
    trackingCode:result.kind==='success'?result.tracking:null};
}
/**
 * A timed-out create_order may already be accepted. This is a READ-ONLY courier
 * lookup by the original invoice reference, never another create_order.
 * Positive named provider status proves booking existence, even when the API
 * does not return a tracking code. No delivery/stock/financial side effects.
 */
export async function reconcileUncertainCourier(shopId:string,invoiceId:string,actorId:string,
  transport:typeof fetch=fetch):Promise<{status:'BOOKED';bookingRef:string}>{
  const source=await scopedTx(shopId,async tx=>{
    const result=await tx.query(
      "SELECT c.booking_ref,c.status,s.credential_envelope FROM storefront_courier_shipments c JOIN shop_courier_settings s ON s.shop_id=c.shop_id WHERE c.shop_id=$1 AND c.invoice_id=$2",
      [shopId,invoiceId]);
    if(!result.rowCount||result.rows[0].status!=='RECONCILE_REQUIRED')
      throw new HttpError(409,'COURIER_RECONCILE_NOT_REQUIRED','এই booking-এ reconciliation প্রয়োজন নেই');
    if(!result.rows[0].credential_envelope)
      throw new HttpError(503,'COURIER_NOT_CONFIGURED','Courier API key নেই');
    return result.rows[0] as {booking_ref:string;credential_envelope:string};
  },{isolation:'REPEATABLE READ',readOnly:true});
  const keys=openCourierKeys(shopId,source.credential_envelope);
  const lookup=await steadfastAdapter.lookupByInvoice(keys,source.booking_ref,transport);
  if(lookup.kind==='unknown')
    throw new HttpError(409,'COURIER_RECONCILIATION_NOT_PROVEN',
      'Courier-এ booking পাওয়া নিশ্চিত হয়নি; নতুন booking পাঠানো বন্ধ রাখুন');
  if(lookup.kind==='terminal')
    throw new HttpError(409,'COURIER_TERMINAL_MANUAL_REVIEW',
      'Courier-এ parcel বাতিল/ফেরত দেখাচ্ছে; নতুন booking নয়, operator review প্রয়োজন');
  await scopedTx(shopId,async tx=>{
    const changed=await tx.query(
      "UPDATE storefront_courier_shipments SET status='BOOKED',external_id=$3,error_code=NULL,updated_at=clock_timestamp() WHERE shop_id=$1 AND invoice_id=$2 AND status='RECONCILE_REQUIRED' RETURNING id",
      [shopId,invoiceId,'BY_INVOICE:'+source.booking_ref]);
    if(!changed.rowCount)
      throw new HttpError(409,'COURIER_STATE_CHANGED','অন্য একটি reconciliation হয়ে গেছে');
    await tx.query(
      "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'STOREFRONT_COURIER_RECONCILED',$3,$4::jsonb)",
      [shopId,actorId,invoiceId,JSON.stringify({provider:'STEADFAST',bookingRef:source.booking_ref,providerStatus:lookup.status})]);
  });
  return {status:'BOOKED',bookingRef:source.booking_ref};
}
