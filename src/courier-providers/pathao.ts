import type {
  MerchantCourierProvider,MerchantPathaoCredentials,CourierBookingInput,
  CourierBookingResult,CourierLookupResult
} from './contracts.js';
import {encodeTaka,steadfastPhone} from './steadfast.js';

/**
 * Stateless merchant-specific Pathao API driver.
 * Merchant-controlled account only. No credentials, OAuth tokens, shop mapping,
 * mutable cache, city/zone guesses or production URL come from shared state.
 *
 * Pathao (July 2025) supports automatic city/zone matching from complete address;
 * omit recipient_city/zone/area entirely when using that mode.
 */
const base={
  SANDBOX:'https://courier-api-sandbox.pathao.com',
  PRODUCTION:'https://api-hermes.pathao.com'
} as const;
const maxResponseBytes=16_384;
const timeoutMs=8_000;
export function pathaoReady(request:CourierBookingInput):boolean{
  return Number.isInteger(request.packageQuantity)&&
    (request.packageQuantity??0)>=1&&(request.packageQuantity??0)<=50&&
    Number.isFinite(request.packageWeightKg)&&
    (request.packageWeightKg??0)>=0.50&&(request.packageWeightKg??0)<=10&&
    Math.round((request.packageWeightKg??0)*100)===(request.packageWeightKg??0)*100&&
    request.address.trim().length>=10&&request.address.trim().length<=220;
}
function positiveId(v:unknown):string|null{
  if(typeof v==='number'&&Number.isSafeInteger(v)&&v>0)return String(v);
  if(typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v))return v;
  return null;
}
const definitelyRejected=(httpStatus:number)=>[400,401,403,404,413,415,422].includes(httpStatus);
async function issueToken(keys:MerchantPathaoCredentials,transport:typeof fetch):Promise<string|null>{
  try{
    const response=await transport(base[keys.environment]+'/aladdin/api/v1/issue-token',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(timeoutMs),
      headers:{'accept':'application/json','content-type':'application/json'},
      body:JSON.stringify({
        client_id:keys.clientId,client_secret:keys.clientSecret,
        username:keys.username,password:keys.password,grant_type:'password'
      })
    });
    const body=await response.text();
    if(!response.ok||body.length>maxResponseBytes)return null;
    const json=JSON.parse(body) as {access_token?:unknown};
    if(typeof json.access_token!=='string'||json.access_token.length<12||
       json.access_token.length>4096)return null;
    return json.access_token;
  }catch{
    // No ORDER request was sent yet; no duplicate consignment can exist.
    return null;
  }
}
/**
 * Read-only check that the merchant's configured Pathao Store ID belongs
 * to THEIR authenticated account and is active in the selected environment.
 * No shared account, token cache, order POST, or DB side effects.
 */
