/**
 * Agent 09-M disposable PG18 acceptance. Explicit localhost:55679 and opt-in,
 * completely independent of production, canonical migration ledger and customers.
 * Usage: G11M_DISPOSABLE_PG18=YES NODE_ENV=test node --import tsx scripts/agent09m-pg-acceptance.mjs
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';

if(process.env.G11M_DISPOSABLE_PG18!=='YES'||process.env.NODE_ENV!=='test')
  throw Error('G11M_QA_EXPLICIT_GUARD_REQUIRED');
const expectedHost='127.0.0.1',expectedPort=55679,db='ozzyl_billing';
const owner=new pg.Client({host:expectedHost,port:expectedPort,user:'ozzyl_owner',database:db,
  connectionTimeoutMillis:5000});
let step='connect';
const uid=()=>randomUUID();
try{
  await owner.connect();
  const version=await owner.query('SHOW server_version_num');
  const v=Number(version.rows[0].server_version_num);
  assert.ok(v>=180000&&v<190000,'Requires PostgreSQL 18 only');
  if(process.env.G11M_CANDIDATE_ONLY!=='YES'){
  step='create-role';
  await owner.query('CREATE ROLE ozzyl_app LOGIN NOINHERIT NOBYPASSRLS');
  step='canonical';
  for(const filename of MIGRATION_FILES){
    const sql=await readFile(new URL('../sql/'+filename,import.meta.url),'utf8');
    try{await owner.query(sql);}
    catch(err){throw Error('BASE_MIGRATION_'+filename+':'+(err.message??err));}
  }
  console.log('G11M PG18 canonical baseline PASS ('+MIGRATION_FILES.length+' migrations)');
  }
  step='candidate';
  const candidate=await readFile(new URL('../sql/candidates/agent09m_g11_marketing_campaigns.sql',
    import.meta.url),'utf8');
  try{await owner.query(candidate);}catch(e){
    const at=Number(e.position??0);
    throw Error('G11M_SQL_'+e.code+'_POSITION_'+at+' '+
      (at?candidate.slice(Math.max(0,at-130),at+130):e.message));
  }
  step='m4-candidate';
  const m4=await readFile(new URL('../sql/candidates/agent09m_g11_verified_marketing_m4.sql',
    import.meta.url),'utf8');
  try{await owner.query(m4);}catch(e){
    const at=Number(e.position??0);
    throw Error('G11M_M4_SQL_'+e.code+'_POSITION_'+at+' '+
      (at?m4.slice(Math.max(0,at-120),at+120):e.message));
  }
  const rel=await owner.query(`
    SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class
    WHERE relname IN ('g11_campaigns','g11_campaign_jobs','g11_campaign_delivery_events',
      'g11_campaign_suppressions','g11_campaign_webhook_receipts',
      'g11_marketing_provider_accounts','g11_marketing_verified_channel_events')`);
  assert.equal(rel.rowCount,7);
  assert.equal(rel.rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity),true);
  const grant=await owner.query(`
    SELECT has_table_privilege('ozzyl_app','g11_campaigns','SELECT') AS appread,
      has_table_privilege('ozzyl_app','g11_campaigns','INSERT') AS appwrite,
      has_table_privilege('ozzyl_marketing_writer','g11_campaigns','INSERT') AS writerinsert,
      has_table_privilege('ozzyl_marketing_writer','g11_campaign_delivery_events','INSERT') AS eventinsert
  `);
  assert.deepEqual(grant.rows[0],{appread:true,appwrite:false,
    writerinsert:true,eventinsert:true});
  const membership=await owner.query(`
    SELECT rolcanlogin,rolsuper,rolbypassrls FROM pg_roles
    WHERE rolname='ozzyl_marketing_writer'`);
  assert.equal(membership.rowCount,1);
  assert.deepEqual(membership.rows[0],
    {rolcanlogin:false,rolsuper:false,rolbypassrls:false});
  const whatsapp=await owner.query(`
    SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
    WHERE conname='marketing_consent_events_channel_check'`);
  assert.ok(whatsapp.rows[0].def.includes('WHATSAPP'));
  console.log('G11M schema / RLS / grants / WhatsApp scope PASS');
  step='fixtures';
  const [ownerA,ownerB,shopA,shopB]=[uid(),uid(),uid(),uid()];
  for(const [id,k] of [[ownerA,'a'],[ownerB,'b']]){
    await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
      VALUES($1,$2,'Synthetic Owner','QA',now())`,[id,'g11m-'+k+'-'+uid()+'@example.invalid']);
  }
  for(const [id,user,k] of [[shopA,ownerA,'a'],[shopB,ownerB,'b']]){
    await owner.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
      VALUES($1,$2,'G11M Synthetic',$3,now()+interval '20 days')`,[
        id,'g11m-'+k+'-'+uid().slice(0,8),user]);
    await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
      VALUES($1,$2,'OWNER',true)`,[id,user]);
  }
  async function writerAttempt(shop,user,key,channel='SMS',state='DRAFT'){
    const client=new pg.Client({host:expectedHost,port:expectedPort,user:'ozzyl_owner',
      database:db,connectionTimeoutMillis:5000});
    try{
      await client.connect();await client.query('BEGIN');
      await client.query('SET LOCAL ROLE ozzyl_marketing_writer');
      await client.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
      const row=await client.query(`
        INSERT INTO g11_campaigns(
          shop_id,created_by,request_key,request_fingerprint,kind,channel,purpose,
          segment,window_days,language,title,body,starts_at,ends_at,
          estimated_unit_cost_minor,budget_minor,state)
        VALUES($1,$2,$3,$4,'SEASONAL',$5,'PROMOTIONAL_OFFERS',
          'repeat',30,'bn','Synthetic Seasonal Offer','Synthetic only, no messages',
          now(),now()+interval '2 days',50,500,$6)
        RETURNING id,shop_id,kill_switch,state
      `,[shop,user,key,'a'.repeat(64),channel,state]);
      await client.query('COMMIT');
      return row.rows[0];
    }catch(error){
      await client.query('ROLLBACK').catch(()=>undefined);
      throw error;
    }finally{await client.end().catch(()=>undefined);}
  }
  step='authorized-insert';
  const a=await writerAttempt(shopA,ownerA,uid(),'SMS');
  const b=await writerAttempt(shopB,ownerB,uid(),'WHATSAPP');
  assert.equal(a.shop_id,shopA);assert.equal(b.shop_id,shopB);
  assert.equal(a.kill_switch,true);assert.equal(a.state,'DRAFT');
  await assert.rejects(writerAttempt(shopA,ownerB,uid(),'SMS'),
    /G11_CAMPAIGN_OWNER_DRAFT_ONLY/);
  await assert.rejects(writerAttempt(shopA,ownerA,uid(),'SMS','SCHEDULED'),
    /G11_CAMPAIGN_OWNER_DRAFT_ONLY/);
  step='rls-tenant';
  const app=new pg.Client({host:expectedHost,port:expectedPort,user:'ozzyl_app',
    database:db,connectionTimeoutMillis:5000});
  await app.connect();
  try{
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    const scoped=await app.query('SELECT shop_id,state FROM g11_campaigns');
    assert.equal(scoped.rowCount,1);assert.equal(scoped.rows[0].shop_id,shopA);
    await assert.rejects(app.query(`INSERT INTO g11_campaigns(shop_id,created_by,request_key,
      request_fingerprint,kind,channel,purpose,segment,language,title,body,
      starts_at,ends_at,estimated_unit_cost_minor,budget_minor)
      VALUES($1,$2,$3,$4,'SEASONAL','SMS','PROMOTIONAL_OFFERS','repeat',
      'bn','Forbidden Draft','Cannot write as app',now(),now()+interval '1 day',50,500)`,
    [shopA,ownerA,uid(),'a'.repeat(64)]),/permission denied/);
    await app.query('ROLLBACK');
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.shop_id',$1,true)",[shopB]);
    const other=await app.query('SELECT shop_id FROM g11_campaigns');
    assert.equal(other.rowCount,1);assert.equal(other.rows[0].shop_id,shopB);
    await app.query('COMMIT');
  }finally{await app.end().catch(()=>undefined);}
  console.log('G11M PG18 two-shop RLS, Owner authorization, draft-only & non-privileged deny PASS');
  console.log('G11M acceptance PASS: source-only disposable database, zero provider calls.');
}catch(error){
  console.error('G11M PG18 acceptance FAIL at '+step+': '+String(error.message??error));
  process.exitCode=1;
}finally{await owner.end().catch(()=>undefined);}
