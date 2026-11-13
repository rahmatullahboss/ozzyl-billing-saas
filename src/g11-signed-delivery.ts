/** Signed provider delivery status evidence. Meta acknowledgement "sent"
 * is NOT delivery. No webhook-supplied shop ID, cost or customer PII is trusted.
 */
import {createHash} from 'node:crypto';
import {withG11MarketingWriteTx} from './g11-marketing-db.js';
import {G11InboundError} from './g11-verified-inbound.js';

export type G11SignedDeliveryStatus=Readonly<{
  shopId:string;providerAccountId:string;providerMessageId:string;
  status:'sent'|'delivered'|'read'|'failed';
  providerTimestamp:string;
  /** SHA256 of already HMAC-verified raw Meta payload. */
  verifiedPayloadDigest:string;
}>;
export async function recordG11SignedDeliveryStatus(input:G11SignedDeliveryStatus):Promise<
  Readonly<{recorded:boolean;deliveryConfirmed:boolean;actualProviderCostMinor:null}>
>{
  if(!/^wamid\.[A-Za-z0-9._:-]{8,150}$/.test(input.providerMessageId)||
     !/^\d{10,12}$/.test(input.providerTimestamp)||
     !/^[a-f0-9]{64}$/.test(input.verifiedPayloadDigest))
    throw new G11InboundError(422,'G11_DELIVERY_PROVIDER_EVIDENCE_INVALID');
  const eventId='meta:'+createHash('sha256')
    .update(JSON.stringify([input.providerMessageId,input.status,input.providerTimestamp]))
    .digest('hex');
  const fingerprint=createHash('sha256').update(JSON.stringify(input)).digest('hex');
  return withG11MarketingWriteTx(input.shopId,async tx=>{
    const provider=await tx.query(`
      SELECT id FROM g11_marketing_provider_accounts
      WHERE shop_id=$1 AND channel='WHATSAPP'
        AND provider_account_id=$2
    `,[input.shopId,input.providerAccountId]);
    if(provider.rowCount!==1)throw new G11InboundError(403,'G11_PROVIDER_ACCOUNT_UNBOUND');
    const result=await tx.query<{
      id:string;campaign_id:string;status:string;provider_account_id:string
    }>(`
      SELECT id,campaign_id,status,provider_account_id FROM g11_campaign_jobs
      WHERE shop_id=$1 AND provider_message_id=$2 FOR UPDATE
    `,[input.shopId,input.providerMessageId]);
    const job=result.rows[0];
    // Unknown message IDs are not proof of a delivery. Do not fabricate jobs.
    if(!job)return {recorded:false,deliveryConfirmed:false,actualProviderCostMinor:null};
    if(job.provider_account_id!==input.providerAccountId)
      throw new G11InboundError(403,'G11_PROVIDER_MESSAGE_ACCOUNT_MISMATCH');
    const receipt=await tx.query<{id:string;event_fingerprint:string}>(`
      INSERT INTO g11_campaign_webhook_receipts
        (shop_id,provider,provider_event_id,event_fingerprint,
         signature_verified,provider_message_id,provider_account_id,
         received_status,job_id)
      VALUES($1,'WHATSAPP_BUSINESS',$2,$3,true,$4,$5,$6,$7)
      ON CONFLICT(shop_id,provider,provider_event_id) DO NOTHING
      RETURNING id,event_fingerprint
    `,[input.shopId,eventId,fingerprint,input.providerMessageId,
      input.providerAccountId,input.status,job.id]);
    if(!receipt.rowCount){
      const previous=await tx.query<{event_fingerprint:string}>(`
        SELECT event_fingerprint FROM g11_campaign_webhook_receipts
        WHERE shop_id=$1 AND provider='WHATSAPP_BUSINESS'
          AND provider_event_id=$2
      `,[input.shopId,eventId]);
      if(previous.rows[0]?.event_fingerprint!==fingerprint)
        throw new G11InboundError(409,'G11_DELIVERY_REPLAY_TAMPERED');
      return {recorded:false,deliveryConfirmed:job.status==='DONE',
        actualProviderCostMinor:null};
    }
    if(job.status==='DONE'||job.status==='FAILED'||job.status==='SUPPRESSED'){
      return {recorded:true,deliveryConfirmed:job.status==='DONE',
        actualProviderCostMinor:null};
    }
    if(job.status!=='AWAITING_RECEIPT')return {
      recorded:true,deliveryConfirmed:false,actualProviderCostMinor:null
    };
    // sent is acceptance only. Read implies delivered, never creates two
    // DELIVERED evidence rows for the same job.
    if(input.status==='sent')return {
      recorded:true,deliveryConfirmed:false,actualProviderCostMinor:null
    };
    const delivered=input.status==='delivered'||input.status==='read';
    const terminal=delivered?'DELIVERED':'FAILED';
    const existing=await tx.query(`
      SELECT 1 FROM g11_campaign_delivery_events
      WHERE shop_id=$1 AND job_id=$2 AND
        event_type IN ('DELIVERED','FAILED') LIMIT 1
    `,[input.shopId,job.id]);
    if(existing.rowCount===0){
      await tx.query(`
        INSERT INTO g11_campaign_delivery_events
          (shop_id,campaign_id,job_id,event_type,provider_event_id,
           cost_minor,origin,verified_cost_minor)
        VALUES($1,$2,$3,$4,$5,0,'VERIFIED_PROVIDER',NULL)
      `,[input.shopId,job.campaign_id,job.id,terminal,eventId]);
    }
    await tx.query(`
      UPDATE g11_campaign_jobs
      SET status=$3,completed_at=clock_timestamp(),lease_token=NULL
      WHERE shop_id=$1 AND id=$2
    `,[input.shopId,job.id,delivered?'DONE':'FAILED']);
    // Keep the reserved budget until real provider billing reconciliation.
    // Meta's delivery webhook has no authenticated numeric BDT charge.
    return {recorded:true,deliveryConfirmed:delivered,actualProviderCostMinor:null};
  });
}
