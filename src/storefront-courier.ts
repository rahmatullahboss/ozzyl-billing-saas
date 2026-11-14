import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {scopedTx} from './db.js';
import {HttpError} from './http-error.js';
import {steadfastAdapter} from './courier-providers/steadfast.js';
import {pathaoAdapter,pathaoReady,lookupPathaoConsignment,verifyPathaoMerchantStore} from './courier-providers/pathao.js';
import type {MerchantCourierCredentials,MerchantPathaoCredentials,CourierBookingResult} from './courier-providers/contracts.js';
export {encodeTaka,steadfastPhone,steadfastTrackingLink} from './courier-providers/steadfast.js';

export const courierCredentialsInput=z.strictObject({
  autoBook:z.boolean(),
  provider:z.enum(['STEADFAST','PATHAO']).default('STEADFAST'),
  apiKey:z.string().trim().min(8).max(260).optional(),
  secretKey:z.string().trim().min(8).max(260).optional()
}).superRefine((value,context)=>{
  if(Boolean(value.apiKey)!==Boolean(value.secretKey))
    context.addIssue({code:'custom',message:'Both courier API credentials are required'});
  if(value.provider==='PATHAO'&&(value.apiKey||value.secretKey))
    context.addIssue({code:'custom',message:'Configure Pathao in its own account settings'});
});
export type CourierCredentialsInput=z.infer<typeof courierCredentialsInput>;
type CourierKeys=MerchantCourierCredentials;
type Claim={
  id:string;shopId:string;invoiceId:string;bookingRef:string;
  name:string;phone:string;address:string;dueMinor:number;note:string|null;
  envelope:string;provider:'STEADFAST'|'PATHAO';packageWeightKg:number|null;packageQuantity:number;
};
export type DispatchOutcome={status:'BOOKED'|'REJECTED'|'RECONCILE_REQUIRED'|'NOT_READY';trackingCode?:string|null;invoiceId:string};
/** PostgreSQL BIGINT values must be compared exactly, before any JS Number cast. */
export function verifiedCourierCodMinor(paid:unknown,total:unknown,quoted:unknown):number|null{
  const exact=(value:unknown):bigint|null=>{
    if(typeof value==='bigint')return value;
    if(typeof value==='number')return Number.isSafeInteger(value)?BigInt(value):null;
    if(typeof value==='string'&&/^-?[0-9]+$/.test(value))return BigInt(value);
    return null;
  };
  const paidMinor=exact(paid),totalMinor=exact(total),quotedMinor=exact(quoted);
  if(paidMinor!==0n||totalMinor===null||quotedMinor===null||
     totalMinor!==quotedMinor||quotedMinor<0n||quotedMinor>1_000_000_000_000n)
    return null;
  return Number(quotedMinor);
}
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

