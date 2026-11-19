/**
 * SEC-P0 independent native PostgreSQL 18 regression for app-role serial pack DML.
 * Only an existing disposable, synthetic g16qa DB on loopback 55xxx is accepted.
 * Prerequisite: normal G16/GRN QA fixture plus candidate serial pack SQL.
 * Read-only catalog inspection; the attempted forged event is ALWAYS rolled back.
 * Never accepts DATABASE_URL, production credentials, or a non-loopback host.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||
   process.env.DATABASE_OWNER_URL||process.env.G16_DATABASE_URL||
   process.env.GITHUB_ACTIONS)
  throw Error('SEC_P0_NON_DISPOSABLE_DATABASE_REFUSED');
const port=process.env.SEC_P0_QA_PORT??'55738';
if(!/^55\d{3}$/.test(port)) throw Error('SEC_P0_LOOPBACK_PORT_REFUSED');
const suffix='@127.0.0.1:'+port+'/g16qa';
const owner=new pg.Client({connectionString:'postgres://postgres'+suffix,connectionTimeoutMillis:3000});
const app=new pg.Client({connectionString:'postgres://ozzyl_app'+suffix,connectionTimeoutMillis:3000});
let inTransaction=false;
try{
  await owner.connect(); await app.connect();
  const target=await owner.query("SELECT current_database() db,current_setting('server_version_num')::int pg");
  assert.equal(target.rows[0].db,'g16qa');
  assert.equal(Math.floor(target.rows[0].pg/10000),18);
  const historical=await owner.query('SELECT count(*)::int AS n FROM schema_migrations');
  assert.ok(historical.rows[0].n>=87,'expected synthetic G16 fixture');
  const acl=await owner.query(`
    SELECT
      has_table_privilege('ozzyl_app','public.electronics_serial_pack_events','INSERT') events_insert,
      has_table_privilege('ozzyl_app','public.electronics_serial_pack_containers','INSERT') containers_insert,
      has_table_privilege('ozzyl_app','public.electronics_serial_pack_memberships','INSERT') members_insert,
      has_column_privilege('ozzyl_app','public.electronics_serial_pack_containers','state','UPDATE') container_state_update,
      has_column_privilege('ozzyl_app','public.electronics_serial_pack_memberships','box_id','UPDATE') member_box_update,
      has_schema_privilege('ozzyl_app','public','CREATE') app_schema_create,
      has_database_privilege('ozzyl_app',current_database(),'CREATE') app_database_create`);
  const row=acl.rows[0];
  console.log('SEC_P0_ROLE_BOUNDARY '+JSON.stringify(row));
  assert.deepEqual(row,{
    events_insert:false,containers_insert:false,members_insert:false,
    container_state_update:false,member_box_update:false,
    app_schema_create:false,app_database_create:false,
  },'ordinary app login must not directly write physical pack custody or schema');
  const forced=await owner.query(`
    SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname
    =ANY(ARRAY['electronics_serial_pack_events','electronics_serial_pack_containers',
      'electronics_serial_pack_memberships'])`);
  assert.equal(forced.rowCount,3);
  assert.ok(forced.rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity));
  const seed=await owner.query(`
    SELECT a.shop_id,s.owner_user_id,p.id product_id
    FROM g16_shop_authority a JOIN shops s ON s.id=a.shop_id
    JOIN catalog_products p ON p.shop_id=a.shop_id
    WHERE a.mode='ACTIVE' LIMIT 1`);
  assert.equal(seed.rowCount,1);
  const {shop_id,owner_user_id,product_id}=seed.rows[0];
  await app.query('BEGIN');inTransaction=true;
  await app.query("SELECT set_config('app.shop_id',$1,true)",[shop_id]);
  let rejected=false;
  try{
    await app.query(`
      INSERT INTO public.electronics_serial_pack_events
        (shop_id,product_id,actor_user_id,kind,idempotency_key,request_hash,
         before_state,after_state)
      VALUES($1,$2,$3,'OPEN_BOX',$4,$5,'{}','{}')`,[
        shop_id,product_id,owner_user_id,randomUUID().replaceAll('-',''),
        'd'.repeat(64)]);
  }catch(e){
    assert.equal(e.code,'42501','expected privilege denial, not unrelated error');
    rejected=true;
  }
  assert.ok(rejected,'forged standalone OPEN_BOX metadata was allowed');
  console.log('SEC_P0_PASS_APP_PACK_FORGERY_DENIED_42501');
} catch(e){
  console.error('SEC_P0_FAIL_OR_HOLD '+String(e.message).slice(0,600));
  process.exitCode=1;
} finally {
  if(inTransaction)await app.query('ROLLBACK').catch(()=>{});
  await Promise.allSettled([app.end(),owner.end()]);
}
