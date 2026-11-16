/**
 * G11 M4 bounded durable queue. Customer proof is rechecked when leasing.
 * The shop-specific test runner is explicit and unavailable in production.
 * No invoice/stock/finance code is imported or called by this module.
 */
import {randomUUID} from 'node:crypto';
import {withG11MarketingWriteTx} from './g11-marketing-db.js';
import {g11RecipientIsVerified} from './g11-durable-schedule.js';
import {g11ContactHash} from './g11-verified-inbound.js';
import {G11CampaignStoreError} from './g11-campaign-store.js';
import {G11TestAdapter} from '../shared/g11-campaign-operations.js';
import {g11CheckDispatchPolicy} from '../shared/g11-dispatch-policy.js';
import {sendG11OfficialWhatsApp,g11OfficialMetaReady,g11OfficialSmsOrEmailDisabled} from './g11-official-provider-adapters.js';

type Lease=Readonly<{
  jobId:string;campaignId:string;shopId:string;leaseToken:string;
  channel:'SMS'|'WHATSAPP';accountId:string;recipientPhone:string;
  deliveryKey:string;locale:'bn'|'en';templateName:string;attempts:number;
}>;
export type G11DispatchResult=Readonly<{
  claimed:boolean;status:'OFF'|'EMPTY'|'TEST_ACCEPTED'|'ACCEPTED_PROVIDER'|
    'RETRY_SCHEDULED'|'UNKNOWN_ACCEPTANCE'|'SUPPRESSED'|'FAILED';
  jobId:string|null;realDeliveryConfirmed:false;
}>;
function safeTestMode():boolean{
  return process.env.G11_MARKETING_DISPOSABLE_TEST==='YES'&&
    process.env.NODE_ENV==='test'&&
    process.env.G11_REAL_MARKETING_SEND!=='true';
}
function liveGate():boolean{
  return g11OfficialMetaReady();
}
export function g11DispatchEnabled(mode:'TEST'|'OFFICIAL'):boolean{
  return mode==='TEST'?safeTestMode():liveGate();
}
export async function activateG11OfficialCampaign(
  shopId:string,campaignId:string
):Promise<void>{
  if(!liveGate())throw new G11CampaignStoreError(503,'G11_LIVE_SENDING_DISABLED');
  await withG11MarketingWriteTx(shopId,async tx=>{
    const campaign=await tx.query<{channel:string;state:string}>(`
      SELECT channel,state FROM g11_campaigns WHERE shop_id=$1 AND id=$2 FOR UPDATE
    `,[shopId,campaignId]);
    if(campaign.rows[0]?.state!=='SCHEDULED'||campaign.rows[0].channel!=='WHATSAPP')
      throw new G11CampaignStoreError(409,'G11_NOT_OFFICIALLY_SCHEDULED');
    const provider=await tx.query(`
      SELECT 1 FROM g11_marketing_provider_accounts
      WHERE shop_id=$1 AND channel='WHATSAPP' AND active
        AND approved_at IS NOT NULL LIMIT 1
    `,[shopId]);
    if(provider.rowCount!==1)
      throw new G11CampaignStoreError(409,'G11_PROVIDER_NOT_CERTIFIED');
    await tx.query(`
      UPDATE g11_campaigns SET kill_switch=false
      WHERE shop_id=$1 AND id=$2 AND state='SCHEDULED'
    `,[shopId,campaignId]);
  });
}

