/**
 * G11 OFFICIAL outbound transport boundary (never invoice / finance writers).
 *
 * Only the authenticated marketing worker may call this adapter after its
 * signed consent, shop binding, approved template, policy and lease checks.
 * SMS and Email are intentionally fail-closed until real provider-specific
 * outbound + signature verified inbound contracts are certified by A00.
 */
export type G11OfficialSendRequest=Readonly<{
  shopId:string;accountId:string;recipientPhone:string;deliveryKey:string;
  locale:'bn'|'en';templateName:string;
}>;
export type G11OfficialSendOutcome=
  |Readonly<{kind:'ACCEPTED';messageId:string;test:false}>
  |Readonly<{kind:'RETRYABLE_REJECTED';code:string}>
  |Readonly<{kind:'DEFINITIVE_REJECTED';code:string}>
  |Readonly<{kind:'UNKNOWN_ACCEPTANCE';code:string}>;

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const PHONE=/^\+8801[3-9][0-9]{8}$/;
const KEY=/^[A-Za-z0-9_-]{12,120}$/;
const ACCOUNT=/^[0-9]{6,30}$/;
const TEMPLATE=/^[A-Za-z][A-Za-z0-9_]{2,99}$/;
export function g11OfficialMetaReady(env:NodeJS.ProcessEnv=process.env):boolean{
  return env.NODE_ENV==='production'&&env.G11_REAL_MARKETING_SEND==='true'&&
    typeof env.G11_WHATSAPP_ACCESS_TOKEN==='string'&&
    env.G11_WHATSAPP_ACCESS_TOKEN.length>=32&&
    typeof env.G11_WHATSAPP_APP_SECRET==='string'&&
    env.G11_WHATSAPP_APP_SECRET.length>=32;
}
export function g11OfficialMetaAccountBound(
  shopId:string,phoneNumberId:string,raw:string|undefined
):boolean{
  if(!UUID.test(shopId)||!ACCOUNT.test(phoneNumberId)||!raw)return false;
  try{
    const value:unknown=JSON.parse(raw);
    if(!Array.isArray(value)||value.length>100)return false;
    const matched=value.filter((entry:unknown)=>{
      if(!entry||typeof entry!=='object')return false;
      const rec=entry as Record<string,unknown>;
      return rec.phoneNumberId===phoneNumberId;
    });
    return matched.length===1&&matched[0].shopId===shopId;
  }catch{return false;}
}
export async function sendG11OfficialWhatsApp(
  request:G11OfficialSendRequest,env:NodeJS.ProcessEnv=process.env,
  transport:typeof fetch=fetch
):Promise<G11OfficialSendOutcome>{
  if(!g11OfficialMetaReady(env))return {
    kind:'UNKNOWN_ACCEPTANCE',code:'PROVIDER_NOT_ENABLED'};
  if(!g11OfficialMetaAccountBound(request.shopId,request.accountId,
      env.G11_WHATSAPP_ACCOUNT_BINDINGS))
    return {kind:'DEFINITIVE_REJECTED',code:'ACCOUNT_BINDING_MISSING'};
  if(!PHONE.test(request.recipientPhone)||!KEY.test(request.deliveryKey)||
     !TEMPLATE.test(request.templateName))
    return {kind:'DEFINITIVE_REJECTED',code:'OFFICIAL_REQUEST_INVALID'};
  const endpoint='https://graph.facebook.com/v26.0/'+request.accountId+'/messages';
  try{
    const response=await transport(endpoint,{
      method:'POST',signal:AbortSignal.timeout(9000),
      headers:{authorization:'Bearer '+env.G11_WHATSAPP_ACCESS_TOKEN,
        'content-type':'application/json'},
      body:JSON.stringify({
        messaging_product:'whatsapp',recipient_type:'individual',
        to:request.recipientPhone.slice(1),type:'template',
        template:{name:request.templateName,language:{
          code:request.locale==='bn'?'bn':'en_US'}},
        biz_opaque_callback_data:request.deliveryKey
      })
    });
    if(!response.ok){
      if(response.status===408)return {kind:'UNKNOWN_ACCEPTANCE',code:'HTTP_408_AMBIGUOUS'};
       if(response.status===429)return {
        kind:'RETRYABLE_REJECTED',code:'HTTP_'+response.status};
      if([400,401,403,404,422].includes(response.status))return {
        kind:'DEFINITIVE_REJECTED',code:'HTTP_'+response.status};
      // 5xx and malformed acknowledgements can represent accepted sends.
      return {kind:'UNKNOWN_ACCEPTANCE',code:'HTTP_UNKNOWN'};
    }
    const value:unknown=await response.json();
    const message=(value&&typeof value==='object'&&'messages' in value)?
      (value as {messages?:{id?:unknown}[]}).messages?.[0]?.id:null;
    if(typeof message!=='string'||
       !/^wamid\.[A-Za-z0-9._:-]{8,150}$/.test(message))
      return {kind:'UNKNOWN_ACCEPTANCE',code:'PROVIDER_RECEIPT_INVALID'};
    return {kind:'ACCEPTED',messageId:message,test:false};
  }catch{return {kind:'UNKNOWN_ACCEPTANCE',code:'NETWORK_UNKNOWN'};}
}
export function g11OfficialSmsOrEmailDisabled():G11OfficialSendOutcome{
  return {kind:'DEFINITIVE_REJECTED',code:'OFFICIAL_PROVIDER_NOT_CERTIFIED'};
}
