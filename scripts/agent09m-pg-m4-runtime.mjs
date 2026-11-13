/** Disposable PG18 G11 M4 integration: NO external messaging/network, no production data. */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';
if(process.env.G11M_DISPOSABLE_PG18!=='YES'||process.env.NODE_ENV!=='test')
  throw Error('G11M4_REQUIRES_DISPOSABLE_QA');
process.env.DATABASE_URL='postgres://ozzyl_app@127.0.0.1:55679/ozzyl_billing';
process.env.DATABASE_OWNER_URL='postgres://ozzyl_owner@127.0.0.1:55679/ozzyl_billing';
process.env.G11_MARKETING_WRITER_DATABASE_URL=
  'postgres://g11m_executor@127.0.0.1:55679/ozzyl_billing';
process.env.G11_CONTACT_HMAC_KEY='Q'.repeat(48);
process.env.G11_MARKETING_DISPOSABLE_TEST='YES';
process.env.G11_REAL_MARKETING_SEND='false';
const owner=new pg.Client({host:'127.0.0.1',port:55679,database:'ozzyl_billing',user:'ozzyl_owner'});
let stage='connect';
try{
  await owner.connect();
  const shops=await owner.query(`
    SELECT id,owner_user_id FROM shops WHERE name='G11M Synthetic' ORDER BY slug`);
  assert.equal(shops.rowCount,2);
  const [a,b]=shops.rows;
  const phone='+8801712345501',customerId=randomUUID();
  stage='fixtures';
  await owner.query(`INSERT INTO customers(id,shop_id,name,phone,active)
    VALUES($1,$2,'Verified QA Buyer',$3,true)`,[customerId,a.id,phone]);
  const providerId='qa_wa_account_001';
  await owner.query(`
    INSERT INTO g11_marketing_provider_accounts
      (shop_id,channel,provider,provider_account_id,template_name,template_language,
       unit_cost_minor,approved_at,active)
    VALUES($1,'WHATSAPP','WHATSAPP_BUSINESS',$2,'approved_test_template','bn',
      50,clock_timestamp(),true)
  `,[a.id,providerId]);
  for(let n=1;n<=2;n++){
    await owner.query(`
      INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,
        total_minor,paid_minor,customer_id)
      VALUES($1,$2,$3,'POSTED',5000,0,$4)
    `,[a.id,10000+n,a.owner_user_id,customerId]);
  }
  const {persistG11VerifiedInbound}=await import('../src/g11-verified-inbound.ts');
  const {reviewG11CampaignDraft}=await import('../shared/g11-campaign-draft.ts');
  const {saveG11CampaignDraft}=await import('../src/g11-campaign-store.ts');
  const {scheduleG11VerifiedCampaign,g11RecipientIsVerified}=await import(
    '../src/g11-durable-schedule.ts');
  const {runG11DispatchOnce,claimG11DueJob,finalizeG11Dispatch,
    reconcileG11ExpiredLeases}=await import(
    '../src/g11-durable-worker.ts');
  const {recordG11SignedDeliveryStatus}=await import('../src/g11-signed-delivery.ts');
  const {withG11MarketingWriteTx}=await import('../src/g11-marketing-db.ts');
  const digest=createHash('sha256').update('signed-qa-payload').digest('hex');
  const providerMessage='wamid.TEST_PROVIDER_INBOUND_001';
  const inbound={shopId:a.id,channel:'WHATSAPP',providerAccountId:providerId,
    providerEventId:providerMessage,fromPhone:phone.slice(1),
    body:'YES PROMO ozzyl-consent-bn-v1',signatureDigest:digest};
  stage='verified-consent';
  const first=await persistG11VerifiedInbound(inbound);
  assert.equal(first.status,'RECORDED');assert.equal(first.action,'OPT_IN_PROMO');
  const duplicate=await persistG11VerifiedInbound(inbound);
  assert.equal(duplicate.status,'REPLAY');
  await assert.rejects(
    persistG11VerifiedInbound({...inbound,body:'STOP'}),
    e=>e?.code==='G11_PROVIDER_REPLAY_CONFLICT');
  const consent=await owner.query(`
    SELECT decision,actor_kind,source,channel,revision::text AS revision
    FROM marketing_consent_events WHERE shop_id=$1 AND customer_id=$2
  `,[a.id,customerId]);
  assert.equal(consent.rowCount,1);
  assert.equal(consent.rows[0].actor_kind,'VERIFIED_CUSTOMER');
  assert.equal(consent.rows[0].source,'VERIFIED_CUSTOMER_ACTION');
  assert.equal(consent.rows[0].channel,'WHATSAPP');
  const eligibility=await withG11MarketingWriteTx(a.id,async tx=>
    g11RecipientIsVerified(tx,a.id,customerId,'WHATSAPP',
      'PROMOTIONAL_OFFERS',providerId,phone));
  assert.equal(eligibility,true);
  stage='schedule';
  const draft=reviewG11CampaignDraft({
    shopId:a.id,kind:'SEASONAL',channel:'WHATSAPP',
    purpose:'PROMOTIONAL_OFFERS',segment:'repeat',windowDays:30,
    language:'bn',title:'Verified Shop Test Offer',
    body:'Verified QA campaign with opt-in and safe-off dispatch only.',
    productId:null,startsAt:'2026-11-01T08:00:00+06:00',
    endsAt:'2026-12-01T08:00:00+06:00',
    estimatedUnitCostMinor:'50',budgetMinor:'100'
  });
  stage='verified-preview';
  process.env.G11_PREVIEW_VERIFIED_ENABLED='YES';
  const {getG11ServerCampaignPreview}=await import(
    '../src/g11-campaign-preview-service.ts');
  const preview=await getG11ServerCampaignPreview(a.id,a.owner_user_id,draft);
  assert.equal(preview.source,'RI03_AND_RI07');
  assert.equal(preview.eligibleCount,'1');
  assert.equal(preview.suppressedCount,'0');
  assert.equal(preview.sendingEnabled,false);
  assert.equal(preview.estimatedCostMinor,'50');
  stage='schedule';
  const campaign=await saveG11CampaignDraft(a.id,a.owner_user_id,draft,randomUUID());
  assert.equal(campaign.campaign.killSwitch,true);
  const scheduled=await scheduleG11VerifiedCampaign(a.id,a.owner_user_id,campaign.campaign.id);
  assert.equal(scheduled.status,'SCHEDULED_SAFE_OFF');
  assert.equal(scheduled.selectedCount,1);
  assert.equal(scheduled.queuedCount,1);
  assert.equal(scheduled.reservedMinor,'50');
  assert.equal(scheduled.sendingEnabled,false);
  assert.equal((await scheduleG11VerifiedCampaign(
    a.id,a.owner_user_id,campaign.campaign.id)).status,'ALREADY_SCHEDULED');
  await assert.rejects(scheduleG11VerifiedCampaign(
    a.id,b.owner_user_id,campaign.campaign.id),e=>e?.code==='G11_OWNER_REQUIRED');
  stage='test-dispatch';
  const testResult=await runG11DispatchOnce(a.id,'TEST');
  assert.equal(testResult.status,'TEST_ACCEPTED');
  assert.equal(testResult.realDeliveryConfirmed,false);
  assert.equal((await runG11DispatchOnce(a.id,'TEST')).status,'EMPTY');
  const notProvider=await owner.query(`
    SELECT COUNT(*)::int AS n FROM g11_campaign_delivery_events
    WHERE shop_id=$1 AND campaign_id=$2 AND origin='VERIFIED_PROVIDER'
      AND event_type='DELIVERED'
  `,[a.id,campaign.campaign.id]);
  assert.equal(notProvider.rows[0].n,0);
  stage='provider-delivery-synthetic';
  const deliveryCampaign=await saveG11CampaignDraft(
    a.id,a.owner_user_id,draft,randomUUID());
  const secondSchedule=await scheduleG11VerifiedCampaign(
    a.id,a.owner_user_id,deliveryCampaign.campaign.id);
  assert.equal(secondSchedule.queuedCount,1);
  const lease=await claimG11DueJob(a.id,'TEST');
  assert.ok(lease&&lease.jobId);
  const wamid='wamid.QA_ACCEPTED_MESSAGE_123456789';
  const posted=await finalizeG11Dispatch(lease,{
    kind:'ACCEPTED',messageId:wamid,test:false
  });
  assert.equal(posted.status,'ACCEPTED_PROVIDER');
  assert.equal(posted.realDeliveryConfirmed,false);
  const signedStatus={shopId:a.id,providerAccountId:providerId,
    providerMessageId:wamid,status:'delivered',
    providerTimestamp:'1794576000',verifiedPayloadDigest:digest};
  const delivered=await recordG11SignedDeliveryStatus(signedStatus);
  assert.equal(delivered.deliveryConfirmed,true);
  assert.equal(delivered.actualProviderCostMinor,null);
  const replayStatus=await recordG11SignedDeliveryStatus(signedStatus);
  assert.equal(replayStatus.recorded,false);
  const outOfOrder=await recordG11SignedDeliveryStatus({
    ...signedStatus,status:'failed',providerTimestamp:'1794577000'
  });
  assert.equal(outOfOrder.deliveryConfirmed,true);
  const ledger=await owner.query(`
    SELECT j.status,e.origin,e.event_type,e.verified_cost_minor
    FROM g11_campaign_jobs j JOIN g11_campaign_delivery_events e
      ON e.shop_id=j.shop_id AND e.job_id=j.id
    WHERE j.shop_id=$1 AND j.id=$2 AND e.event_type='DELIVERED'
  `,[a.id,lease.jobId]);
  assert.equal(ledger.rowCount,1);
  assert.equal(ledger.rows[0].status,'DONE');
  assert.equal(ledger.rows[0].origin,'VERIFIED_PROVIDER');
  assert.equal(ledger.rows[0].verified_cost_minor,null);
  stage='retry-fencing';
  const retryCampaign=await saveG11CampaignDraft(a.id,a.owner_user_id,
    draft,randomUUID());
  const retrySchedule=await scheduleG11VerifiedCampaign(
    a.id,a.owner_user_id,retryCampaign.campaign.id);
  assert.equal(retrySchedule.queuedCount,1);
  const retryLease=await claimG11DueJob(a.id,'TEST');
  assert.ok(retryLease);
  const retry=await finalizeG11Dispatch(retryLease,{
    kind:'RETRYABLE_REJECTED',code:'HTTP_429'
  });
  assert.equal(retry.status,'RETRY_SCHEDULED');
  assert.equal((await claimG11DueJob(a.id,'TEST')),null);
  await assert.rejects(finalizeG11Dispatch(retryLease,{
    kind:'ACCEPTED',messageId:'wamid.REPLAY_ATTEMPT_123456',test:false
  }),e=>e?.code==='G11_LEASE_FENCING_FAILED');
  const retryState=await owner.query(`
    SELECT status,attempts FROM g11_campaign_jobs
    WHERE shop_id=$1 AND id=$2
  `,[a.id,retryLease.jobId]);
  assert.equal(retryState.rows[0].status,'QUEUED');
  assert.equal(retryState.rows[0].attempts,1);
  stage='expired-lease';
  const expiredCampaign=await saveG11CampaignDraft(a.id,a.owner_user_id,
    draft,randomUUID());
  await scheduleG11VerifiedCampaign(a.id,a.owner_user_id,
    expiredCampaign.campaign.id);
  const stale=await claimG11DueJob(a.id,'TEST');
  assert.ok(stale);
  await owner.query(`UPDATE g11_campaign_jobs SET lease_until=clock_timestamp()-interval '1 minute'
    WHERE shop_id=$1 AND id=$2`,[a.id,stale.jobId]);
  assert.equal(await reconcileG11ExpiredLeases(a.id,'TEST'),1);
  const unknown=await owner.query(`SELECT status FROM g11_campaign_jobs
    WHERE shop_id=$1 AND id=$2`,[a.id,stale.jobId]);
  assert.equal(unknown.rows[0].status,'UNKNOWN_ACCEPTANCE');
  await assert.rejects(finalizeG11Dispatch(stale,{
    kind:'ACCEPTED',messageId:'wamid.STALE_ACCEPTED_12345',test:false
  }),e=>e?.code==='G11_LEASE_FENCING_FAILED');
  stage='stop';
  const stop=await persistG11VerifiedInbound({
    ...inbound,providerEventId:'wamid.TEST_STOP_SIGNED_002',body:'STOP'});
  assert.equal(stop.status,'RECORDED');
  assert.equal((await persistG11VerifiedInbound({
    ...inbound,providerEventId:'wamid.TEST_STOP_SIGNED_002',body:'STOP'})).status,'REPLAY');
  const afterStop=await withG11MarketingWriteTx(a.id,async tx=>
    g11RecipientIsVerified(tx,a.id,customerId,'WHATSAPP',
      'PROMOTIONAL_OFFERS',providerId,phone));
  assert.equal(afterStop,false);
  const stopHistory=await owner.query(`
    SELECT purpose,decision FROM marketing_consent_events
      WHERE shop_id=$1 AND customer_id=$2 AND decision='UNSUBSCRIBE'
  `,[a.id,customerId]);
  assert.equal(stopHistory.rowCount,2);
  stage='cross-shop';
  await assert.rejects(persistG11VerifiedInbound({
    ...inbound,shopId:b.id,providerEventId:'wamid.TEST_OTHER_SHOP_003'}),
    e=>e?.code==='G11_PROVIDER_ACCOUNT_UNBOUND');
  await assert.rejects(recordG11SignedDeliveryStatus({
    shopId:b.id,providerAccountId:providerId,
    providerMessageId:'wamid.TEST_OTHER_SHOP_009',
    status:'delivered',providerTimestamp:'1794576000',
    verifiedPayloadDigest:digest
  }),e=>e?.code==='G11_PROVIDER_ACCOUNT_UNBOUND');
  stage='deny-app-privilege';
  const app=new pg.Client({host:'127.0.0.1',port:55679,database:'ozzyl_billing',user:'ozzyl_app'});
  await app.connect();
  try{
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.shop_id',$1,true)",[a.id]);
    await assert.rejects(app.query(`
      INSERT INTO g11_marketing_verified_channel_events(shop_id,customer_id,
        channel,provider_account_id,provider_event_id,contact_hmac,action,signature_digest)
      VALUES($1,$2,'WHATSAPP',$3,'tamper-event','a','STOP',$4)
    `,[a.id,customerId,providerId,digest]),/permission denied/);
    await app.query('ROLLBACK');
  }finally{await app.end();}
  const {pool}=await import('../src/db.ts');
  await pool.end();
  console.log('G11M4 real PG18 PASS: verified inbound opt-in/STOP, RI07 immutable evidence, idempotency, schedule, budget, synthetic dispatch, cross-shop and ordinary-role denies. Real sending OFF.');
}catch(error){
  console.error('G11M4 PG18 FAIL ['+stage+'] '+String(error?.stack??error));
  process.exitCode=1;
}finally{await owner.end().catch(()=>undefined);}