export async function claimG11DueJob(
  shopId:string,mode:'TEST'|'OFFICIAL'
):Promise<Lease|null>{
  if(!g11DispatchEnabled(mode))return null;
  return withG11MarketingWriteTx(shopId,async tx=>{
    const result=await tx.query<{
      id:string;campaign_id:string;customer_id:string;provider_account_id:string;
      contact_hmac:string;delivery_key:string;attempts:number;
      channel:'SMS'|'WHATSAPP';purpose:'PROMOTIONAL_OFFERS'|'LOYALTY_OFFERS';
      phone:string;locale:'bn'|'en';template_name:string;kill_switch:boolean;
      reserved_minor:string;
    }>(`
      SELECT j.id,j.campaign_id,j.customer_id,j.provider_account_id,
        j.contact_hmac,j.delivery_key,j.attempts,c.channel,c.purpose,
        u.phone,c.language AS locale,p.template_name,c.kill_switch,
        j.reserved_minor::text
      FROM g11_campaign_jobs j
      JOIN g11_campaigns c ON c.shop_id=j.shop_id AND c.id=j.campaign_id
      JOIN customers u ON u.shop_id=j.shop_id AND u.id=j.customer_id
      JOIN g11_marketing_provider_accounts p ON p.shop_id=j.shop_id
        AND p.channel=c.channel AND p.provider_account_id=j.provider_account_id
      WHERE j.shop_id=$1 AND j.status='QUEUED' AND j.attempts<5
        AND j.next_attempt_at<=clock_timestamp()
        AND c.state='SCHEDULED'
        AND (NOT c.kill_switch OR $2::boolean)
        AND ($2::boolean OR c.channel='WHATSAPP')
        AND c.starts_at<=clock_timestamp() AND c.ends_at>clock_timestamp()
        AND p.active AND p.approved_at IS NOT NULL AND u.active
      ORDER BY j.next_attempt_at,j.inserted_at,j.id
      LIMIT 1 FOR UPDATE OF j SKIP LOCKED
    `,[shopId,mode==='TEST']);
    const j=result.rows[0];
    if(!j)return null;
    if(mode==='OFFICIAL'){
      // All official sends require an explicit shop policy. Row locking is the
      // per-shop serialisation point for rate/budget checks across workers.
      const recentLease=await tx.query<{last_leased_at:Date|null}>(`
        SELECT last_leased_at FROM g11_campaign_jobs
        WHERE shop_id=$1 AND id=$2
      `,[shopId,j.id]);
      const policy=await tx.query<{
        enabled:boolean;send_start_minute:number;send_end_minute:number;
        max_attempts_per_minute:number;daily_budget_minor:string;
      }>(`
        SELECT enabled,send_start_minute,send_end_minute,
          max_attempts_per_minute,daily_budget_minor::text
        FROM g11_shop_dispatch_policy WHERE shop_id=$1 FOR UPDATE
      `,[shopId]);
      if(!policy.rows[0])return null;
      const counts=await tx.query<{
        recent:string;reserved:string;already_today:boolean;db_now:Date
      }>(`
        SELECT clock_timestamp() AS db_now,
          COUNT(*) FILTER(WHERE last_leased_at>
            clock_timestamp()-interval '60 seconds')::text AS recent,
          COALESCE(SUM(reserved_minor) FILTER(WHERE
            (last_leased_at AT TIME ZONE 'Asia/Dhaka')::date=
            (clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date),0)::text
            AS reserved,
          ($2::timestamptz IS NOT NULL AND
            ($2::timestamptz AT TIME ZONE 'Asia/Dhaka')::date=
            (clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date)
            AS already_today
        FROM g11_campaign_jobs WHERE shop_id=$1
      `,[shopId,recentLease.rows[0]?.last_leased_at??null]);
      const p=policy.rows[0],usage=counts.rows[0];
      if(!usage)return null;
      const decision=g11CheckDispatchPolicy({
        policy:{enabled:p.enabled,sendStartMinute:p.send_start_minute,
          sendEndMinute:p.send_end_minute,
          maxAttemptsPerMinute:p.max_attempts_per_minute,
          dailyBudgetMinor:String(p.daily_budget_minor)},
        now:new Date(usage.db_now),attemptsLastMinute:Number(usage.recent),
        reservedTodayMinor:String(usage.reserved),
        nextReservationMinor:usage.already_today?'0':String(j.reserved_minor)
      });
      if(!decision.allowed)return null;
    }
    // Stable lock order across channel-consent writer and dispatcher. No
    // external network call is performed while a DB transaction is open.
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',
      [shopId,j.customer_id]);
    const verified=!!j.contact_hmac &&
      j.contact_hmac===g11ContactHash(j.phone)&&
      await g11RecipientIsVerified(tx,shopId,j.customer_id,
        j.channel,j.purpose,j.provider_account_id,j.phone);
    if(!verified){
      await tx.query(`
        UPDATE g11_campaign_jobs SET status='SUPPRESSED',
          completed_at=clock_timestamp(),last_error_code='CONSENT_REVOKED'
        WHERE shop_id=$1 AND id=$2
      `,[shopId,j.id]);
      await tx.query(`
        UPDATE g11_campaigns SET reserved_minor=reserved_minor-
          (SELECT reserved_minor FROM g11_campaign_jobs WHERE shop_id=$1 AND id=$2)
        WHERE shop_id=$1 AND id=$3
      `,[shopId,j.id,j.campaign_id]);
      await tx.query(`
        INSERT INTO g11_campaign_delivery_events
          (shop_id,campaign_id,job_id,event_type,cost_minor,origin)
        VALUES($1,$2,$3,'SUPPRESSED',0,'SYSTEM')
      `,[shopId,j.campaign_id,j.id]);
      return null;
    }
    const leaseToken=randomUUID();
    await tx.query(mode==='OFFICIAL'?`
      UPDATE g11_campaign_jobs SET status='LEASED',lease_token=$3,
        attempts=attempts+1,lease_until=clock_timestamp()+interval '120 seconds',
        first_leased_at=COALESCE(first_leased_at,clock_timestamp()),
        last_leased_at=clock_timestamp()
      WHERE shop_id=$1 AND id=$2
    `:`
      UPDATE g11_campaign_jobs SET status='LEASED',lease_token=$3,
        attempts=attempts+1,lease_until=clock_timestamp()+interval '120 seconds'
      WHERE shop_id=$1 AND id=$2
    `,[shopId,j.id,leaseToken]);
    return {jobId:j.id,campaignId:j.campaign_id,shopId,
      leaseToken,channel:j.channel,accountId:j.provider_account_id,
      recipientPhone:j.phone,deliveryKey:j.delivery_key,
      locale:j.locale,templateName:j.template_name,attempts:j.attempts+1};
  });
}
/**
 * Narrow the cancellation / STOP race before crossing the external network
 * boundary. An already started provider request cannot be recalled; such
 * leases retain their evidence until a signed callback or operator review.
 */
