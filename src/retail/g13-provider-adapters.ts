import {createHash} from 'node:crypto';
import {z} from 'zod';

/**
 * G13 official-provider adapter boundary. No provider is registered or enabled.
 *
 * An approved adapter MUST verify authenticity using the provider's published
 * contract against the ORIGINAL request bytes (never reserialized JSON).
 * Importing a CSV/manual payment NEVER calls this contract, and none of these
 * types are permission to update an invoice, refund, bank book or ledger.
 */
const minor=z.string().regex(/^(0|[1-9][0-9]{0,15})$/)
  .refine(value=>/^(0|[1-9][0-9]{0,15})$/.test(value)&&
    BigInt(value)<=9007199254740991n,'Unsafe minor units');
const positiveMinor=minor.refine(x=>x!=='0','Amount must be positive');
const providerEvent=z.strictObject({
  eventId:z.string().min(1).max(160),
  transactionReference:z.string().min(3).max(160),
  transactionKind:z.enum(['PAYMENT','REFUND']),
  status:z.enum(['PENDING','SUCCEEDED','FAILED','REVERSED']),
  grossMinor:positiveMinor,
  feeMinor:minor,
  currency:z.literal('BDT'),
  occurredAt:z.string().datetime({offset:true}),
  settlementReference:z.string().min(3).max(160).nullable(),
  // This value is resolved from the official provider credential/account mapping.
  merchantAccountKey:z.string().min(2).max(160)
});
export type G13VerifiedProviderEvent=z.infer<typeof providerEvent>;
export type G13EvidenceReceipt={
  shopId:string;providerCode:string;merchantAccountKey:string;
  deduplicationKey:string;eventSha256:string;event:G13VerifiedProviderEvent;
  evidenceClass:'AUTHENTICATED_PROVIDER_EVENT';providerVerified:true;
  moneyPosted:false;refundPosted:false;
};
export type G13ProviderActivation={
  shopId:string;providerCode:string;merchantAccountKey:string;
  approvedContractId:string|null;
  credentialsReference:string|null;
  ownerApproved:boolean;
  externalMoneyMovementEnabled:false;
  enabled:boolean;
};
export interface G13OfficialProviderAdapter{
  readonly providerCode:string;
  readonly contractId:string;
  /**
   * Throws or returns valid=false on any invalid/expired/replayed signature;
   * provider-specific timestamp, nonce and callback semantics are NOT guessed here.
   */
  verifySignedWebhook(input:{
    rawBody:Uint8Array;
    headers:Readonly<Record<string,string|string[]|undefined>>;
    credentialsReference:string;
  }):Promise<{valid:boolean;event:unknown}>;
}
export class G13ProviderDisabledError extends Error{
  constructor(message='G13 official provider activation is disabled'){
    super(message);this.name='G13ProviderDisabledError';
  }
}
export class G13ProviderEvidenceError extends Error{
  constructor(message='Provider evidence rejected'){
    super(message);this.name='G13ProviderEvidenceError';
  }
}
/** Deliberately empty. No bKash, Nagad, bank or gateway APIs are assumed. */
export const G13_ACTIVE_PROVIDER_ADAPTERS:ReadonlyMap<string,G13OfficialProviderAdapter>=
  new Map();
export function requireApprovedProvider(adapter:G13OfficialProviderAdapter|undefined,
  activation:G13ProviderActivation):G13OfficialProviderAdapter{
  if(!adapter||!activation.enabled||!activation.ownerApproved||
    !activation.approvedContractId||!activation.credentialsReference||
    activation.externalMoneyMovementEnabled!==false||
    adapter.providerCode!==activation.providerCode||
    adapter.contractId!==activation.approvedContractId)
    throw new G13ProviderDisabledError();
  return adapter;
}
/**
 * Pure boundary, no invoice/refund/payment writes. The caller must store this
 * immutable receipt under a database UNIQUE(shop, provider, account, eventId)
 * and compare eventSha256 on replay. Never trust a client-provided verified flag.
 */
export async function authenticateG13ProviderWebhook(
  activation:G13ProviderActivation,
  adapter:G13OfficialProviderAdapter|undefined,
  rawBody:Uint8Array,
  headers:Readonly<Record<string,string|string[]|undefined>>
):Promise<G13EvidenceReceipt>{
  const approved=requireApprovedProvider(adapter,activation);
  if(rawBody.length===0||rawBody.length>512*1024)
    throw new G13ProviderEvidenceError('Invalid webhook byte length');
  let verified:{valid:boolean;event:unknown};
  try{
    verified=await approved.verifySignedWebhook({
      rawBody,headers,credentialsReference:activation.credentialsReference!
    });
  }catch{
    throw new G13ProviderEvidenceError('Signature verification failed');
  }
  if(verified.valid!==true)throw new G13ProviderEvidenceError('Signature verification failed');
  const parsed=providerEvent.safeParse(verified.event);
  if(!parsed.success)throw new G13ProviderEvidenceError('Invalid authenticated event schema');
  const event=parsed.data;
  if(event.merchantAccountKey!==activation.merchantAccountKey)
    throw new G13ProviderEvidenceError('Provider merchant account mismatch');
  const deduplicationKey=createHash('sha256').update(JSON.stringify([
    'G13',activation.shopId,activation.providerCode,activation.merchantAccountKey,event.eventId
  ])).digest('hex');
  const eventSha256=createHash('sha256').update(JSON.stringify(event)).digest('hex');
  return {
    shopId:activation.shopId,providerCode:activation.providerCode,
    merchantAccountKey:activation.merchantAccountKey,deduplicationKey,eventSha256,
    event,evidenceClass:'AUTHENTICATED_PROVIDER_EVENT',providerVerified:true,
    moneyPosted:false,refundPosted:false
  };
}
