/**
 * Pure signed-provider callback verification. No callback changes consent,
 * marketing budget or delivery status until a trusted, tenant-bound SQL event is
 * atomically recorded with an independently verified provider account.
 */
import {createHmac,timingSafeEqual} from 'node:crypto';

export type G11MetaWebhookSignatureInput=Readonly<{
  rawBody:Uint8Array; signatureHeader:string|undefined; metaAppSecret:string|undefined;
}>;
/** Meta X-Hub-Signature-256 signs the raw body bytes (not reconstructed JSON). */
export function verifyG11MetaWebhookSignature(v:G11MetaWebhookSignatureInput):boolean{
  if(!v.metaAppSecret||v.metaAppSecret.length<24||
     !v.signatureHeader||!/^sha256=[a-f0-9]{64}$/.test(v.signatureHeader))return false;
  const expected=createHmac('sha256',v.metaAppSecret).update(v.rawBody).digest();
  const supplied=Buffer.from(v.signatureHeader.slice(7),'hex');
  return supplied.length===expected.length&&timingSafeEqual(expected,supplied);
}

/** Provider-specific SMS signature schemes cannot be assumed.
 * This validates ONLY a provider explicitly configured to sign
 * timestamp + "." + raw payload with HMAC-SHA256.
 */
export function verifyG11ConfiguredSmsWebhook(v:Readonly<{
  rawBody:Uint8Array;signature:string|undefined;timestamp:string|undefined;
  secret:string|undefined;nowEpochSeconds:number;maxSkewSeconds?:number;
}>):boolean{
  if(!v.secret||v.secret.length<24||!v.signature||
    !/^sha256=[a-f0-9]{64}$/.test(v.signature)||!v.timestamp||
    !/^\d{10,12}$/.test(v.timestamp)||!Number.isSafeInteger(v.nowEpochSeconds))return false;
  const timestamp=Number(v.timestamp),skew=v.maxSkewSeconds??300;
  if(!Number.isSafeInteger(timestamp)||skew<1||
     Math.abs(v.nowEpochSeconds-timestamp)>skew)return false;
  const expected=createHmac('sha256',v.secret).update(v.timestamp)
    .update('.').update(v.rawBody).digest();
  const supplied=Buffer.from(v.signature.slice(7),'hex');
  return supplied.length===expected.length&&timingSafeEqual(expected,supplied);
}

export type G11WebhookMessage=Readonly<{
  shopId:string;providerAccountId:string;eventId:string;
  providerMessageId:string;status:'DELIVERED'|'FAILED'|'BOUNCED'|'STOP';
}>;
/** Optional handler must check BOTH stored provider account mapping & matching queued
 * campaign message before storing any signed webhook evidence. */
export function assertG11WebhookBinding(
  event:G11WebhookMessage,expected:Readonly<{
    shopId:string;providerAccountId:string;providerMessageId:string;
  }>
):void{
  if(event.shopId!==expected.shopId||
     event.providerAccountId!==expected.providerAccountId||
     event.providerMessageId!==expected.providerMessageId||
     !/^[A-Za-z0-9_.:-]{8,160}$/.test(event.eventId))
    throw Error('G11_WEBHOOK_ACCOUNT_OR_MESSAGE_SCOPE_DENIED');
}

/** SSRF-proof official outbound provider configuration check.
 * Sender remains OFF until operator has separately configured approved templates,
 * verified consent endpoints, provider credentials and messaging caps.
 */
export function checkG11ProviderActivation(v:Readonly<{
  operatorApproved:boolean;verifiedTemplate:boolean;
  verifiedConsentTransport:boolean;dedicatedWriterReady:boolean;
  officialTokenConfigured:boolean;providerAccountBound:boolean;
  sendKillSwitch:boolean;
}>):Readonly<{enabled:boolean;reason:string}>{
  if(v.sendKillSwitch)return {enabled:false,reason:'KILL_SWITCH'};
  if(!v.operatorApproved)return {enabled:false,reason:'OPERATOR_APPROVAL_MISSING'};
  if(!v.verifiedTemplate)return {enabled:false,reason:'TEMPLATE_NOT_VERIFIED'};
  if(!v.verifiedConsentTransport)return {enabled:false,reason:'CUSTOMER_VERIFICATION_NOT_READY'};
  if(!v.dedicatedWriterReady)return {enabled:false,reason:'MARKETING_WRITER_NOT_READY'};
  if(!v.officialTokenConfigured||!v.providerAccountBound)
    return {enabled:false,reason:'PROVIDER_NOT_CERTIFIED'};
  return {enabled:true,reason:'READY'};
}