export async function confirmG11OfficialLease(lease:Lease):Promise<boolean>{
  return withG11MarketingWriteTx(lease.shopId,async tx=>{
    const found=await tx.query<{
      customer_id:string;phone:string;state:string;kill_switch:boolean;
      status:string;send_started_at:Date|null;channel:'SMS'|'WHATSAPP';
      purpose:'PROMOTIONAL_OFFERS'|'LOYALTY_OFFERS';
      provider_account_id:string;contact_hmac:string;
      reserved_minor:string;
    }>(`
      SELECT j.customer_id,u.phone,j.status,j.send_started_at,c.state,c.kill_switch,
        c.channel,c.purpose,j.provider_account_id,j.contact_hmac,
        j.reserved_minor::text
      FROM g11_campaign_jobs j
      JOIN g11_campaigns c ON c.shop_id=j.shop_id AND c.id=j.campaign_id
      JOIN customers u ON u.shop_id=j.shop_id AND u.id=j.customer_id
      WHERE j.shop_id=$1 AND j.id=$2 AND j.lease_token=$3
      FOR UPDATE OF j
    `,[lease.shopId,lease.jobId,lease.leaseToken]);
    const job=found.rows[0];
    if(!job||job.status!=='LEASED'||job.send_started_at!==null)return false;
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',
      [lease.shopId,job.customer_id]);
    const allowed=job.state==='SCHEDULED'&&!job.kill_switch&&
      job.contact_hmac===g11ContactHash(job.phone)&&
      await g11RecipientIsVerified(tx,lease.shopId,job.customer_id,
        job.channel,job.purpose,job.provider_account_id,job.phone);
    if(allowed){
      // Atomic one-way fence: a second verifier must never issue another
      // external request for the same lease, including after worker replay.
      const started=await tx.query(`
        UPDATE g11_campaign_jobs SET send_started_at=clock_timestamp()
        WHERE shop_id=$1 AND id=$2 AND lease_token=$3
          AND status='LEASED' AND send_started_at IS NULL
      `,[lease.shopId,lease.jobId,lease.leaseToken]);
      if(started.rowCount!==1)
        throw new G11CampaignStoreError(409,'G11_SEND_ALREADY_STARTED');
      return true;
    }
    await tx.query(`
      UPDATE g11_campaign_jobs SET status='SUPPRESSED',
        completed_at=clock_timestamp(),lease_token=NULL,lease_until=NULL,
        last_error_code='FINAL_PRE_SEND_CHECK_FAILED'
      WHERE shop_id=$1 AND id=$2 AND lease_token=$3
    `,[lease.shopId,lease.jobId,lease.leaseToken]);
    const updated=await tx.query(`
      UPDATE g11_campaigns SET reserved_minor=reserved_minor-$3::bigint
      WHERE shop_id=$1 AND id=$2 AND reserved_minor >= $3::bigint
    `,[lease.shopId,lease.campaignId,job.reserved_minor]);
    if(updated.rowCount!==1)
      throw new G11CampaignStoreError(409,'G11_RESERVATION_INTEGRITY');
    await tx.query(`
      INSERT INTO g11_campaign_delivery_events
        (shop_id,campaign_id,job_id,event_type,cost_minor,origin)
      VALUES($1,$2,$3,'SUPPRESSED',0,'SYSTEM')
    `,[lease.shopId,lease.campaignId,lease.jobId]);
    return false;
  });
}
type SendOutcome=
  |Readonly<{kind:'ACCEPTED';messageId:string;test:boolean}>
  |Readonly<{kind:'RETRYABLE_REJECTED';code:string}>
  |Readonly<{kind:'DEFINITIVE_REJECTED';code:string}>
  |Readonly<{kind:'UNKNOWN_ACCEPTANCE';code:string}>;async function officialWhatsAppSend(j:Lease):Promise<SendOutcome>{
  if(j.channel!=='WHATSAPP')return g11OfficialSmsOrEmailDisabled();
  return sendG11OfficialWhatsApp({
    shopId:j.shopId,accountId:j.accountId,recipientPhone:j.recipientPhone,
    deliveryKey:j.deliveryKey,locale:j.locale,templateName:j.templateName
  });
}
export async function finalizeG11Dispatch(
  lease:Lease,outcome:SendOutcome
):Promise<G11DispatchResult>{
  return withG11MarketingWriteTx(lease.shopId,async tx=>{
    const q=await tx.query<{status:string;attempts:number;send_started_at:Date|null}>(`
      SELECT status,attempts,send_started_at FROM g11_campaign_jobs
      WHERE shop_id=$1 AND id=$2 AND lease_token=$3 FOR UPDATE
    `,[lease.shopId,lease.jobId,lease.leaseToken]);
    const row=q.rows[0];
    if(!row||row.status!=='LEASED')
      throw new G11CampaignStoreError(409,'G11_LEASE_FENCING_FAILED');
    if(outcome.kind==='ACCEPTED'){
      await tx.query(`
        UPDATE g11_campaign_jobs SET status='AWAITING_RECEIPT',
          provider_message_id=$3,lease_token=NULL,lease_until=NULL,
          last_error_code=NULL
        WHERE shop_id=$1 AND id=$2
      `,[lease.shopId,lease.jobId,outcome.messageId]);
      await tx.query(`
        INSERT INTO g11_campaign_delivery_events
          (shop_id,campaign_id,job_id,event_type,cost_minor,origin)
        VALUES($1,$2,$3,'ATTEMPTED',0,$4)
      `,[lease.shopId,lease.campaignId,lease.jobId,
        outcome.test?'TEST':'VERIFIED_PROVIDER']);
      return {claimed:true,status:outcome.test?'TEST_ACCEPTED':'ACCEPTED_PROVIDER',
        jobId:lease.jobId,realDeliveryConfirmed:false};
    }
    // Once a provider boundary was crossed, even an apparently retryable
    // reply must not allow an automatic second accepted provider request.
    const retryable=outcome.kind==='RETRYABLE_REJECTED'&&
      row.send_started_at===null&&row.attempts<5;
    const ambiguous=outcome.kind==='UNKNOWN_ACCEPTANCE'||
      (outcome.kind==='RETRYABLE_REJECTED'&&row.send_started_at!==null);
    const next=retryable?'QUEUED':ambiguous?'UNKNOWN_ACCEPTANCE':'FAILED';
    const delay=Math.min(3600,60*2**row.attempts);
    await tx.query(`
      UPDATE g11_campaign_jobs SET status=$3,lease_token=NULL,lease_until=NULL,
        last_error_code=$4,next_attempt_at=clock_timestamp()+($5::int*interval '1 second'),
        completed_at=CASE WHEN $3='FAILED' THEN clock_timestamp() ELSE NULL END
      WHERE shop_id=$1 AND id=$2
    `,[lease.shopId,lease.jobId,next,outcome.code,delay]);
    return {claimed:true,status:retryable?'RETRY_SCHEDULED':
      next==='FAILED'?'FAILED':'UNKNOWN_ACCEPTANCE',
      jobId:lease.jobId,realDeliveryConfirmed:false};
  });
}
/** Expired leases are ambiguous: a provider may have accepted the message
 * before a worker crash. Never automatically retry a stale lease.
 */
