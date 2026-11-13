/**
 * G11-M3 real application draft save/read against the disposable PG18 QA only.
 * Must run after agent09m-pg-acceptance.mjs has seeded two synthetic shops.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
if(process.env.G11M_DISPOSABLE_PG18!=='YES'||process.env.NODE_ENV!=='test')
  throw Error('G11M_QA_EXPLICIT_GUARD_REQUIRED');
const host='127.0.0.1',port=55679,database='ozzyl_billing';
process.env.DATABASE_URL='postgres://ozzyl_app@127.0.0.1:55679/ozzyl_billing';
process.env.DATABASE_OWNER_URL='postgres://ozzyl_owner@127.0.0.1:55679/ozzyl_billing';
process.env.G11_MARKETING_WRITER_DATABASE_URL=
  'postgres://g11m_executor@127.0.0.1:55679/ozzyl_billing';
const owner=new pg.Client({host,port,database,user:'ozzyl_owner'});
let stage='connect';
try{
  await owner.connect();
  stage='grant-executor';
  await owner.query(`
    DO $guard$
    BEGIN
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='g11m_executor') THEN
        CREATE ROLE g11m_executor LOGIN INHERIT NOSUPERUSER
          NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      END IF;
    END $guard$;
    GRANT ozzyl_marketing_writer TO g11m_executor WITH INHERIT TRUE;
  `);
  const role=await owner.query(`
    SELECT pg_has_role('g11m_executor','ozzyl_marketing_writer','USAGE') AS allowed`);
  assert.equal(role.rows[0].allowed,true);
  const fixtures=await owner.query(`
    SELECT id,owner_user_id FROM shops WHERE name='G11M Synthetic' ORDER BY slug`);
  assert.equal(fixtures.rowCount,2);
  const [shopA,shopB]=fixtures.rows;
  const {reviewG11CampaignDraft}=await import('../shared/g11-campaign-draft.ts');
  const {saveG11CampaignDraft,listG11CampaignDrafts}=await import(
    '../src/g11-campaign-store.ts');
  const {pool}=await import('../src/db.ts');
  const {G11MarketingNotReady}=await import('../src/g11-marketing-db.ts');
  assert.ok(G11MarketingNotReady);
  stage='write-app-role';
  const draft=reviewG11CampaignDraft({
    shopId:shopA.id,kind:'SEASONAL',channel:'SMS',
    purpose:'PROMOTIONAL_OFFERS',segment:'repeat',windowDays:30,
    language:'bn',title:'Synthetic merchant promotion',
    body:'This campaign is saved only as a synthetic disabled draft.',
    productId:null,startsAt:'2026-11-14T11:00:00+06:00',
    endsAt:'2026-11-19T11:00:00+06:00',
    estimatedUnitCostMinor:'50',budgetMinor:'10000'
  });
  const key=randomUUID();
  const inserted=await saveG11CampaignDraft(shopA.id,shopA.owner_user_id,draft,key);
  assert.equal(inserted.created,true);assert.equal(inserted.sendingEnabled,false);
  assert.equal(inserted.campaign.killSwitch,true);
  const duplicate=await saveG11CampaignDraft(shopA.id,shopA.owner_user_id,draft,key);
  assert.equal(duplicate.created,false);
  assert.equal(duplicate.campaign.id,inserted.campaign.id);
  await assert.rejects(
    saveG11CampaignDraft(shopA.id,shopA.owner_user_id,{...draft,title:'Changed'},key),
    e=>e?.code==='G11_CAMPAIGN_IDEMPOTENCY_CONFLICT');
  stage='read-app-role';
  const listed=await listG11CampaignDrafts(shopA.id,shopA.owner_user_id);
  assert.ok(listed.campaigns.some(row=>row.id===inserted.campaign.id));
  assert.equal(listed.sendingEnabled,false);
  const secondShopList=await listG11CampaignDrafts(shopB.id,shopB.owner_user_id);
  assert.equal(secondShopList.campaigns.some(row=>row.id===inserted.campaign.id),false);
  await assert.rejects(listG11CampaignDrafts(shopA.id,shopB.owner_user_id),
    e=>e?.code==='G11_OWNER_REQUIRED');
  await assert.rejects(saveG11CampaignDraft(shopB.id,shopA.owner_user_id,
    {...draft,shopId:shopB.id},randomUUID()),e=>e?.code==='G11_OWNER_REQUIRED');
  stage='missing-writer';
  const old=process.env.G11_MARKETING_WRITER_DATABASE_URL;
  process.env.G11_MARKETING_WRITER_DATABASE_URL='';
  try{
    await assert.rejects(saveG11CampaignDraft(shopA.id,shopA.owner_user_id,
      draft,randomUUID()),e=>e?.code==='G11_MARKETING_WRITER_NOT_READY');
  }finally{process.env.G11_MARKETING_WRITER_DATABASE_URL=old;}
  console.log('G11M PG18 runtime PASS: real owner draft save/read, same-key replay, tamper conflict, two-shop deny, missing credential 503');
  await pool.end();
}catch(error){
  console.error('G11M PG18 runtime FAIL ['+stage+'] '+String(error?.stack??error));
  process.exitCode=1;
}finally{await owner.end().catch(()=>undefined);}
