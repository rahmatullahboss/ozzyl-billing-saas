/**
 * G11 M3: pure, isolated marketing execution policy.
 * No contact data, API secrets, real message delivery or POS finance writes here.
 * Every dispatch must repeat eligibility and cap checks at its transactional boundary.
 */
import {createHmac,timingSafeEqual} from 'node:crypto';
import type {MarketingConsentView} from './marketing-consent-contract.js';

export type CampaignChannel='SMS'|'WHATSAPP';
export type G11DeliveryStatus='QUEUED'|'ATTEMPTED'|'DELIVERED'|'FAILED'|'BOUNCED'|'SUPPRESSED';
export type G11SuppressionReason='MISSING_CONSENT'|'UNVERIFIED_CUSTOMER'|'UNVERIFIED_CHANNEL'|
  'CUSTOMER_INACTIVE'|'STOP'|'SHOP_MISMATCH'|'BUDGET_EXCEEDED'|'GLOBAL_KILL_SWITCH';
export type G11Eligibility=Readonly<{allowed:boolean;reason:G11SuppressionReason|null}>;
export type G11AudienceProof=Readonly<{
  shopId:string;customerShopId:string;customerActive:boolean;
  channel:CampaignChannel;channelVerified:boolean;
  customerIdentityVerified:boolean;permanentStop:boolean;
  consent:MarketingConsentView|null;
}>;
export type G11DeliveryEvent=Readonly<{
  id:string;campaignId:string;deliveryId:string;type:G11DeliveryStatus;
  providerEventId:string|null;costMinor:string;timestamp:string;
}>;

const MAX=9_007_199_254_740_991n;
const POISHA=/^(0|[1-9][0-9]*)$/;
export function campaignPoisha(raw:string):bigint {
  if(typeof raw!=='string'||!POISHA.test(raw))throw Error('G11_INVALID_POISHA');
  const n=BigInt(raw);
  if(n>MAX)throw Error('G11_POISHA_OVERFLOW');
  return n;
}

/** Owner-recorded consent and a stored contact are not verified customer permission. */
export function assessG11Recipient(proof:G11AudienceProof):G11Eligibility {
  const deny=(reason:G11SuppressionReason):G11Eligibility=>({allowed:false,reason});
  if(proof.shopId!==proof.customerShopId)return deny('SHOP_MISMATCH');
  if(!proof.customerActive)return deny('CUSTOMER_INACTIVE');
  if(proof.permanentStop)return deny('STOP');
  if(!proof.customerIdentityVerified)return deny('UNVERIFIED_CUSTOMER');
  if(!proof.channelVerified)return deny('UNVERIFIED_CHANNEL');
  const c=proof.consent;
  if(!c||c.channel!==proof.channel||!c.eligible||
    c.status!=='OPTED_IN'||c.lastDecision!=='OPT_IN'||
    c.lastActorKind!=='VERIFIED_CUSTOMER'||
    c.lastSource!=='VERIFIED_CUSTOMER_ACTION')return deny('MISSING_CONSENT');
  return {allowed:true,reason:null};
}

/** Exact money: reserve atomically in SQL before provider attempt; never JS floats. */
export function remainingG11Budget(args:Readonly<{
  budgetMinor:string;reservedMinor:string;spentMinor:string;
  nextUnitCostMinor:string;killSwitch:boolean;
}>):Readonly<{canReserve:boolean;remainingMinor:string;reason:G11SuppressionReason|null}> {
  const budget=campaignPoisha(args.budgetMinor);
  const reserved=campaignPoisha(args.reservedMinor);
  const spent=campaignPoisha(args.spentMinor);
  const next=campaignPoisha(args.nextUnitCostMinor);
  if(next===0n)throw Error('G11_PROVIDER_COST_UNVERIFIED');
  if(spent+reserved>budget)throw Error('G11_BUDGET_INTEGRITY');
  const remain=budget-spent-reserved;
  return {canReserve:!args.killSwitch&&remain>=next,
    remainingMinor:remain.toString(),
    reason:args.killSwitch?'GLOBAL_KILL_SWITCH':remain<next?'BUDGET_EXCEEDED':null};
}

export function isG11Due(startsAt:string,endsAt:string,now:string):boolean{
  const start=Date.parse(startsAt),end=Date.parse(endsAt),at=Date.parse(now);
  if(![start,end,at].every(Number.isFinite)||start>=end)
    throw Error('G11_SCHEDULE_INVALID');
  return start<=at&&at<end;
}

/** Normalize a whole inbound command; partial words or untrusted attribution never opt out others. */
export function isG11Stop(raw:string):boolean {
  return /^(STOP|UNSUBSCRIBE|CANCEL|END|বন্ধ)$/.test(raw.normalize('NFKC').trim().toUpperCase());
}

