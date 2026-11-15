/**
 * G11 campaign cancellation. This module is intentionally not part of invoice,
 * payment, stock or finance writers. Queued jobs are terminally suppressed; a
 * leased job may already have reached its provider and is never declared unsent.
 */
import {withG11MarketingWriteTx} from './g11-marketing-db.js';
import {G11CampaignStoreError} from './g11-campaign-store.js';

export type G11CancelReceipt=Readonly<{
  campaignId:string;status:'CANCELLED'|'ALREADY_CANCELLED';
  suppressedQueuedCount:number;releasedReservedMinor:string;
  inFlightCount:number;sendingEnabled:false;
}>;
type Campaign={state:string;created_by:string;reserved_minor:string};
type Suppressed={id:string;reserved_minor:string};

export async function cancelG11Campaign(
  shopId:string,ownerId:string,campaignId:string
):Promise<G11CancelReceipt>{
  return withG11MarketingWriteTx(shopId,async tx=>{
    const member=await tx.query(`
      SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
        AND role='OWNER' AND active=true AND invite_revoked_at IS NULL
    `,[shopId,ownerId]);
    if(member.rowCount!==1)throw new G11CampaignStoreError(403,'G11_OWNER_REQUIRED');
    const found=await tx.query<Campaign>(`
      SELECT state,created_by,reserved_minor::text FROM g11_campaigns
      WHERE shop_id=$1 AND id=$2 FOR UPDATE
    `,[shopId,campaignId]);
    const campaign=found.rows[0];
    if(!campaign||campaign.created_by!==ownerId)
      throw new G11CampaignStoreError(404,'G11_CAMPAIGN_NOT_FOUND');
    if(campaign.state==='CANCELLED')return {campaignId,
      status:'ALREADY_CANCELLED',suppressedQueuedCount:0,
      releasedReservedMinor:'0',inFlightCount:0,sendingEnabled:false};
    if(!['SCHEDULED','PAUSED'].includes(campaign.state))
      throw new G11CampaignStoreError(409,'G11_CAMPAIGN_NOT_CANCELLABLE');

    // Lock campaign first, as scheduler does. Already-claimed leases are NOT
    // rewritten: a provider may have accepted one before the cancellation.
    const rows=await tx.query<Suppressed>(`
      UPDATE g11_campaign_jobs SET status='SUPPRESSED',
        completed_at=clock_timestamp(),last_error_code='CAMPAIGN_CANCELLED'
      WHERE shop_id=$1 AND campaign_id=$2 AND status='QUEUED'
      RETURNING id,reserved_minor::text
    `,[shopId,campaignId]);
    const released=rows.rows.reduce((n,row)=>n+BigInt(row.reserved_minor),0n);
    if(BigInt(campaign.reserved_minor)<released)
      throw new G11CampaignStoreError(409,'G11_CAMPAIGN_RESERVATION_INTEGRITY');
    await tx.query(`
      INSERT INTO g11_campaign_delivery_events
        (shop_id,campaign_id,job_id,event_type,cost_minor,origin)
      SELECT shop_id,campaign_id,id,'SUPPRESSED',0,'SYSTEM'
      FROM g11_campaign_jobs WHERE shop_id=$1 AND campaign_id=$2
        AND status='SUPPRESSED' AND last_error_code='CAMPAIGN_CANCELLED'
        AND NOT EXISTS(
          SELECT 1 FROM g11_campaign_delivery_events e
          WHERE e.shop_id=$1 AND e.job_id=g11_campaign_jobs.id
            AND e.event_type='SUPPRESSED')
    `,[shopId,campaignId]);
    await tx.query(`
      UPDATE g11_campaigns SET state='CANCELLED',kill_switch=true,
        reserved_minor=reserved_minor-$3::bigint
      WHERE shop_id=$1 AND id=$2
    `,[shopId,campaignId,released.toString()]);
    const inFlight=await tx.query<{n:string}>(`
      SELECT COUNT(*)::text AS n FROM g11_campaign_jobs
      WHERE shop_id=$1 AND campaign_id=$2
        AND status IN ('LEASED','AWAITING_RECEIPT','UNKNOWN_ACCEPTANCE')
    `,[shopId,campaignId]);
    return {campaignId,status:'CANCELLED',
      suppressedQueuedCount:rows.rowCount??0,
      releasedReservedMinor:released.toString(),
      inFlightCount:Number(inFlight.rows[0]?.n??'0'),sendingEnabled:false};
  });
}