export const pathaoSettingsInput=z.strictObject({
  clientId:z.string().trim().min(1).max(80),
  clientSecret:z.string().trim().min(8).max(300),
  username:z.string().trim().email().max(250),
  password:z.string().min(8).max(300),
  storeId:z.number().int().positive().safe(),
  environment:z.enum(['SANDBOX','PRODUCTION'])
});
export type PathaoSettingsInput=z.infer<typeof pathaoSettingsInput>;
function sealPathaoKeys(shopId:string,credentials:MerchantPathaoCredentials):string{
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',encryptionKey(),nonce);
  cipher.setAAD(Buffer.from('OZZYL:COURIER:PATHAO:'+shopId));
  const bytes=Buffer.concat([cipher.update(JSON.stringify(credentials),'utf8'),cipher.final()]);
  return 'v1.'+[nonce,bytes,cipher.getAuthTag()].map(x=>x.toString('base64url')).join('.');
}
function openPathaoKeys(shopId:string,envelope:string):MerchantPathaoCredentials{
  try{
    const segments=envelope.split('.');
    if(segments.length!==4||segments[0]!=='v1')throw Error('VERSION');
    const nonce=Buffer.from(segments[1],'base64url');
    const tag=Buffer.from(segments[3],'base64url');
    if(nonce.length!==12||tag.length!==16)throw Error('CIPHERTEXT');
    const decipher=createDecipheriv('aes-256-gcm',encryptionKey(),nonce);
    decipher.setAAD(Buffer.from('OZZYL:COURIER:PATHAO:'+shopId));
    decipher.setAuthTag(tag);
    const plaintext=Buffer.concat([
      decipher.update(Buffer.from(segments[2],'base64url')),decipher.final()
    ]);
    return pathaoSettingsInput.parse(JSON.parse(plaintext.toString('utf8')));
  }catch{
    throw new HttpError(503,'PATHAO_KEYS_UNREADABLE','Pathao credentials পুনরায় সেট করুন');
  }
}
/** No secrets returned: read-only per-shop merchant pickup-store check. */
export async function verifySavedPathaoStore(shopId:string,transport:typeof fetch=fetch){
  const envelope=await scopedTx(shopId,async tx=>{
    const r=await tx.query(
      'SELECT credential_envelope FROM shop_pathao_settings WHERE shop_id=$1',
      [shopId]);
    if(!r.rowCount||!r.rows[0].credential_envelope)
      throw new HttpError(409,'PATHAO_NOT_CONFIGURED',
        'প্রথমে এই দোকানের নিজের Pathao account সেট করুন');
    return String(r.rows[0].credential_envelope);
  },{isolation:'REPEATABLE READ',readOnly:true});
  const keys=openPathaoKeys(shopId,envelope);
  const verified=await verifyPathaoMerchantStore(keys,transport);
  return {provider:'PATHAO',storeVerified:verified,connected:verified,
    environment:keys.environment};
}
export async function savePathaoSettings(tx:PoolClient,shopId:string,actorId:string,input:PathaoSettingsInput){
  // Serializes with courier queueing (FOR SHARE OF s) and settings changes.
  // Rotating a provider account with an ambiguous or queued order would lose
  // the only keys needed to verify that previous booking.
  await tx.query('SELECT provider FROM shop_courier_settings WHERE shop_id=$1 FOR UPDATE',[shopId]);
  const pending=await tx.query(
    "SELECT id FROM storefront_courier_shipments WHERE shop_id=$1 AND provider='PATHAO' AND status IN ('READY','DISPATCHING','RECONCILE_REQUIRED') LIMIT 1",[shopId]);
  if(pending.rowCount)
    throw new HttpError(409,'COURIER_UNRESOLVED_SHIPMENTS',
      'Pathao booking pending বা অনিশ্চিত আছে; আগের account যাচাই ছাড়া credential পরিবর্তন বন্ধ');
  const envelope=sealPathaoKeys(shopId,input);
  await tx.query(
    "INSERT INTO shop_pathao_settings(shop_id,credential_envelope,store_id,environment,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(shop_id) DO UPDATE SET credential_envelope=excluded.credential_envelope,store_id=excluded.store_id,environment=excluded.environment,updated_by=excluded.updated_by,updated_at=clock_timestamp()",
    [shopId,envelope,input.storeId,input.environment,actorId]
  );
  await tx.query(
    "INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'STOREFRONT_PATHAO_SETTINGS',$3::jsonb)",
    [shopId,actorId,JSON.stringify({environment:input.environment,storeId:input.storeId})]
  );
  return {provider:'PATHAO',configured:true,environment:input.environment,storeId:input.storeId};
}

