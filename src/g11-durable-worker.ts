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
  return process.env.G11_REAL_MARKETING_SEND==='true'&&
    process.env.NODE_ENV==='production'&&
    typeof process.env.G11_WHATSAPP_ACCESS_TOKEN==='string'&&
    process.env.G11_WHATSAPP_ACCESS_TOKEN.length>=32&&
    typeof process.env.G11_WHATSAPP_APP_SECRET==='string'&&
    process.env.G11_WHATSAPP_APP_SECRET.length>=32;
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
    }>(`
      SELECT j.id,j.campaign_id,j.customer_id,j.provider_account_id,
        j.contact_hmac,j.delivery_key,j.attempts,c.channel,c.purpose,
        u.phone,c.language AS locale,p.template_name,c.kill_switch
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
    await tx.query(`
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
type SendOutcome=
  |Readonly<{kind:'ACCEPTED';messageId:string;test:boolean}>
  |Readonly<{kind:'RETRYABLE_REJECTED';code:string}>
  |Readonly<{kind:'DEFINITIVE_REJECTED';code:string}>
  |Readonly<{kind:'UNKNOWN_ACCEPTANCE';code:string}>;
async function officialWhatsAppSend(j:Lease):Promise<SendOutcome>{
  if(!liveGate()||j.channel!=='WHATSAPP')return {
    kind:'UNKNOWN_ACCEPTANCE',code:'PROVIDER_NOT_ENABLED'};
  const token=process.env.G11_WHATSAPP_ACCESS_TOKEN!;
  const accounts=process.env.G11_WHATSAPP_ACCOUNT_BINDINGS??'[]';
  let matches=false;
  try{
    const parsed=JSON.parse(accounts) as {shopId?:string;phoneNumberId?:string}[];
    matches=Array.isArray(parsed)&&parsed.some(x=>
      x.shopId===j.shopId&&x.phoneNumberId===j.accountId);
  }catch{/* deny */}
  if(!matches)return {kind:'UNKNOWN_ACCEPTANCE',code:'ACCOUNT_BINDING_MISSING'};
  const endpoint='https://graph.facebook.com/v26.0/'+encodeURIComponent(j.accountId)+'/messages';
  try{
    const response=await fetch(endpoint,{
      method:'POST',signal:AbortSignal.timeout(9000),
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:JSON.stringify({
        messaging_product:'whatsapp',recipient_type:'individual',
        to:j.recipientPhone.replace(/^\+/,''),type:'template',
        template:{name:j.templateName,language:{code:j.locale==='bn'?'bn':'en_US'}},
        biz_opaque_callback_data:j.deliveryKey
      })
    });
    if(!response.ok){
      if([408,429].includes(response.status))return {
        kind:'RETRYABLE_REJECTED',code:'HTTP_'+response.status};
      if([400,401,403,404].includes(response.status))return {
        kind:'DEFINITIVE_REJECTED',code:'HTTP_'+response.status};
      return {kind:'UNKNOWN_ACCEPTANCE',code:'HTTP_UNKNOWN'};
    }
    const body=await response.json() as {messages?:{id?:string}[]};
    const id=body.messages?.[0]?.id;
    if(!id||!/^wamid\.[A-Za-z0-9._:-]{8,150}$/.test(id))
      return {kind:'UNKNOWN_ACCEPTANCE',code:'PROVIDER_RECEIPT_INVALID'};
    return {kind:'ACCEPTED',messageId:id,test:false};
  }catch{return {kind:'UNKNOWN_ACCEPTANCE',code:'NETWORK_UNKNOWN'};}
}
export async function finalizeG11Dispatch(
  lease:Lease,outcome:SendOutcome
):Promise<G11DispatchResult>{
  return withG11MarketingWriteTx(lease.shopId,async tx=>{
    const q=await tx.query<{status:string;attempts:number}>(`
      SELECT status,attempts FROM g11_campaign_jobs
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
    const retryable=outcome.kind==='RETRYABLE_REJECTED'&&row.attempts<5;
    const next=retryable?'QUEUED':outcome.kind==='UNKNOWN_ACCEPTANCE'?
      'UNKNOWN_ACCEPTANCE':'FAILED';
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
