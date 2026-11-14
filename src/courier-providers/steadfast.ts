import type {
  MerchantCourierProvider,MerchantCourierCredentials,CourierBookingInput,
  CourierBookingResult,CourierLookupResult
} from './contracts.js';

/** Shared provider adapter: no database, shop, platform or courier credentials. */
const endpoint='https://portal.packzy.com/api/v1';
const timeoutMs=8000;
const textLimit=16_384;
const maxMoneyMinor=1_000_000_000_000;

export function encodeTaka(minor:number):string{
  if(!Number.isSafeInteger(minor)||minor<0||minor>maxMoneyMinor)
    throw Error('INVALID_COURIER_AMOUNT');
  return String(Math.trunc(minor/100))+'.'+String(minor%100).padStart(2,'0');
}
export function steadfastPhone(phone:string):string{
  const normalized=phone.replace(/^\+88/,'');
  if(!/^01[3-9]\d{8}$/.test(normalized))throw Error('INVALID_COURIER_PHONE');
  return normalized;
}
export function steadfastTrackingLink(code:string|null):string|null{
  return code&&/^[A-Za-z0-9_-]{1,160}$/.test(code)?
    'https://steadfast.com.bd/t/'+encodeURIComponent(code):null;
}

function providerReceipt(payload:unknown):{id:string;tracking:string|null}|null{
  if(!payload||typeof payload!=='object')return null;
  const data=payload as Record<string,unknown>;
  const row=data.consignment&&typeof data.consignment==='object'?
    data.consignment as Record<string,unknown>:null;
  const id=row?.consignment_id,track=row?.tracking_code;
  const validId=(typeof id==='number'&&Number.isSafeInteger(id)&&id>0)||
    (typeof id==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(id));
  if(!validId)return null;
  return {id:String(id),
    tracking:typeof track==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(track)?track:null};
}
const definitiveRejection=(code:number)=>[400,401,403,404,413,415,422].includes(code);
const recognized=new Set([
  'in_review','pending','pickup_assigned','picked_up','in_transit','out_for_delivery',
  'delivered','partial_delivered','delivered_approval_pending',
  'partial_delivered_approval_pending','hold','on_hold',
  'returned','cancelled','cancelled_approval_pending'
]);
const terminal=new Set(['returned','cancelled','cancelled_approval_pending']);
async function book(
  credentials:MerchantCourierCredentials,
  request:CourierBookingInput,
  transport:typeof fetch
):Promise<CourierBookingResult>{
  const payload={
    invoice:request.bookingRef,
    recipient_name:request.name.slice(0,100),
    recipient_phone:steadfastPhone(request.phone),
    recipient_address:request.address.slice(0,250),
    // Steadfast requires numeric BDT; source amounts stay in exact integer poisha.
    cod_amount:Number(encodeTaka(request.dueMinor)),
    delivery_type:0,
    note:request.note?.slice(0,250)||undefined
  };
  try{
    const response=await transport(endpoint+'/create_order',{
      method:'POST',headers:{
        'api-key':credentials.apiKey,'secret-key':credentials.secretKey,
        'content-type':'application/json','accept':'application/json'},
      body:JSON.stringify(payload),
      signal:AbortSignal.timeout(timeoutMs),redirect:'error'
    });
    const raw=await response.text();
    if(raw.length>textLimit)return {kind:'ambiguous',code:'PROVIDER_RESPONSE_UNCLEAR'};
    let data:unknown=null;
    try{data=JSON.parse(raw);}catch{/* unknown provider result */}
    if(response.ok){
      const receipt=providerReceipt(data);
      return receipt?{kind:'success',...receipt}:
        {kind:'ambiguous',code:'PROVIDER_RESPONSE_UNCLEAR'};
    }
    return definitiveRejection(response.status)?
      {kind:'rejected',code:'PROVIDER_REJECTED'}:
      {kind:'ambiguous',code:'NETWORK_UNKNOWN'};
  }catch{
    // Timeout/reset may occur AFTER provider processed the consignment.
    return {kind:'ambiguous',code:'NETWORK_UNKNOWN'};
  }
}
async function lookupByInvoice(
  credentials:MerchantCourierCredentials,
  bookingRef:string,
  transport:typeof fetch
):Promise<CourierLookupResult>{
  if(!/^OZZ-[0-9a-f-]{36}$/.test(bookingRef))return {kind:'unknown'};
  try{
    const response=await transport(endpoint+'/status_by_invoice/'+encodeURIComponent(bookingRef),{
      method:'GET',
      headers:{'api-key':credentials.apiKey,'secret-key':credentials.secretKey,'accept':'application/json'},
      redirect:'error',signal:AbortSignal.timeout(timeoutMs)
    });
    const raw=await response.text();
    if(!response.ok||raw.length>textLimit)return {kind:'unknown'};
    const value=JSON.parse(raw) as {status?:unknown;delivery_status?:unknown};
    if(value.status!==200||typeof value.delivery_status!=='string')return {kind:'unknown'};
    const state=value.delivery_status.toLowerCase();
    if(!recognized.has(state))return {kind:'unknown'};
    return terminal.has(state)?{kind:'terminal',status:state}:{kind:'confirmed',status:state};
  }catch{return {kind:'unknown'};}
}
export const steadfastAdapter:MerchantCourierProvider={
  id:'STEADFAST',book,lookupByInvoice,trackingLink:steadfastTrackingLink
};