export async function reconcileG11ExpiredLeases(
  shopId:string,mode:'TEST'|'OFFICIAL'
):Promise<number>{
  if(!g11DispatchEnabled(mode))return 0;
  return withG11MarketingWriteTx(shopId,async tx=>{
    const updated=await tx.query(`
      UPDATE g11_campaign_jobs SET status='UNKNOWN_ACCEPTANCE',
        lease_token=NULL,lease_until=NULL,last_error_code='LEASE_EXPIRED_UNKNOWN'
      WHERE shop_id=$1 AND status='LEASED'
        AND lease_until<clock_timestamp() RETURNING id
    `,[shopId]);
    return updated.rowCount??0;
  });
}

/** This function is intentionally NOT a POS request handler or cron by default. */
export async function runG11DispatchOnce(
  shopId:string,mode:'TEST'|'OFFICIAL'
):Promise<G11DispatchResult>{
  if(!g11DispatchEnabled(mode))return {
    claimed:false,status:'OFF',jobId:null,realDeliveryConfirmed:false};
  const lease=await claimG11DueJob(shopId,mode);
  if(!lease)return {claimed:false,status:'EMPTY',jobId:null,realDeliveryConfirmed:false};
  if(mode==='OFFICIAL'&&!await confirmG11OfficialLease(lease))
    return {claimed:true,status:'SUPPRESSED',jobId:lease.jobId,realDeliveryConfirmed:false};
  let outcome:SendOutcome;
  if(mode==='TEST'){
    const adapter=new G11TestAdapter(true);
    try{
      const result=await adapter.send({
        deliveryKey:lease.deliveryKey,channel:lease.channel,
        verifiedRecipientRef:'TEST_'+lease.deliveryKey,
        approvedTemplateId:'TEST_'+lease.templateName,locale:lease.locale
      });
      outcome={kind:'ACCEPTED',messageId:result.providerMessageRef,test:true};
    }catch{outcome={kind:'RETRYABLE_REJECTED',code:'TEST_REJECTED'};}
  }else outcome=await officialWhatsAppSend(lease);
  return finalizeG11Dispatch(lease,outcome);
}
