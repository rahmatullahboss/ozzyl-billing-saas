/**
 * G11 provider-originated customer commands. The public request is never
 * trusted to assert a shop/customer/verification. Only a server-verified signed
 * provider envelope may reach these operations.
 */
import {createHash,createHmac} from 'node:crypto';
import {orderPhone} from './customer-schema.js';
import {marketingNotice,MARKETING_NOTICE_VERSION} from '../shared/marketing-consent-contract.js';
import {withG11MarketingWriteTx} from './g11-marketing-db.js';

export type G11InboundAction='OPT_IN_PROMO'|'OPT_IN_LOYALTY'|'STOP';
export class G11InboundError extends Error {
  constructor(readonly statusCode:number,readonly code:string){
    super(code);this.name='G11InboundError';
  }
}
export function g11InboundAction(value:string):G11InboundAction|null{
  const cleaned=value.normalize('NFKC').trim().toUpperCase().replace(/\s+/g,' ');
  if(cleaned==='STOP'||cleaned==='UNSUBSCRIBE'||cleaned==='CANCEL'||cleaned==='বন্ধ')
    return 'STOP';
  if(cleaned==='YES PROMO '+MARKETING_NOTICE_VERSION.toUpperCase())return 'OPT_IN_PROMO';
  if(cleaned==='YES LOYALTY '+MARKETING_NOTICE_VERSION.toUpperCase())return 'OPT_IN_LOYALTY';
  return null;
}
export function g11ProviderPhone(raw:string):string{
  const input=raw.startsWith('880')?'+'+raw:raw;
  const checked=orderPhone.safeParse(input);
  if(!checked.success)throw new G11InboundError(422,'G11_UNRECOGNIZED_ADDRESS');
  return checked.data;
}
export function g11ContactHash(phone:string):string{
  const secret=process.env.G11_CONTACT_HMAC_KEY;
  if(!secret||secret.length<32)
    throw new G11InboundError(503,'G11_CONTACT_BINDING_KEY_MISSING');
  return createHmac('sha256',secret).update(phone).digest('hex');
}
/** Stable UUID for RI07 append idempotency, not a bearer token or identity. */
export function g11StableCommandId(parts:readonly string[]):string{
  const b=createHash('sha256').update(JSON.stringify(parts)).digest();
  b[6]=(b[6]&0x0f)|0x40;b[8]=(b[8]&0x3f)|0x80;
  const v=b.toString('hex');
  return [v.slice(0,8),v.slice(8,12),v.slice(12,16),v.slice(16,20),v.slice(20,32)].join('-');
}
export type G11VerifiedInbound=Readonly<{
  shopId:string;channel:'SMS'|'WHATSAPP';
  providerAccountId:string;providerEventId:string;
  /** Trusted sender observed in signed provider webhook. */
  fromPhone:string;
  /** Exact explicit opt-in phrase or STOP. */
  body:string;
  /** sha256 of already verified raw provider payload. */
  signatureDigest:string;
}>;

