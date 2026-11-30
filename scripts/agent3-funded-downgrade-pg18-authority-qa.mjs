/**
 * Agent 3 funded-downgrade prerequisite/authority verification against a
 * disposable PostgreSQL 18 g16qa database only. NEVER live/admitted SQL.
 * Start with A00's 87+110 fresh schema; run this on a unique QA-only port.
 * The 038 original cash executor remains restricted, not auto-granted.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import pg from 'pg';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL',
  'G10_EXCHANGE_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT',
  'PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
  if(process.env[key])throw Error('UNSAFE_CONNECTION_ENV '+key);
assert.equal(process.env.AGENT3_FUNDED_DISPOSABLE_QA,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.match(process.env.G16_QA_PORT??'',/^55\d{3}$/);
const port=process.env.G16_QA_PORT;
const db=new pg.Client({connectionString:'postgres://postgres@127.0.0.1:'+port+'/g16qa'});
const originals=[
  'agent1_g16_one_sided_serial_custody_UNNUMBERED.sql',
  'agent3_original_cash_payment_reclassification_UNNUMBERED.sql',
  'agent3_immediate_cash_method_successor_UNNUMBERED.sql',
  'agent4_pharmacy_g16_claims_UNNUMBERED.sql',
  'agent4_pharmacy_g16_handover_UNNUMBERED.sql',
  'agent4_pharmacy_g16_partial_release_UNNUMBERED.sql',
  'agent4_pharmacy_g16_customer_return_UNNUMBERED.sql',
  'agent4_pharmacy_g16_owner_expiry_UNNUMBERED.sql',
  'a00_agent3_cash_drawer_acl_successor_UNNUMBERED.sql',
  'a00_pharmacy_claim_provenance_writer_successor_UNNUMBERED.sql'
];
const funded=[
  '079_g10_non_cash_exchange_allocation.sql',
  'agent2_g16_warranty_exchange_source_locks_UNNUMBERED.sql',
  'agent2_g16_warranty_return_commit_fence_UNNUMBERED.sql',
  'agent2_g16_warranty_exchange_resolution_UNNUMBERED.sql',
  '103_g10_physical_cash_split_evidence.sql',
  'agent2_g10_funded_full_return_UNNUMBERED.sql',
  'agent2_g10_funded_positive_backing_UNNUMBERED.sql',
  'agent3_g16_warranty_paid_source_allocator_UNNUMBERED.sql',
  'agent3_g16_warranty_funded_refund_commit_guard_UNNUMBERED.sql',
  'agent2_g16_claim_funded_same_tx_issuer_UNNUMBERED.sql'
];
try{
  await db.connect();
  const before=(await db.query(`
   SELECT current_database() AS name,
      current_setting('server_version_num')::int AS version,
      count(*)::int AS installed
   FROM schema_migrations`)).rows[0];
  assert.deepEqual([before.name,Math.floor(before.version/10000),before.installed],
    ['g16qa',18,87]);
  const ledger=(await db.query(
    'SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
  for(const name of [...originals,...funded]){
    const sql=readFileSync('sql/candidates/'+name,'utf8');
    await db.query(sql);
    console.log('QA_ONLY_STAGED '+name);
  }
  assert.deepEqual((await db.query(
    'SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,ledger);
  const p=(await db.query(`
   SELECT
     to_regprocedure('public.g16_post_funded_claim_original_g10_pair(uuid,uuid,uuid,uuid,uuid,text,bigint)') IS NOT NULL AS g10_pair,
     to_regprocedure('public.g16_allocate_original_warranty_paid_source(uuid,uuid,uuid,uuid,uuid,text)') IS NOT NULL AS paid_source,
     to_regprocedure('public.confirm_physical_cash_refund(uuid,uuid,uuid,uuid,bigint,text,text)') IS NOT NULL AS original_038,
     has_function_privilege('ozzyl_app',
       'public.confirm_physical_cash_refund(uuid,uuid,uuid,uuid,bigint,text,text)','EXECUTE') AS app_direct_cash,
     has_function_privilege('ozzyl_cash_refund_executor',
       'public.confirm_physical_cash_refund(uuid,uuid,uuid,uuid,bigint,text,text)','EXECUTE') AS restricted_cash,
     pg_has_role('ozzyl_app','ozzyl_cash_refund_executor','MEMBER') AS app_cash_membership,
     (SELECT count(*)::int FROM schema_migrations) AS original_count`)).rows[0];
  assert.deepEqual(p,{
    g10_pair:true,paid_source:true,original_038:true,
    app_direct_cash:false,restricted_cash:true,
    app_cash_membership:false,original_count:87
  });
  console.log('PG18_FUNDED_SCHEMA_AUTHORITY_PASS',JSON.stringify(p));
  console.log('SINGLE_XID_038_BRIDGE_NOT_ADMITTED: original app login cannot directly execute protected cash payout');
}finally{await db.end();}
