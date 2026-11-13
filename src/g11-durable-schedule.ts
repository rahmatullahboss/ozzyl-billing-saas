/**
 * G11 durable scheduling: one marketing-writer transaction owns the saved
 * campaign, RI03 cohort, latest complete RI07 consent and queue reservations.
 * Scheduling NEVER enables sending; a separate operator activation gate exists.
 */
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {withG11MarketingWriteTx} from './g11-marketing-db.js';
import {CUSTOMER_INTELLIGENCE_SQL} from './customer-intelligence-service.js';
import {evaluateMarketingConsent} from '../shared/marketing-consent-policy.js';
import type {MarketingConsentEvent,MarketingScope} from '../shared/marketing-consent-contract.js';
import {g11ContactHash} from './g11-verified-inbound.js';
import {G11CampaignStoreError} from './g11-campaign-store.js';

type CampaignRow={
  id:string;shop_id:string;created_by:string;channel:'SMS'|'WHATSAPP';
  purpose:'PROMOTIONAL_OFFERS'|'LOYALTY_OFFERS';segment:'top'|'repeat'|'oneTime'|'zeroPurchase';
  window_days:number|null;state:string;kill_switch:boolean;
  budget_minor:string;reserved_minor:string;spent_minor:string;starts_at:Date;ends_at:Date;
};
type ConsentRow={
  id:string;revision:string;command_id:string;decision:MarketingConsentEvent['decision'];
  actor_kind:MarketingConsentEvent['actor']['kind'];
  actor_id:string;verification_ref:string|null;source:MarketingConsentEvent['source'];
  notice_version:string;notice_text:string;recorded_at:Date;
};
export async function g11RecipientIsVerified(
  tx:PoolClient,shopId:string,customerId:string,
  channel:'SMS'|'WHATSAPP',purpose:MarketingScope['purpose'],
  providerAccountId:string,phone:string
):Promise<boolean>{
  const contactHash=g11ContactHash(phone);
  const proof=await tx.query<{action:string;contact_hmac:string}>(`
    SELECT action,contact_hmac FROM g11_marketing_verified_channel_events
    WHERE shop_id=$1 AND customer_id=$2 AND channel=$3
      AND provider_account_id=$4 ORDER BY received_at DESC,id DESC LIMIT 1
  `,[shopId,customerId,channel,providerAccountId]);
  if(!proof.rows[0]||proof.rows[0].contact_hmac!==contactHash||
     proof.rows[0].action==='STOP')return false;
  const suppress=await tx.query(`
    SELECT 1 FROM g11_campaign_suppressions
    WHERE shop_id=$1 AND customer_id=$2 AND channel=$3 LIMIT 1
  `,[shopId,customerId,channel]);
  if(suppress.rowCount)return false;
  const raw=await tx.query<ConsentRow>(`
    SELECT id,revision::text,command_id,decision,actor_kind,actor_id,
      verification_ref,source,notice_version,notice_text,recorded_at
    FROM marketing_consent_events
    WHERE shop_id=$1 AND customer_id=$2 AND channel=$3 AND purpose=$4
    ORDER BY revision ASC LIMIT 501
  `,[shopId,customerId,channel,purpose]);
  if(raw.rows.length===0||raw.rows.length>500)return false;
  const scope={shopId,customerId,channel,purpose};
  const events:MarketingConsentEvent[]=raw.rows.map(row=>({
    shopId,customerId,channel,purpose,eventId:row.id,
    commandId:row.command_id,revision:String(row.revision),
    decision:row.decision,actor:{kind:row.actor_kind,id:row.actor_id,
      ...(row.verification_ref?{verificationRef:row.verification_ref}:{})},
    source:row.source,noticeVersion:row.notice_version,
    noticeText:row.notice_text,recordedAt:new Date(row.recorded_at).toISOString()
  }));
  const view=evaluateMarketingConsent({
    scope,customerActive:true,complete:raw.rows.length<=500,events
  });
  return view.status==='OPTED_IN'&&view.eligible&&
    view.lastSource==='VERIFIED_CUSTOMER_ACTION'&&
    view.lastActorKind==='VERIFIED_CUSTOMER'&&view.lastDecision==='OPT_IN';
}
export type G11ScheduleReceipt=Readonly<{
  campaignId:string;status:'SCHEDULED_SAFE_OFF'|'ALREADY_SCHEDULED';
  selectedCount:number;queuedCount:number;suppressedCount:number;
  reservedMinor:string;sendingEnabled:false;
}>;
export async function scheduleG11VerifiedCampaign(
  shopId:string,ownerUserId:string,campaignId:string
):Promise<G11ScheduleReceipt>{
  return withG11MarketingWriteTx(shopId,async tx=>{
    const own=await tx.query(`
      SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
        AND active=true AND invite_revoked_at IS NULL AND role='OWNER'
    `,[shopId,ownerUserId]);
    if(own.rowCount!==1)throw new G11CampaignStoreError(403,'G11_OWNER_REQUIRED');
    const campaignResult=await tx.query<CampaignRow>(`
      SELECT * FROM g11_campaigns WHERE shop_id=$1 AND id=$2
      FOR UPDATE
    `,[shopId,campaignId]);
    const c=campaignResult.rows[0];
    if(!c||c.created_by!==ownerUserId)throw new G11CampaignStoreError(404,'G11_CAMPAIGN_NOT_FOUND');
    if(c.state==='SCHEDULED')return {campaignId,status:'ALREADY_SCHEDULED',
      selectedCount:0,queuedCount:0,suppressedCount:0,
      reservedMinor:String(c.reserved_minor),sendingEnabled:false};
    if(c.state!=='DRAFT'||!c.kill_switch||String(c.reserved_minor)!=='0')
      throw new G11CampaignStoreError(409,'G11_CAMPAIGN_NOT_DRAFT');
    const provider=await tx.query<{
      provider_account_id:string;approved_at:Date;unit_cost_minor:string
    }>(`
      SELECT provider_account_id,approved_at,unit_cost_minor::text
      FROM g11_marketing_provider_accounts
      WHERE shop_id=$1 AND channel=$2 AND active=true
        AND approved_at IS NOT NULL
      ORDER BY approved_at DESC LIMIT 1
    `,[shopId,c.channel]);
    const account=provider.rows[0];
    if(!account)throw new G11CampaignStoreError(409,'G11_PROVIDER_NOT_APPROVED');
    if(BigInt(account.unit_cost_minor)<=0n)
      throw new G11CampaignStoreError(409,'G11_PROVIDER_COST_UNKNOWN');
    const intelligence=await tx.query<Record<string,unknown>>(
      CUSTOMER_INTELLIGENCE_SQL,[shopId,c.window_days,c.segment,501,0]);
    const raw=intelligence.rows[0];
    const count=Number(raw?.total);
    if(!Number.isSafeInteger(count)||count<0||count>500||
       String(raw?.unlinked_invoices)!=='0'||
       String(raw?.unlinked_refunds)!=='0'||
       String(raw?.invalid_posted_credits)!=='0'||
       !Array.isArray(raw?.customers)||raw.customers.length!==count)
      throw new G11CampaignStoreError(409,'G11_RI03_COHORT_UNVERIFIED');
    const reservedPerJob=BigInt(account.unit_cost_minor);
    let reserved=0n,queued=0;
    for(const entry of raw.customers as Record<string,unknown>[]){
      const customerId=String(entry.id);
      if(entry.active!==true)continue;
      const result=await tx.query<{phone:string;active:boolean}>(`
        SELECT phone,active FROM customers WHERE shop_id=$1 AND id=$2
      `,[shopId,customerId]);
      const customer=result.rows[0];
      if(!customer?.active||!await g11RecipientIsVerified(tx,shopId,
        customerId,c.channel,c.purpose,account.provider_account_id,customer.phone))continue;
      if(BigInt(c.spent_minor)+reserved+reservedPerJob>BigInt(c.budget_minor))
        break; // exact cap; no partially reserved job
      const contactHash=g11ContactHash(customer.phone);
      const queuedJob=await tx.query(`
        INSERT INTO g11_campaign_jobs
          (shop_id,campaign_id,customer_id,verified_address_ref,delivery_key,
           reserved_minor,provider_account_id,contact_hmac,next_attempt_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$4,$8)
        ON CONFLICT(shop_id,campaign_id,customer_id) DO NOTHING
      `,[shopId,campaignId,customerId,contactHash,randomUUID().replaceAll('-',''),
        reservedPerJob.toString(),account.provider_account_id,c.starts_at]);
      if(queuedJob.rowCount===1){queued++;reserved+=reservedPerJob;}
    }
    await tx.query(`
      UPDATE g11_campaigns
      SET state='SCHEDULED',activation_approved_at=clock_timestamp(),
        provider_approved_at=$3,reserved_minor=$4
      WHERE shop_id=$1 AND id=$2 AND state='DRAFT' AND kill_switch=true
    `,[shopId,campaignId,account.approved_at,reserved.toString()]);
    return {campaignId,status:'SCHEDULED_SAFE_OFF',
      selectedCount:count,queuedCount:queued,suppressedCount:count-queued,
      reservedMinor:reserved.toString(),sendingEnabled:false};
  });
}
