/**
 * G11 M5 source-only PG18 real integration evidence.
 * Uses ONLY the QA-only 127.0.0.1:55679 instance after M3/M4 disposable setup.
 * NO real providers, no production data, no automatic migration registration.
 * NODE_ENV=test G11M_DISPOSABLE_PG18=YES node --import tsx scripts/agent09m-pg-m5-runtime.mjs
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
if(process.env.G11M_DISPOSABLE_PG18!=='YES'||process.env.NODE_ENV!=='test')
  throw Error('G11_M5_DISPOSABLE_QA_REQUIRED');
process.env.DATABASE_URL='postgres://ozzyl_app@127.0.0.1:55679/ozzyl_billing';
process.env.DATABASE_OWNER_URL='postgres://ozzyl_owner@127.0.0.1:55679/ozzyl_billing';
process.env.G11_MARKETING_WRITER_DATABASE_URL=
  'postgres://g11m_executor@127.0.0.1:55679/ozzyl_billing';
process.env.G11_REAL_MARKETING_SEND='false';
const owner=new pg.Client({host:'127.0.0.1',port:55679,
  user:'ozzyl_owner',database:'ozzyl_billing',connectionTimeoutMillis:5000});
let stage='connect';
try{
  await owner.connect();
  const version=Number((await owner.query('SHOW server_version_num')).rows[0].server_version_num);
  assert.ok(version>=180000&&version<190000);
  const fixture=await owner.query(`
    SELECT id,owner_user_id FROM shops WHERE name='G11M Synthetic' ORDER BY slug
  `);
  assert.equal(fixture.rowCount,2);
  const [shopA,shopB]=fixture.rows;
  stage='m5-candidate';
  const candidate=await readFile(new URL(
    '../sql/candidates/agent09m_g11_campaign_completion_m5.sql',import.meta.url),'utf8');
  await owner.query(candidate);
  const schema=await owner.query(`
    SELECT
      (SELECT COUNT(*)::int FROM pg_class
        WHERE relname='g11_shop_dispatch_policy' AND relrowsecurity
          AND relforcerowsecurity) AS forced,
      has_table_privilege('ozzyl_app','g11_shop_dispatch_policy','INSERT') AS app_ins,
      has_table_privilege('ozzyl_app','g11_shop_dispatch_policy','UPDATE') AS app_upd,
      has_table_privilege('ozzyl_marketing_writer','g11_shop_dispatch_policy','INSERT')
        AS writer_ins,
      has_column_privilege('ozzyl_marketing_writer','g11_campaign_jobs',
        'last_leased_at','UPDATE') AS lease_write
  `);
  assert.deepEqual(schema.rows[0],{
    forced:1,app_ins:false,app_upd:false,writer_ins:true,lease_write:true
  });
  const {withG11MarketingWriteTx}=await import('../src/g11-marketing-db.ts');
  const {reviewG11CampaignDraft}=await import('../shared/g11-campaign-draft.ts');
  const {saveG11CampaignDraft}=await import('../src/g11-campaign-store.ts');
  const {cancelG11Campaign}=await import('../src/g11-campaign-control.ts');
  stage='shop-policies';
  const policy=async (shop,ownerUser)=>{
    return withG11MarketingWriteTx(shop,async tx=>{
      const result=await tx.query(`
        INSERT INTO g11_shop_dispatch_policy
          (shop_id,updated_by,enabled,daily_budget_minor)
        VALUES($1,$2,true,1000)
        RETURNING shop_id,enabled,daily_budget_minor::text
      `,[shop,ownerUser]);
      return result.rows[0];
    });
  };
  const aPolicy=await policy(shopA.id,shopA.owner_user_id);
  assert.equal(aPolicy.shop_id,shopA.id);
  assert.equal(aPolicy.daily_budget_minor,'1000');
  stage='app-rls';
  const app=new pg.Client({host:'127.0.0.1',port:55679,
    user:'ozzyl_app',database:'ozzyl_billing'});
  await app.connect();
  try{
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.shop_id',$1,true)",[shopA.id]);
    const visible=await app.query('SELECT shop_id FROM g11_shop_dispatch_policy');
    assert.deepEqual(visible.rows.map(r=>r.shop_id),[shopA.id]);
    await app.query('COMMIT');
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.shop_id',$1,true)",[shopB.id]);
    const hidden=await app.query('SELECT shop_id FROM g11_shop_dispatch_policy');
    assert.equal(hidden.rowCount,0);
    await assert.rejects(app.query(`
      INSERT INTO g11_shop_dispatch_policy(shop_id,updated_by,enabled)
      VALUES($1,$2,true)`,[shopB.id,shopB.owner_user_id]),/permission denied/);
    await app.query('ROLLBACK');
  }finally{await app.end();}
  stage='cancel-fixture';
  const draft=reviewG11CampaignDraft({
    shopId:shopA.id,kind:'SEASONAL',channel:'WHATSAPP',
    purpose:'PROMOTIONAL_OFFERS',segment:'repeat',windowDays:30,
    language:'bn',title:'Verified Cancellable Offer',
    body:'QA only source-only campaign cancellation and rollback-safe evidence.',
    productId:null,startsAt:'2026-11-15T09:00:00+06:00',
    endsAt:'2026-12-01T19:00:00+06:00',
    estimatedUnitCostMinor:'50',budgetMinor:'500'
  });
  const camp=await saveG11CampaignDraft(shopA.id,shopA.owner_user_id,draft,randomUUID());
  assert.equal(camp.campaign.state,'DRAFT');
  for(let i=0;i<3;i++){
    const cid=randomUUID(),phone='+88017123555'+String(i+1).padStart(2,'0');
    await owner.query(`
      INSERT INTO customers(id,shop_id,name,phone,active)
      VALUES($1,$2,$3,$4,true)
    `,[cid,shopA.id,'QA Campaign Buyer '+i,phone]);
    await owner.query(`
      INSERT INTO g11_campaign_jobs
        (shop_id,campaign_id,customer_id,verified_address_ref,delivery_key,
          reserved_minor,status)
      VALUES($1,$2,$3,$4,$5,50,$6)
    `,[shopA.id,camp.campaign.id,cid,'TEST_ADDRESS_'+(i+1)+'_ABC',
      'TEST_DELIVERY_'+(i+1)+'_ABC',i===2?'AWAITING_RECEIPT':'QUEUED']);
  }
  await owner.query(`
    UPDATE g11_campaigns SET state='SCHEDULED',
      activation_approved_at=clock_timestamp(),
      provider_approved_at=clock_timestamp(),reserved_minor=150
    WHERE shop_id=$1 AND id=$2
  `,[shopA.id,camp.campaign.id]);
  stage='cancel';
  await assert.rejects(
    cancelG11Campaign(shopA.id,shopB.owner_user_id,camp.campaign.id),
    e=>e?.code==='G11_OWNER_REQUIRED');
  await assert.rejects(
    cancelG11Campaign(shopB.id,shopB.owner_user_id,camp.campaign.id),
    e=>e?.code==='G11_CAMPAIGN_NOT_FOUND');
  const result=await cancelG11Campaign(shopA.id,shopA.owner_user_id,camp.campaign.id);
  assert.equal(result.status,'CANCELLED');
  assert.equal(result.suppressedQueuedCount,2);
  assert.equal(result.releasedReservedMinor,'100');
  assert.equal(result.inFlightCount,1);
  const duplicate=await cancelG11Campaign(shopA.id,shopA.owner_user_id,camp.campaign.id);
  assert.equal(duplicate.status,'ALREADY_CANCELLED');
  assert.equal(duplicate.releasedReservedMinor,'0');
  const state=await owner.query(`
    SELECT state,kill_switch,reserved_minor::text FROM g11_campaigns
    WHERE shop_id=$1 AND id=$2
  `,[shopA.id,camp.campaign.id]);
  assert.deepEqual(state.rows[0],{state:'CANCELLED',kill_switch:true,reserved_minor:'50'});
  const statuses=await owner.query(`
    SELECT status,COUNT(*)::int AS n FROM g11_campaign_jobs
    WHERE shop_id=$1 AND campaign_id=$2 GROUP BY status
    ORDER BY status
  `,[shopA.id,camp.campaign.id]);
  assert.deepEqual(statuses.rows,[
    {status:'AWAITING_RECEIPT',n:1},{status:'SUPPRESSED',n:2}
  ]);
  const evidence=await owner.query(`
    SELECT COUNT(*)::int AS n FROM g11_campaign_delivery_events
    WHERE shop_id=$1 AND campaign_id=$2 AND event_type='SUPPRESSED'
  `,[shopA.id,camp.campaign.id]);
  assert.equal(evidence.rows[0].n,2);
  console.log('G11 M5 PG18 PASS: M5 migration, forced RLS and writer grants, two-shop denial, cancellation, duplicate replay, in-flight retained, 0 external messages');
}catch(error){
  console.error('G11 M5 PG18 FAIL ['+stage+'] '+String(error?.stack??error));
  process.exitCode=1;
}finally{await owner.end().catch(()=>undefined);}