export async function verifyPathaoMerchantStore(
  keys:MerchantPathaoCredentials,transport:typeof fetch=fetch
):Promise<boolean>{
  if(!Number.isSafeInteger(keys.storeId)||keys.storeId<1)return false;
  const token=await issueToken(keys,transport);
  if(!token)return false;
  try{
    const response=await transport(base[keys.environment]+'/aladdin/api/v1/stores',{
      method:'GET',redirect:'error',signal:AbortSignal.timeout(timeoutMs),
      headers:{'authorization':'Bearer '+token,'accept':'application/json'}
    });
    const raw=await response.text();
    if(!response.ok||raw.length>maxResponseBytes)return false;
    const payload=JSON.parse(raw) as {code?:unknown;data?:{data?:unknown}};
    if(payload.code!==200||!Array.isArray(payload.data?.data))return false;
    return payload.data.data.some((candidate:unknown)=>{
      if(!candidate||typeof candidate!=='object')return false;
      const row=candidate as {store_id?:unknown;is_active?:unknown};
      const matches=String(row.store_id)===String(keys.storeId);
      const active=row.is_active===1||row.is_active==='1'||row.is_active===true;
      return matches&&active;
    });
  }catch{return false;}
}
async function book(
  keys:MerchantPathaoCredentials,request:CourierBookingInput,
  transport:typeof fetch
):Promise<CourierBookingResult>{
  if(!pathaoReady(request)||!Number.isSafeInteger(keys.storeId)||keys.storeId<1)
    return {kind:'rejected',code:'PROVIDER_REJECTED'};
  if(keys.environment==='PRODUCTION'&&
     process.env.OZZYL_PATHAO_LIVE_BOOKING_ENABLED!=='true')
    return {kind:'rejected',code:'PROVIDER_REJECTED'};
  const token=await issueToken(keys,transport);
  if(!token)return {kind:'rejected',code:'PROVIDER_REJECTED'};
  try{
    const payload={
      store_id:keys.storeId,
      merchant_order_id:request.bookingRef,
      recipient_name:request.name.slice(0,100),
      recipient_phone:steadfastPhone(request.phone),
      recipient_address:request.address.trim(),
      delivery_type:48,item_type:2,
      item_quantity:request.packageQuantity!,
      item_weight:request.packageWeightKg!,
      amount_to_collect:Number(encodeTaka(request.dueMinor)),
      special_instruction:request.note?.slice(0,250)||undefined
    };
    const response=await transport(base[keys.environment]+'/aladdin/api/v1/orders',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(timeoutMs),
      headers:{'authorization':'Bearer '+token,
        'accept':'application/json','content-type':'application/json'},
      body:JSON.stringify(payload)
    });
    const body=await response.text();
    if(body.length>maxResponseBytes)
      return {kind:'ambiguous',code:'PROVIDER_RESPONSE_UNCLEAR'};
    let result:Record<string,unknown>|null=null;
    try{result=JSON.parse(body) as Record<string,unknown>;}catch{/* ambiguous */}
    if(response.ok&&result?.code===200){
      const data=result.data;
      const row=data&&typeof data==='object'?data as Record<string,unknown>:null;
      const id=positiveId(row?.consignment_id);
      if(!id)return {kind:'ambiguous',code:'PROVIDER_RESPONSE_UNCLEAR'};
      // Pathao has a consignment ID, not a Steadfast tracking URL.
      return {kind:'success',id,tracking:id};
    }
    return definitelyRejected(response.status)?
      {kind:'rejected',code:'PROVIDER_REJECTED'}:
      {kind:'ambiguous',code:'NETWORK_UNKNOWN'};
  }catch{
    return {kind:'ambiguous',code:'NETWORK_UNKNOWN'};
  }
}
async function lookupByInvoice(
  _keys:MerchantPathaoCredentials,_bookingRef:string,_transport:typeof fetch
):Promise<CourierLookupResult>{
  // Pathao documents get-info by *consignment ID*, not merchant_order_id.
  // An uncertain create_order has no known consignment ID. Never guess an ID
  // or create again to discover it; owner must reconcile in Pathao dashboard.
  return {kind:'unknown'};
}
/** Read-only provider status for a KNOWN successful consignment ID. */
export async function lookupPathaoConsignment(
  keys:MerchantPathaoCredentials,consignmentId:string,transport:typeof fetch=fetch
):Promise<{status:string;consignmentId:string}|null>{
  if(!/^[A-Za-z0-9_-]{1,160}$/.test(consignmentId))return null;
  const token=await issueToken(keys,transport);
  if(!token)return null;
  try{
    const response=await transport(
      base[keys.environment]+'/aladdin/api/v1/orders/'+encodeURIComponent(consignmentId)+'/info',{
        method:'GET',redirect:'error',signal:AbortSignal.timeout(timeoutMs),
        headers:{'authorization':'Bearer '+token,'accept':'application/json'}
      });
    const raw=await response.text();
    if(!response.ok||raw.length>maxResponseBytes)return null;
    const json=JSON.parse(raw) as {code?:unknown;data?:{order_status?:unknown}};
    const status=json.data?.order_status;
    return json.code===200&&typeof status==='string'&&
      status.length>=1&&status.length<=80&&/^[\w .-]+$/.test(status)?
      {status,consignmentId}:null;
  }catch{return null;}
}

export const pathaoAdapter:MerchantCourierProvider<MerchantPathaoCredentials>={
  id:'PATHAO',book,lookupByInvoice,trackingLink:(_code)=>null
};