export async function saveCourierSettings(
  tx:PoolClient,shopId:string,actorId:string,input:CourierCredentialsInput
){
  const [saved,pathao]=await Promise.all([
    tx.query('SELECT provider,credential_envelope FROM shop_courier_settings WHERE shop_id=$1 FOR UPDATE',[shopId]),
    tx.query('SELECT credential_envelope,environment FROM shop_pathao_settings WHERE shop_id=$1',[shopId])
  ]);
  const providerChanged=Boolean(saved.rows[0]&&saved.rows[0].provider!==input.provider);
  const rotatingSteadfast=Boolean(input.apiKey&&input.secretKey);
  if(providerChanged||rotatingSteadfast){
    const pending=await tx.query(
      "SELECT id FROM storefront_courier_shipments WHERE shop_id=$1 AND status IN ('READY','DISPATCHING','RECONCILE_REQUIRED') LIMIT 1",
      [shopId]);
    if(pending.rowCount)
      throw new HttpError(409,'COURIER_UNRESOLVED_SHIPMENTS',
        'আগের courier booking pending বা অনিশ্চিত; provider/credentials বদলানো যাবে না');
  }
  const envelope=input.apiKey&&input.secretKey?
    sealCourierKeys(shopId,{apiKey:input.apiKey,secretKey:input.secretKey}):
    saved.rows[0]?.credential_envelope??null;
  const pathaoConfigured=Boolean(pathao.rows[0]?.credential_envelope);
  if(input.autoBook&&input.provider==='STEADFAST'&&!envelope)
    throw new HttpError(422,'COURIER_NOT_CONFIGURED','Steadfast API key ও secret key দিন');
  if(input.autoBook&&input.provider==='PATHAO'&&!pathaoConfigured)
    throw new HttpError(422,'PATHAO_NOT_CONFIGURED','প্রথমে নিজের Pathao account সেট করুন');
  if(input.autoBook&&input.provider==='STEADFAST'&&envelope)openCourierKeys(shopId,envelope);
  if(input.autoBook&&input.provider==='PATHAO'){
    openPathaoKeys(shopId,pathao.rows[0].credential_envelope);
    if(pathao.rows[0].environment==='PRODUCTION'&&
       process.env.OZZYL_PATHAO_LIVE_BOOKING_ENABLED!=='true')
      throw new HttpError(409,'PATHAO_LIVE_RELEASE_HOLD',
        'Production Pathao booking এখনো operator approval পায়নি; Sandbox ব্যবহার করুন');
  }
  await tx.query(
    'INSERT INTO shop_courier_settings(shop_id,provider,credential_envelope,auto_book_on_accept,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(shop_id) DO UPDATE SET provider=excluded.provider,credential_envelope=excluded.credential_envelope,auto_book_on_accept=excluded.auto_book_on_accept,updated_by=excluded.updated_by,updated_at=clock_timestamp()',
    [shopId,input.provider,envelope,input.autoBook,actorId]
  );
  await tx.query(
    "INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'STOREFRONT_COURIER_SETTINGS',$3::jsonb)",
    [shopId,actorId,JSON.stringify({provider:input.provider,autoBook:input.autoBook,credentialsRotated:Boolean(input.apiKey)})]
  );
  return {provider:input.provider,autoBook:input.autoBook,
    configured:input.provider==='PATHAO'?pathaoConfigured:Boolean(envelope),
    steadfastConfigured:Boolean(envelope),pathaoConfigured};
}
export async function queueCourierAfterAcceptance(
  tx:PoolClient,shopId:string,requestId:string,invoiceId:string,
  input:{packageWeightKg?:number;packageQuantity:number;deliveryAddress:string}
):Promise<boolean>{
  const row=await tx.query(
    'SELECT s.provider,s.auto_book_on_accept,s.credential_envelope AS steadfast_envelope,p.credential_envelope AS pathao_envelope,p.environment AS pathao_environment FROM shop_courier_settings s LEFT JOIN shop_pathao_settings p ON p.shop_id=s.shop_id WHERE s.shop_id=$1 FOR SHARE OF s',[shopId]
  );
  const account=row.rows[0];
  if(!account?.auto_book_on_accept)return false;
  const provider=account.provider as 'STEADFAST'|'PATHAO';
  if(provider==='STEADFAST'&&!account.steadfast_envelope)return false;
  if(provider==='PATHAO'){
    if(!account.pathao_envelope)
      throw new HttpError(422,'PATHAO_NOT_CONFIGURED','Pathao account সেটআপ করুন');
    if(!pathaoReady({bookingRef:'',name:'',phone:'',address:input.deliveryAddress,
      dueMinor:0,note:null,packageQuantity:input.packageQuantity,
      packageWeightKg:input.packageWeightKg}))
      throw new HttpError(422,'PATHAO_PARCEL_DETAILS_REQUIRED',
        'Pathao-তে booking এর আগে ০.৫–১০ কেজি প্রকৃত ওজন এবং বিস্তারিত ঠিকানা দিন');
  }
  const bookingRef='OZZ-'+invoiceId;
  await tx.query(
    "INSERT INTO storefront_courier_shipments(shop_id,request_id,invoice_id,booking_ref,provider,status,package_weight_kg,package_quantity,provider_environment) VALUES($1,$2,$3,$4,$5,'READY',$6,$7,$8) ON CONFLICT(shop_id,invoice_id) DO NOTHING",
    [shopId,requestId,invoiceId,bookingRef,provider,
      provider==='PATHAO'?input.packageWeightKg:null,input.packageQuantity,
      provider==='PATHAO'?account.pathao_environment:'PRODUCTION']
  );
  return true;
}