export async function persistG11VerifiedInbound(input:G11VerifiedInbound):Promise<Readonly<{
  status:'RECORDED'|'REPLAY'|'IGNORED'|'UNKNOWN_CUSTOMER';
  action:G11InboundAction|null;customerId?:never;
}>>{
  const action=g11InboundAction(input.body);
  if(!action)return {status:'IGNORED',action:null};
  if(!/^[a-zA-Z0-9_.:-]{8,160}$/.test(input.providerEventId)||
     !/^[a-f0-9]{64}$/.test(input.signatureDigest))
    throw new G11InboundError(422,'G11_PROVIDER_EVENT_INVALID');
  const phone=g11ProviderPhone(input.fromPhone);
  const hmac=g11ContactHash(phone);
  return withG11MarketingWriteTx(input.shopId,async tx=>{
    const provider=await tx.query<{active:boolean}>(`
      SELECT active FROM g11_marketing_provider_accounts
      WHERE shop_id=$1 AND channel=$2 AND provider_account_id=$3 LIMIT 1
    `,[input.shopId,input.channel,input.providerAccountId]);
    // STOP must work for a verified previously onboarded provider, even if
    // marketing sending has been paused or account deactivated.
    if(provider.rowCount!==1)
      throw new G11InboundError(403,'G11_PROVIDER_ACCOUNT_UNBOUND');
    const customer=await tx.query<{id:string;active:boolean}>(`
      SELECT id,active FROM customers WHERE shop_id=$1 AND phone=$2 LIMIT 1
    `,[input.shopId,phone]);
    if(!customer.rows[0])return {status:'UNKNOWN_CUSTOMER',action};
    const user=customer.rows[0];
    if(action!=='STOP'&&!user.active)
      return {status:'IGNORED',action};
    // Prevent races with concurrent STOP/opt-in under this customer. The
    // marketing worker takes the same lock before rechecking consent.
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',
      [input.shopId,user.id]);
    const existing=await tx.query<{action:string;contact_hmac:string}>(`
      SELECT action,contact_hmac FROM g11_marketing_verified_channel_events
      WHERE shop_id=$1 AND channel=$2 AND provider_account_id=$3 AND provider_event_id=$4
    `,[input.shopId,input.channel,input.providerAccountId,input.providerEventId]);
    if(existing.rows[0]){
      if(existing.rows[0].action!==action||existing.rows[0].contact_hmac!==hmac)
        throw new G11InboundError(409,'G11_PROVIDER_REPLAY_CONFLICT');
      return {status:'REPLAY',action};
    }
    await tx.query(`
      INSERT INTO g11_marketing_verified_channel_events
       (shop_id,customer_id,channel,provider_account_id,provider_event_id,
        contact_hmac,action,signature_digest)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    `,[input.shopId,user.id,input.channel,input.providerAccountId,
      input.providerEventId,hmac,action,input.signatureDigest]);

    if(action==='STOP'){
      await tx.query(`
        INSERT INTO g11_campaign_suppressions
          (shop_id,customer_id,channel,reason,external_event_id)
        VALUES($1,$2,$3,'STOP',$4)
        ON CONFLICT(shop_id,channel,external_event_id) DO NOTHING
      `,[input.shopId,user.id,input.channel,input.providerEventId]);
    }
    const purposes=action==='STOP'
      ?(['PROMOTIONAL_OFFERS','LOYALTY_OFFERS'] as const)
      :([action==='OPT_IN_PROMO'?'PROMOTIONAL_OFFERS':'LOYALTY_OFFERS'] as const);
    for(const purpose of purposes){
      const scope=[input.shopId,user.id,input.channel,purpose];
      const last=await tx.query<{revision:string;decision:string;actor_kind:string}>(`
        SELECT revision::text,decision,actor_kind FROM marketing_consent_events
        WHERE shop_id=$1 AND customer_id=$2 AND channel=$3 AND purpose=$4
        ORDER BY revision DESC LIMIT 1
      `,scope);
      const old=last.rows[0];
      const next=(BigInt(old?.revision??'0')+1n).toString();
      const decision=action==='STOP'?'UNSUBSCRIBE':'OPT_IN';
      // Explicit customer-authored affirmative text; not an Owner checkbox,
      // stored phone, purchase or imported contact.
      const commandId=g11StableCommandId([
        input.shopId,input.channel,input.providerAccountId,input.providerEventId,purpose]);
      const fingerprint=createHash('sha256').update(JSON.stringify({
        commandId,decision,action,scope,hmac
      })).digest('hex');
      const notice=marketingNotice(input.channel,purpose);
      await tx.query(`
        INSERT INTO marketing_consent_events
          (shop_id,customer_id,channel,purpose,revision,command_id,
           request_fingerprint,decision,actor_kind,actor_id,verification_ref,
           source,notice_version,notice_text)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,'VERIFIED_CUSTOMER',$2,$9,
          'VERIFIED_CUSTOMER_ACTION',$10,$11)
      `,[...scope,next,commandId,fingerprint,decision,
        'G11:'+input.channel+':'+input.providerEventId,
        notice.version,notice.text]);
    }
    return {status:'RECORDED',action};
  });
}