/**
 * Verify official gateway webhook against RAW bytes, timestamp and configured secret.
 * The caller must also enforce unique provider event IDs and verified account identity.
 */
export function verifyG11Webhook(args:Readonly<{
  body:Uint8Array;signature:string;timestampSeconds:number;nowSeconds:number;
  secret:string;maxAgeSeconds?:number;
}>):boolean{
  const age=args.maxAgeSeconds??300;
  if(!Number.isSafeInteger(args.timestampSeconds)||!Number.isSafeInteger(args.nowSeconds)||
     age<1||Math.abs(args.nowSeconds-args.timestampSeconds)>age||
     args.secret.length<32||!/^sha256=[a-f0-9]{64}$/.test(args.signature))return false;
  const actual=createHmac('sha256',args.secret).update(String(args.timestampSeconds))
    .update('.').update(args.body).digest();
  const provided=Buffer.from(args.signature.slice(7),'hex');
  return provided.length===actual.length&&timingSafeEqual(provided,actual);
}

export type MarketingProviderSend=Readonly<{
  deliveryKey:string;channel:CampaignChannel;approvedTemplateId:string;
  /** Opaque provider-side address; never a historical unverified phone. */
  verifiedRecipientRef:string;locale:'bn'|'en';
}>;
export type MarketingProviderReceipt=Readonly<{
  adapter:'TEST'|'OFFICIAL_WHATSAPP'|'APPROVED_SMS';
  providerMessageRef:string;status:'ACCEPTED_TEST'|'ACCEPTED_PROVIDER';
  chargedMinor:string;
}>;
export interface MarketingAdapter{
  send(request:MarketingProviderSend):Promise<MarketingProviderReceipt>;
}
/** No side effects outside this process; does not impersonate a live gateway. */
export class G11TestAdapter implements MarketingAdapter{
  private seen=new Map<string,MarketingProviderReceipt>();
  constructor(private readonly testMode:boolean,private readonly failKeys:ReadonlySet<string>=new Set()){}
  async send(request:MarketingProviderSend):Promise<MarketingProviderReceipt>{
    if(!this.testMode)throw Error('G11_TEST_ADAPTER_DISABLED');
    if(!/^[a-zA-Z0-9_-]{12,120}$/.test(request.deliveryKey)||
       !request.verifiedRecipientRef.startsWith('TEST_')||
       !request.approvedTemplateId.startsWith('TEST_'))throw Error('G11_TEST_ONLY_PROOF_REQUIRED');
    if(this.failKeys.has(request.deliveryKey))throw Error('G11_SIMULATED_PROVIDER_FAILURE');
    const previous=this.seen.get(request.deliveryKey);
    if(previous)return previous;
    const receipt:MarketingProviderReceipt={
      adapter:'TEST',providerMessageRef:'test:'+request.deliveryKey,
      status:'ACCEPTED_TEST',chargedMinor:'0'
    };
    this.seen.set(request.deliveryKey,receipt);
    return receipt;
  }
}
/** Never falls back to unofficial WhatsApp web, phone automation or personal accounts. */
export class G11DisabledProviderAdapter implements MarketingAdapter {
  constructor(readonly channel:CampaignChannel){}
  async send(_request:MarketingProviderSend):Promise<MarketingProviderReceipt>{
    throw Error('G11_PROVIDER_CREDENTIALS_OR_APPROVAL_MISSING');
  }
}

/** Counts actual signed event evidence only; TEST receipts are not live deliveries. */
export function summarizeG11DeliveryEvidence(events:readonly G11DeliveryEvent[]):Readonly<{
  attempted:number;delivered:number;failed:number;bounced:number;suppressed:number;
  actualProviderCostMinor:string;
}> {
  const eventsSeen=new Set<string>(),finalized=new Set<string>();
  let attempted=0,delivered=0,failed=0,bounced=0,suppressed=0,cost=0n;
  for(const e of events){
    if(eventsSeen.has(e.id))throw Error('G11_DUPLICATE_EVENT');
    eventsSeen.add(e.id);
    const charge=campaignPoisha(e.costMinor);
    if(e.type==='ATTEMPTED')attempted++;
    if(['DELIVERED','FAILED','BOUNCED','SUPPRESSED'].includes(e.type)){
      if(finalized.has(e.deliveryId))throw Error('G11_DUPLICATE_DELIVERY_TERMINAL');
      finalized.add(e.deliveryId);
      if(e.type==='DELIVERED')delivered++;
      if(e.type==='FAILED')failed++;
      if(e.type==='BOUNCED')bounced++;
      if(e.type==='SUPPRESSED')suppressed++;
    }
    cost+=charge;
    if(cost>MAX)throw Error('G11_POISHA_OVERFLOW');
  }
  return {attempted,delivered,failed,bounced,suppressed,actualProviderCostMinor:cost.toString()};
}