async function claimShipment(shopId:string,invoiceId:string):Promise<Claim|null>{
  return scopedTx(shopId,async tx=>{
    const record=await tx.query(
      "SELECT c.id,c.booking_ref,c.provider,c.provider_environment,c.package_weight_kg,c.package_quantity,c.status,c.attempt_count,c.request_id,s.provider AS active_provider,s.credential_envelope AS steadfast_envelope,p.credential_envelope AS pathao_envelope,p.environment AS pathao_environment,s.auto_book_on_accept,r.customer_name,r.customer_phone,r.customer_address,r.buyer_note,r.quoted_total_minor,i.status AS invoice_status,i.paid_minor,i.total_minor,i.delivery_stage FROM storefront_courier_shipments c JOIN shop_courier_settings s ON s.shop_id=c.shop_id LEFT JOIN shop_pathao_settings p ON p.shop_id=c.shop_id JOIN storefront_order_requests r ON r.shop_id=c.shop_id AND r.id=c.request_id JOIN invoices i ON i.shop_id=c.shop_id AND i.id=c.invoice_id WHERE c.shop_id=$1 AND c.invoice_id=$2 FOR UPDATE OF c",
      [shopId,invoiceId]);
    if(!record.rowCount||record.rows[0].status!=='READY')return null;
    const row=record.rows[0];
    const envelope=row.provider==='PATHAO'?row.pathao_envelope:row.steadfast_envelope;
    const dueMinor=verifiedCourierCodMinor(row.paid_minor,row.total_minor,row.quoted_total_minor);
    const configured=Boolean(envelope&&row.active_provider===row.provider&&
      (row.provider!=='PATHAO'||row.pathao_environment===row.provider_environment));
    const valid=Boolean(row.auto_book_on_accept&&configured&&dueMinor!==null&&
       (row.provider!=='PATHAO'||pathaoReady({
         bookingRef:row.booking_ref,name:row.customer_name,phone:row.customer_phone,
         address:row.customer_address??'',dueMinor:dueMinor??0,
         note:row.buyer_note,packageWeightKg:Number(row.package_weight_kg),
         packageQuantity:Number(row.package_quantity)
       }))&&row.invoice_status==='POSTED'&&row.delivery_stage==='PENDING'&&
       row.customer_address&&row.attempt_count<3);
    if(!valid){
      await tx.query(
        "UPDATE storefront_courier_shipments SET status='REJECTED',error_code=$3,updated_at=clock_timestamp() WHERE shop_id=$1 AND invoice_id=$2",
        [shopId,invoiceId,row.attempt_count>=3?'PROVIDER_BUSY':
          !configured?'CONFIGURATION_CHANGED':'FINANCIAL_STATE_CHANGED']);
      return null;
    }
    await tx.query(
      "UPDATE storefront_courier_shipments SET status='DISPATCHING',attempt_count=attempt_count+1,claimed_at=clock_timestamp(),error_code=NULL,updated_at=clock_timestamp() WHERE shop_id=$1 AND invoice_id=$2",
      [shopId,invoiceId]);
    return {id:row.id,shopId,invoiceId,bookingRef:row.booking_ref,
      name:row.customer_name,phone:row.customer_phone,address:row.customer_address,
      dueMinor:dueMinor!,note:row.buyer_note??null,
      provider:row.provider,packageWeightKg:row.package_weight_kg===null?null:Number(row.package_weight_kg),
      packageQuantity:Number(row.package_quantity),envelope} as Claim;
  });
}
/** Executed after canonical order COMMIT, never from inside invoice transaction. */
export async function dispatchQueuedCourier(shopId:string,invoiceId:string,transport:typeof fetch=fetch):Promise<DispatchOutcome>{
  const claim=await claimShipment(shopId,invoiceId);
  if(!claim)return {status:'NOT_READY',invoiceId};
  let result:CourierBookingResult|{kind:'rejected';code:'PROVIDER_NOT_CONFIGURED'};
  try{
    const parcel={bookingRef:claim.bookingRef,name:claim.name,phone:claim.phone,address:claim.address,
      dueMinor:claim.dueMinor,note:claim.note,
      packageWeightKg:claim.packageWeightKg,packageQuantity:claim.packageQuantity};
    result=claim.provider==='PATHAO'?
      await pathaoAdapter.book(openPathaoKeys(shopId,claim.envelope),parcel,transport):
      await steadfastAdapter.book(openCourierKeys(shopId,claim.envelope),parcel,transport);
  }catch{
    // An unhandled provider error may occur after the provider accepted the
    // booking. Never treat an unknown outcome as a definite rejection/retry.
    result={kind:'ambiguous',code:'NETWORK_UNKNOWN'};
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
/** Read-only Pathao tracking: no delivery or finance ledger side effects. */
export async function readPathaoShipmentStatus(
  shopId:string,invoiceId:string,transport:typeof fetch=fetch
):Promise<{provider:'PATHAO';environment:'SANDBOX'|'PRODUCTION';status:string;consignmentId:string}>{
  const row=await scopedTx(shopId,async tx=>{
    const result=await tx.query(
      "SELECT c.provider,c.provider_environment,c.status,c.external_id,p.environment AS account_environment,p.credential_envelope FROM storefront_courier_shipments c LEFT JOIN shop_pathao_settings p ON p.shop_id=c.shop_id WHERE c.shop_id=$1 AND c.invoice_id=$2",
      [shopId,invoiceId]
    );
    if(!result.rowCount||result.rows[0].provider!=='PATHAO'||
      result.rows[0].status!=='BOOKED'||!result.rows[0].external_id)
      throw new HttpError(409,'PATHAO_CONSIGNMENT_NOT_READY','Pathao consignment ID নিশ্চিত নয়');
    const record=result.rows[0];
    if(!record.credential_envelope||
      record.account_environment!==record.provider_environment)
      throw new HttpError(409,'PATHAO_CREDENTIALS_CHANGED',
        'আগের Pathao account/environment আলাদা—সঠিক account দিয়ে operator যাচাই করুন');
    return record as {provider_environment:'SANDBOX'|'PRODUCTION';external_id:string;credential_envelope:string};
  },{isolation:'REPEATABLE READ',readOnly:true});
  const result=await lookupPathaoConsignment(
    openPathaoKeys(shopId,row.credential_envelope),row.external_id,transport
  );
  if(!result)
    throw new HttpError(409,'PATHAO_STATUS_UNVERIFIED','Pathao status নিশ্চিত করা যায়নি');
  return {provider:'PATHAO',environment:row.provider_environment,...result};
}

export async function reconcileUncertainCourier(shopId:string,invoiceId:string,actorId:string,
  transport:typeof fetch=fetch):Promise<{status:'BOOKED';bookingRef:string}>{
  const source=await scopedTx(shopId,async tx=>{
    const result=await tx.query(
      "SELECT c.booking_ref,c.status,c.provider,s.credential_envelope AS steadfast_envelope,p.credential_envelope AS pathao_envelope FROM storefront_courier_shipments c JOIN shop_courier_settings s ON s.shop_id=c.shop_id LEFT JOIN shop_pathao_settings p ON p.shop_id=c.shop_id WHERE c.shop_id=$1 AND c.invoice_id=$2",
      [shopId,invoiceId]);
    if(!result.rowCount||result.rows[0].status!=='RECONCILE_REQUIRED')
      throw new HttpError(409,'COURIER_RECONCILE_NOT_REQUIRED','এই booking-এ reconciliation প্রয়োজন নেই');
    const account=result.rows[0];
    if(account.provider==='PATHAO')
      throw new HttpError(409,'PATHAO_MANUAL_RECONCILIATION_REQUIRED',
        'Pathao dashboard-এ merchant order reference দিয়ে যাচাই করুন; unknown booking পুনরায় পাঠাবেন না');
    if(!account.steadfast_envelope)
      throw new HttpError(503,'COURIER_NOT_CONFIGURED','Courier API key নেই');
    return {booking_ref:account.booking_ref,credential_envelope:account.steadfast_envelope} as
      {booking_ref:string;credential_envelope:string};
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
