/**
 * Independent fail-closed regression for original G16 Pharmacy batch-claim provenance.
 * Scope: synthetic disposable PostgreSQL 18 ONLY, after original 87+110+9
 * and an independently operator-verified original Pharmacy fixture.
 * Exit 1 = restricted writer forged extra batch claim (security HOLD).
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

for (const name of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL',
  'PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS']) {
  if (process.env[name]) throw Error('EXISTING_OR_NONDISPOSABLE_TARGET_DENIED '+name);
}
if (process.env.NODE_ENV==='production' ||
    process.env.AGENT5_PHARMACY_CLAIM_DISPOSABLE_QA!=='YES' ||
    !/^55\d{3}$/.test(process.env.G16_QA_PORT??'')) {
  throw Error('DISPOSABLE_PG18_QA_ONLY');
}
const client=new pg.Client({
  connectionString:'postgres://postgres@127.0.0.1:'+process.env.G16_QA_PORT+'/g16qa'
});
const originalSql=`
 SELECT r.shop_id,r.location_event_id,r.invoice_line_id,r.product_id,
  r.location_id,b.id AS alternate_batch_id,
  e.delta_reserved_base::text AS event_delta,
  (SELECT COALESCE(SUM(x.delta_reserved_base),0)::text
   FROM pharmacy_g16_reservation_evidence x
   WHERE x.shop_id=r.shop_id AND x.location_event_id=r.location_event_id) AS original_evidence
 FROM pharmacy_g16_reservation_evidence r
 JOIN location_stock_events e ON e.shop_id=r.shop_id
   AND e.id=r.location_event_id AND e.source_kind='RESERVE'
 JOIN pharmacy_batches b ON b.shop_id=r.shop_id
   AND b.product_id=r.product_id AND b.batch_number='AGENT4-UNHANDED'
 WHERE NOT EXISTS (
   SELECT 1 FROM pharmacy_g16_reservation_evidence existing
   WHERE existing.shop_id=r.shop_id
    AND existing.location_event_id=r.location_event_id
    AND existing.batch_id=b.id)
 LIMIT 1`;
const insertSql=`
 INSERT INTO pharmacy_g16_reservation_evidence
 (shop_id,location_event_id,invoice_line_id,product_id,batch_id,location_id,delta_reserved_base)
 VALUES($1,$2,$3,$4,$5,$6,1)`;
async function probe(role,tenant,ids) {
  await client.query('BEGIN');
  try {
    await client.query("SELECT set_config('app.shop_id',$1,true)",[tenant]);
    await client.query('SET LOCAL ROLE '+role);
    try {
      await client.query(insertSql,ids);
      await client.query('SET CONSTRAINTS ALL IMMEDIATE');
      const after=(await client.query(
       'SELECT COALESCE(SUM(delta_reserved_base),0)::text AS n '+
       'FROM pharmacy_g16_reservation_evidence WHERE shop_id=$1 AND location_event_id=$2',
       ids.slice(0,2))).rows[0].n;
      return {accepted:true,after};
    } catch(e) {return {accepted:false,sqlstate:e.code,message:String(e.message)};}
  } finally {await client.query('ROLLBACK');}
}
await client.connect();
try {
  const p=(await client.query(
    "SELECT current_database() AS db,current_setting('server_version_num')::int AS pg,"+
    "(SELECT count(*)::int FROM schema_migrations) AS migrations")).rows[0];
  assert.deepEqual([p.db,Math.floor(p.pg/10000),p.migrations],['g16qa',18,87]);
  const original=(await client.query(originalSql)).rows[0];
  assert.ok(original,'Must seed an original Pharmacy RESERVE and different valid same-product batch via existing operator-verified Fastify fixture first');
  assert.equal(original.event_delta,original.original_evidence,'preexisting original evidence must balance');
  const ids=[original.shop_id,original.location_event_id,original.invoice_line_id,
    original.product_id,original.alternate_batch_id,original.location_id];
  for(const [role,tenant] of [
    ['ozzyl_app',original.shop_id],
    ['ozzyl_g16_correction_writer',original.shop_id],
    ['ozzyl_g16_bill_poster',randomUUID()]
  ]) {
    const x=await probe(role,tenant,ids);
    assert.deepEqual([x.accepted,x.sqlstate],[false,'42501'],
      'Baseline authorization must reject '+role+' '+(tenant===original.shop_id?'same-tenant':'foreign-tenant'));
    console.log('ROLE_SCOPE_DENIAL_PASS',role,tenant===original.shop_id?'same-shop':'foreign-shop');
  }
  const hostile=await probe('ozzyl_g16_bill_poster',original.shop_id,ids);
  if(hostile.accepted) {
    assert.equal(hostile.after,String(BigInt(original.original_evidence)+1n));
    console.error('AGENT5_PHARMACY_EVIDENCE_FORGERY_FAIL',
      'original_event='+original.event_delta,
      'attribution_before='+original.original_evidence,
      'attribution_within_tx='+hostile.after,
      'role=ozzyl_g16_bill_poster; transaction ROLLED BACK');
    process.exitCode=1;
  } else {
    const validDenial=hostile.sqlstate==='42501'||hostile.sqlstate==='23514'||
      (hostile.sqlstate==='P0001'&&/PHARMACY|G16|CLAIM|PROVENANCE|SOURCE/.test(hostile.message));
    assert.ok(validDenial,'An unrelated FK/SQL/deadlock error must not pass as security: '+hostile.sqlstate+' '+hostile.message);
    console.log('AGENT5_PHARMACY_EVIDENCE_FORGERY_DENIED_PASS',hostile.sqlstate);
  }
  assert.equal((await client.query(
   'SELECT COALESCE(SUM(delta_reserved_base),0)::text AS n '+
   'FROM pharmacy_g16_reservation_evidence WHERE shop_id=$1 AND location_event_id=$2',
   ids.slice(0,2))).rows[0].n,original.original_evidence,
   'No hostile row may persist in QA');
} finally {await client.end();}
