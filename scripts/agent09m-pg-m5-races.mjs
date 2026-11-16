/**
 * Source-only local PG18 G11 M5 concurrency proof.
 * Run AFTER M3 baseline/runtime, M4 and M5 acceptance on a disposable DB.
 * It never calls an outbound provider or activates live marketing.
 */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';
import Fastify from 'fastify';

if(process.env.G11M_DISPOSABLE_PG18!=='YES'||process.env.NODE_ENV!=='test')
  throw Error('G11_M5_RACES_DISPOSABLE_ONLY');
process.env.DATABASE_URL='postgres://ozzyl_app@127.0.0.1:55679/ozzyl_billing';
process.env.DATABASE_OWNER_URL='postgres://ozzyl_owner@127.0.0.1:55679/ozzyl_billing';
process.env.G11_MARKETING_WRITER_DATABASE_URL=
  'postgres://g11m_executor@127.0.0.1:55679/ozzyl_billing';
process.env.G11_CONTACT_HMAC_KEY='Q'.repeat(48);
process.env.G11_REAL_MARKETING_SEND='false';

const owner=new pg.Client({host:'127.0.0.1',port:55679,
  database:'ozzyl_billing',user:'ozzyl_owner'});
const digest=createHash('sha256').update('G11M_SYNTHETIC_RACE_QA').digest('hex');
const accountId='qa_wa_account_001';
let stage='connect';
let checks=0;
const check=(condition,message)=>{assert.ok(condition,message);checks++;};
async function retrySerialization(operation){
  for(let attempt=0;attempt<5;attempt++){
    try{return await operation();}
    catch(error){
      if(error?.code!=='40001'&&error?.code!=='40P01')throw error;
    }
  }
  throw Error('G11_CONCURRENCY_RETRY_EXHAUSTED');
}
try{
  await owner.connect();
  const version=Number((await owner.query('SHOW server_version_num')).rows[0].server_version_num);
  check(version>=180000&&version<190000,'PG18 only');
  const shops=(await owner.query(
    "SELECT id,owner_user_id FROM shops WHERE name='G11M Synthetic' ORDER BY slug")).rows;
  check(shops.length===2,'two synthetic shops required');
  const shop=shops[0];
  const {persistG11VerifiedInbound}=await import('../src/g11-verified-inbound.ts');
  const {g11ContactHash}=await import('../src/g11-verified-inbound.ts');
  const {reviewG11CampaignDraft}=await import('../shared/g11-campaign-draft.ts');
  const {saveG11CampaignDraft}=await import('../src/g11-campaign-store.ts');
  const {cancelG11Campaign}=await import('../src/g11-campaign-control.ts');
  const {confirmG11OfficialLease,finalizeG11Dispatch,
    reconcileG11ExpiredLeases}=await import('../src/g11-durable-worker.ts');
  const {registerG11MarketingScheduleRoutes}=await import(
    '../src/g11-marketing-schedule-routes.ts');

  async function createCase(index){
    const customerId=randomUUID();
    const phone='+880171234'+String(1000+Math.floor(Math.random()*8000));
    await owner.query("INSERT INTO customers(id,shop_id,name,phone,active) VALUES($1,$2,$3,$4,true)",
      [customerId,shop.id,'Synthetic G11 Race Buyer '+index,phone]);
    const opted=await persistG11VerifiedInbound({
      shopId:shop.id,channel:'WHATSAPP',providerAccountId:accountId,
      providerEventId:'wamid.G11M_OPTIN_RACE_'+index+'_'+randomUUID().slice(0,8),
      fromPhone:phone.slice(1),body:'YES PROMO ozzyl-consent-bn-v1',
      signatureDigest:digest
    });
    check(opted.status==='RECORDED','signed opt-in fixture');
    const draft=reviewG11CampaignDraft({
      shopId:shop.id,kind:'SEASONAL',channel:'WHATSAPP',
      purpose:'PROMOTIONAL_OFFERS',segment:'repeat',windowDays:30,
      language:'bn',title:'Concurrent verification QA '+index,
      body:'Synthetic approved provider boundary; real delivery never enabled.',
      productId:null,
      startsAt:new Date(Date.now()-60_000+6*3600_000).toISOString().slice(0,19)+'+06:00',
      endsAt:new Date(Date.now()+86400000+6*3600_000).toISOString().slice(0,19)+'+06:00',
      estimatedUnitCostMinor:'50',budgetMinor:'500'
    });
    const saved=await saveG11CampaignDraft(shop.id,shop.owner_user_id,draft,randomUUID());
    const id=saved.campaign.id,jobId=randomUUID(),leaseToken=randomUUID();
    await owner.query(
      "UPDATE g11_campaigns SET state='SCHEDULED',kill_switch=false, "+
      "activation_approved_at=clock_timestamp(),provider_approved_at=clock_timestamp(), "+
      "reserved_minor=50 WHERE shop_id=$1 AND id=$2",
      [shop.id,id]);
    const deliveryKey=randomUUID().replaceAll('-','');
    await owner.query(
      "INSERT INTO g11_campaign_jobs "+
      "(id,shop_id,campaign_id,customer_id,verified_address_ref,delivery_key,"+
      "reserved_minor,status,attempts,lease_until,lease_token,provider_account_id,"+
      "contact_hmac,first_leased_at,last_leased_at) "+
      "VALUES($1,$2,$3,$4,$5,$6,50,'LEASED',1,"+
      "clock_timestamp()+interval '120 seconds',$7,$8,$5,"+
      "clock_timestamp(),clock_timestamp())",
      [jobId,shop.id,id,customerId,g11ContactHash(phone),deliveryKey,leaseToken,accountId]);
    const lease={jobId,campaignId:id,shopId:shop.id,leaseToken,
      channel:'WHATSAPP',accountId,recipientPhone:phone,
      deliveryKey,locale:'bn',templateName:'approved_test_template',attempts:1};
    return {id,jobId,customerId,phone,lease};
  }
  const job=async row=>(await owner.query(
    "SELECT status,send_started_at,last_error_code FROM g11_campaign_jobs "+
    "WHERE shop_id=$1 AND id=$2",[shop.id,row.jobId])).rows[0];

  stage='duplicate-fence';
  const dup=await createCase(1);
  const raced=await Promise.allSettled(
    Array.from({length:20},()=>confirmG11OfficialLease(dup.lease)));
  const accepted=raced.filter(r=>r.status==='fulfilled'&&r.value===true).length;
  check(accepted===1,'exactly one pre-send claim under 20 concurrent workers');
  for(const result of raced){
    if(result.status==='rejected')
      check(['40001','40P01'].includes(result.reason?.code),
        'only serializable conflict may reject an additional confirmation');
  }
  check(await retrySerialization(()=>confirmG11OfficialLease(dup.lease))===false,
    'second verification can never authorize another provider POST');
  check((await job(dup)).send_started_at!==null,'durable first-send fence retained');
  await assert.rejects(owner.query(
    'UPDATE g11_campaign_jobs SET send_started_at=NULL WHERE shop_id=$1 AND id=$2',
    [shop.id,dup.jobId]),e=>e?.code==='23514');
  checks++;
  const synthetic=await finalizeG11Dispatch(dup.lease,{
    kind:'ACCEPTED',messageId:'wamid.SYNTHETIC_ACK_RACE_'+randomUUID().slice(0,8),
    test:true
  });
  check(synthetic.status==='TEST_ACCEPTED','accepted receipt remains non-delivery');
  check((await job(dup)).status==='AWAITING_RECEIPT','no duplicate retry after ACK');

  stage='cancel-before-send';
  const cancelFirst=await createCase(2);
  const cancelled=await cancelG11Campaign(shop.id,shop.owner_user_id,cancelFirst.id);
  check(cancelled.status==='CANCELLED'&&cancelled.inFlightCount===1,
    'cancel retains leased in-flight status');
  check(await confirmG11OfficialLease(cancelFirst.lease)===false,
    'cancelled job cannot start send');
  check((await job(cancelFirst)).status==='SUPPRESSED',
    'cancel-before-send suppressed and audited');

  stage='cancel-concurrent-send';
  const cancelRace=await createCase(3);
  const both=await Promise.allSettled([
    cancelG11Campaign(shop.id,shop.owner_user_id,cancelRace.id),
    confirmG11OfficialLease(cancelRace.lease)
  ]);
  for(let i=0;i<both.length;i++){
    const result=both[i];
    if(result.status==='rejected'){
      check(['40001','40P01'].includes(result.reason?.code),
        'cancel/confirm race only retries serialization failures');
      await retrySerialization(()=>i===0
        ?cancelG11Campaign(shop.id,shop.owner_user_id,cancelRace.id)
        :confirmG11OfficialLease(cancelRace.lease));
    }
  }
  const cancelState=await job(cancelRace);
  check(['LEASED','SUPPRESSED'].includes(cancelState.status),
    'race cannot rewrite an accepted request as unsent');
  check((cancelState.status==='LEASED')===(cancelState.send_started_at!==null),
    'cancel race deterministic send-boundary evidence');
  const cancelCampaign=(await owner.query(
    'SELECT state FROM g11_campaigns WHERE shop_id=$1 AND id=$2',
    [shop.id,cancelRace.id])).rows[0];
  check(cancelCampaign.state==='CANCELLED','cancel race ends campaign');

  stage='stop-before-send';
  const stopFirst=await createCase(4);
  const stopPayload=(row)=>({shopId:shop.id,channel:'WHATSAPP',
    providerAccountId:accountId,
    providerEventId:'wamid.G11M_STOP_RACE_'+randomUUID().slice(0,8),
    fromPhone:row.phone.slice(1),body:'STOP',signatureDigest:digest});
  const stop=await persistG11VerifiedInbound(stopPayload(stopFirst));
  check(stop.action==='STOP'&&stop.status==='RECORDED','synthetic trusted-inbound STOP recorded');
  check(await confirmG11OfficialLease(stopFirst.lease)===false,
    'STOP before boundary always blocks send');
  check((await job(stopFirst)).status==='SUPPRESSED','STOP suppression persisted');

  stage='stop-concurrent-send';
  const stopRace=await createCase(5);
  const stopEvents=await Promise.allSettled([
    persistG11VerifiedInbound(stopPayload(stopRace)),
    confirmG11OfficialLease(stopRace.lease)
  ]);
  for(let i=0;i<stopEvents.length;i++){
    const result=stopEvents[i];
    if(result.status==='rejected'){
      check(['40001','40P01'].includes(result.reason?.code),
        'STOP/confirm race only retries serialization failures');
      await retrySerialization(()=>i===0
        ?persistG11VerifiedInbound(stopPayload(stopRace))
        :confirmG11OfficialLease(stopRace.lease));
    }
  }
  const stopState=await job(stopRace);
  check(['LEASED','SUPPRESSED'].includes(stopState.status),'STOP race bounded');
  check((stopState.status==='LEASED')===(stopState.send_started_at!==null),
    'STOP race preserves whether send boundary had already been crossed');
  const stopEvidence=await owner.query(
    "SELECT COUNT(*)::int AS n FROM g11_campaign_suppressions "+
    "WHERE shop_id=$1 AND customer_id=$2 AND reason='STOP'",
    [shop.id,stopRace.customerId]);
  check(stopEvidence.rows[0].n===1,'one durable STOP proof despite retry');

  stage='unknown-and-owner-report';
  const uncertain=await createCase(6);
  const unknown=await finalizeG11Dispatch(uncertain.lease,{
    kind:'UNKNOWN_ACCEPTANCE',code:'HTTP_408_AMBIGUOUS'
  });
  check(unknown.status==='UNKNOWN_ACCEPTANCE','ambiguous provider ACK held');
  check((await job(uncertain)).status==='UNKNOWN_ACCEPTANCE',
    'ambiguous outcome never becomes queued or delivered');
  check(await retrySerialization(()=>confirmG11OfficialLease(uncertain.lease))===false,
    'unknown cannot be retransmitted with same lease');

  stage='provider-retry-after-boundary';
  const retryAfterStart=await createCase(7);
  check(await confirmG11OfficialLease(retryAfterStart.lease)===true,
    'one confirmed pre-send boundary');
  const retryResult=await finalizeG11Dispatch(retryAfterStart.lease,{
    kind:'RETRYABLE_REJECTED',code:'HTTP_429'
  });
  check(retryResult.status==='UNKNOWN_ACCEPTANCE',
    'post-boundary apparent retry is NOT another provider POST');
  check((await job(retryAfterStart)).status==='UNKNOWN_ACCEPTANCE',
    'post-boundary retry cannot enter QUEUED');

  const app=Fastify({logger:false});
  registerG11MarketingScheduleRoutes(app,{
    principal:async(_request,shopId)=>shopId===shop.id?shop.owner_user_id:null,
    schedule:async()=>{throw Error('NOT_CALLED');},
    cancel:async()=>{throw Error('NOT_CALLED');}
  });
  try{
    const report=await app.inject({method:'GET',
      url:'/api/shops/'+shop.id+'/g11/campaigns/'+uncertain.id+'/delivery-evidence'});
    check(report.statusCode===200,'owner report readable');
    const body=report.json();
    check(body.unknownAcceptanceCount==='1','UNKNOWN explicitly reported');
    check(body.actualCostKnown===false&&body.actualProviderCostMinor===null,
      'no false zero cost without independent provider billing');
    check(body.attributedConversions===null,
      'no invented conversion without immutable checkout evidence');
    const wrong=await app.inject({method:'GET',
      url:'/api/shops/'+shops[1].id+'/g11/campaigns/'+uncertain.id+
        '/delivery-evidence'});
    check(wrong.statusCode===401,'cross-shop owner report denied');
  }finally{await app.close();}

  const result=await owner.query(
    "SELECT COUNT(*)::int AS n FROM g11_campaign_delivery_events "+
    "WHERE shop_id=$1 AND origin='VERIFIED_PROVIDER' AND event_type='DELIVERED' "+
    "AND campaign_id IN ($2,$3,$4,$5,$6,$7)",
    [shop.id,dup.id,cancelFirst.id,cancelRace.id,stopFirst.id,stopRace.id,uncertain.id]);
  check(result.rows[0].n===0,'synthetic QA never forges provider delivery');
  console.log('G11 M5 CONCURRENCY PG18 PASS '+checks+
    ' assertions: 20-way send CAS, immutable send fence, cancel/STOP races, '+
    'UNKNOWN without retry, owner report, tenant deny; no outbound network');
}catch(error){
  console.error('G11 M5 CONCURRENCY PG18 FAIL ['+stage+'] '+String(error?.stack??error));
  process.exitCode=1;
}finally{
  await owner.end().catch(()=>undefined);
}
