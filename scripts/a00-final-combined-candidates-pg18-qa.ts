/**
 * A00-FINAL candidate DDL interoperability rehearsal. Disposable PG18 ONLY.
 * Prerequisite: g16-pg18-runtime-qa.ts and g16-tracked-order-pg18-qa.ts
 * on the same dedicated throwaway local database at 127.0.0.1:G16_QA_PORT/g16qa.
 *
 * Deliberately NEVER edits schema_migrations, production, or another DB.
 * SQL is UNNUMBERED and requires separate Security/MIG-P0 admission.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';

if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||
   process.env.DATABASE_OWNER_URL||process.env.G16_DATABASE_URL||
   process.env.GITHUB_ACTIONS)
  throw Error('A00_COMBINED_EXISTING_DATABASE_OR_REMOTE_DENIED');
const qaPort=process.env.G16_QA_PORT??'55718';
if(!/^[0-9]{4,5}$/.test(qaPort)||Number(qaPort)<1024||Number(qaPort)>65535)
  throw Error('A00_COMBINED_INVALID_LOOPBACK_PORT');
const target='postgres://postgres@127.0.0.1:'+qaPort+'/g16qa';
const db=new pg.Client({connectionString:target,connectionTimeoutMillis:2500});
const candidates=[
  'g16_original_grn_UNNUMBERED.sql',
  'g16_opening_certification_UNNUMBERED.sql',
  'serial_p0_physical_membership_UNNUMBERED.sql',
  'a00_mus_serial_piece_counts_UNNUMBERED.sql'
] as const;
let inTransaction=false;
try{
  await db.connect();
  const proof=await db.query(
    'SELECT current_database() AS database, current_setting(\'server_version_num\') AS version, inet_server_port() AS port');
  assert.equal(proof.rows[0].database,'g16qa');
  assert.equal(Math.floor(Number(proof.rows[0].version)/10000),18);
  assert.equal(Number(proof.rows[0].port),5432);
  const ledger=await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
  assert.equal(ledger.rowCount,87,'baseline manifest must remain exactly 87');
  const prior=await db.query(`
    SELECT to_regprocedure('public.g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)') AS stock_writer,
      to_regprocedure('public.g16_post_canonical_grn(uuid,uuid,uuid,uuid,text,text,bigint)') AS grn_writer,
      to_regclass('public.electronics_serial_units') AS serial_authority`);
  assert.ok(prior.rows[0].stock_writer,'STOCK-02 original writer required');
  assert.equal(prior.rows[0].grn_writer,null,'expected additive GRN not previously applied');
  assert.ok(prior.rows[0].serial_authority,'original Electronics serial authority required');

  await db.query('BEGIN');
  inTransaction=true;
  for(const file of candidates){
    const bytes=await readFile(new URL('../sql/candidates/'+file,import.meta.url));
    const hash=createHash('sha256').update(bytes).digest('hex');
    await db.query(bytes.toString('utf8'));
    console.log('A00_COMBINED_SQL_APPLIED '+file+' sha256='+hash);
  }
  const expected=[
    'g16_opening_counts','g16_opening_witnesses',
    'electronics_serial_pack_events','electronics_serial_pack_containers',
    'electronics_serial_pack_memberships'
  ];
  const actual=await db.query(`SELECT relname,relrowsecurity,relforcerowsecurity
    FROM pg_class WHERE relname=ANY($1::text[])`,[expected]);
  assert.equal(actual.rowCount,expected.length,'candidate protected tables missing');
  assert.ok(actual.rows.every(row=>row.relrowsecurity===true&&row.relforcerowsecurity===true),
    'unprotected combined candidate table');
  const privileges=await db.query(`
    SELECT has_table_privilege('ozzyl_app','public.location_stock','UPDATE') AS app_stock_writer,
      has_table_privilege('ozzyl_app','public.g16_opening_counts','INSERT') AS app_opening_writer,
      has_table_privilege('ozzyl_app','public.electronics_serial_pack_memberships','INSERT') AS app_pack_writer,
      has_table_privilege('ozzyl_app','public.electronics_serial_pack_memberships','DELETE') AS app_pack_delete,
      has_table_privilege('ozzyl_app','public.electronics_serial_pack_events','UPDATE') AS app_event_update,
      has_table_privilege('ozzyl_g16_bill_poster','public.invoice_payments','UPDATE') AS poster_money_writer`);
  // SEC-P0-001 independent reproduction proved a forged original GRN pack.
  // Fail closed until an authenticated narrow canonical writer is certified.
  assert.deepEqual(privileges.rows[0],
    {app_stock_writer:false,app_opening_writer:false,app_pack_writer:false,
      app_pack_delete:false,app_event_update:false,poster_money_writer:false});
  console.log('A00_COMBINED_SECURITY_HOLD app_direct_pack_insert=false trusted_writer_missing=true');
  const sameLedger=await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
  assert.deepEqual(sameLedger.rows,ledger.rows,'candidate SQL must not touch canonical manifest ledger');
  await db.query('COMMIT');
  inTransaction=false;
  console.log('A00_COMBINED_PG18_DDL_RLS_PASS applied=4 ledger_unchanged=87 candidate_numbered=false');
  console.log('A00_COMBINED_RELEASE_HOLD independent_role_lineage_and_original_lifecycle_required=true');
}catch(error){
  if(inTransaction)await db.query('ROLLBACK').catch(()=>undefined);
  console.error('A00_COMBINED_PG18_DDL_HOLD '+String((error as Error).message).slice(0,450));
  process.exitCode=1;
}finally{
  await db.end().catch(()=>undefined);
}
