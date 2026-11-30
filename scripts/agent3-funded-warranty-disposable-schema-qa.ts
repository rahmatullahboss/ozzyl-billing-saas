/** Isolated PostgreSQL 18 QA ONLY. NEVER production, installed DB or migrations.
 * Applies A00 ten staged successors + original provisional G10 079/103 +
 * Agent 2 required custody/resolution and funded entitlement proposals and
 * Agent 3's narrow original-payment source allocator. This is NOT admission.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {readFile as read} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const AGENT2_PIN='4484535f914b8ed10554c519fd92ddb894f8f06e';
for(const env of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL',
 'CASH_REFUND_DATABASE_URL','G10_EXCHANGE_DATABASE_URL','PGHOST','PGPORT',
 'PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[env])throw Error('EXISTING_CONNECTION_DENIED '+env);
if(process.env.NODE_ENV==='production'||process.env.AGENT3_FUNDED_DISPOSABLE_QA!=='YES'||
 !/^55\d{3}$/.test(process.env.G16_QA_PORT??''))throw Error('DISPOSABLE_PG18_ONLY');
const target='postgres://postgres@127.0.0.1:'+process.env.G16_QA_PORT+'/g16qa';
const client=new pg.Client({connectionString:target});
const files=[
 'a00_pharmacy_claim_provenance_writer_successor_UNNUMBERED.sql',
 '079_g10_non_cash_exchange_allocation.sql',
 '103_g10_physical_cash_split_evidence.sql',
 'agent2_g16_warranty_exchange_source_locks_UNNUMBERED.sql',
 'agent2_g16_warranty_return_commit_fence_UNNUMBERED.sql',
 'agent2_g16_warranty_exchange_resolution_UNNUMBERED.sql',
 'agent2_g10_funded_full_return_UNNUMBERED.sql',
 'agent2_g10_funded_positive_backing_UNNUMBERED.sql',
 'agent3_g16_warranty_paid_source_allocator_UNNUMBERED.sql',
 'agent3_g16_warranty_funded_refund_commit_guard_UNNUMBERED.sql'
] as const;
try{
 await client.connect();
 const initial=(await client.query("SELECT current_database() db,current_setting('server_version_num')::int version,(SELECT count(*)::int FROM schema_migrations) originals,to_regrole('ozzyl_g16_refund_allocation_writer') IS NOT NULL origin")).rows[0];
 assert.deepEqual([initial.db,Math.floor(initial.version/10000),initial.originals,initial.origin],['g16qa',18,87,true]);
 for(const file of files){
   const sql=file.startsWith('agent2_g10_funded_')
      ?execFileSync('git',['show',AGENT2_PIN+':sql/candidates/'+file],{encoding:'utf8'})
      :await read(new URL('../sql/candidates/'+file,import.meta.url),'utf8');
   await client.query(sql);
   console.log('QA_ONLY_SOURCE_APPLIED',file);
 }
 const permission=(await client.query(`SELECT
    has_function_privilege('ozzyl_app',
      'public.g16_allocate_original_warranty_paid_source(uuid,uuid,uuid,uuid,uuid,text)','EXECUTE') AS app_command,
    has_table_privilege('ozzyl_app','g16_refund_payment_allocations','INSERT') AS app_allocation_insert,
    has_table_privilege('ozzyl_app','g10_exchange_allocations','INSERT') AS app_g10_insert,
    has_table_privilege('ozzyl_g16_refund_allocation_writer',
      'g16_refund_payment_allocations','INSERT') AS original_writer_insert,
    has_table_privilege('ozzyl_g16_refund_allocation_writer',
      'g10_exchange_allocations','INSERT') AS origin_g10_insert,
    has_table_privilege('ozzyl_g16_refund_allocation_writer','g10_exchange_cash_refund_links','SELECT') AS original_cash_link_read,
    has_table_privilege('ozzyl_g16_refund_allocation_writer','g10_exchange_cash_refund_links','INSERT') AS original_cash_link_insert,
    (SELECT count(*)::int FROM pg_policies WHERE schemaname='public' AND tablename='g10_exchange_cash_refund_links' AND policyname='agent3_warranty_g10_cash_split_source_read' AND cmd='SELECT') AS exact_cash_split_policy,
    (SELECT count(*)::int FROM schema_migrations) AS originals`)).rows[0];
 assert.deepEqual(permission,{app_command:true,app_allocation_insert:false,
   app_g10_insert:false,original_writer_insert:true,origin_g10_insert:false,
    original_cash_link_read:true,original_cash_link_insert:false,exact_cash_split_policy:1,originals:87});
 console.log('PASS 87 original registered immutable; 110+9+1 A00 and 079/103/Agent2/Agent3 QA proposals ONLY');
 console.log('PASS app cannot insert money allocation/G10, original allocator retains narrow existing writer');
 const restricted=(await client.query(`SELECT
    (SELECT NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolbypassrls
      FROM pg_roles WHERE rolname='ozzyl_g16_refund_allocation_writer') AS no_login,
    pg_has_role('ozzyl_app','ozzyl_g16_refund_allocation_writer','MEMBER') AS app_inherits,
    EXISTS(SELECT 1 FROM pg_trigger t
      WHERE t.tgrelid='public.refund_records'::regclass
        AND t.tgname='g16_tracked_refund_allocation_complete_guard'
        AND t.tgfoid='public.g16_tracked_refund_allocation_complete_guard()'::regprocedure
        AND NOT t.tgisinternal) AS original_refund_trigger,
    (position('G16_WARRANTY_REFUND_G10_ORIGINAL_PAIR_REQUIRED'
      IN pg_get_functiondef('public.g16_tracked_refund_allocation_complete_guard()'::regprocedure))>0)
      AS claim_bound_forward_guard`)).rows[0];
  assert.deepEqual(restricted,{no_login:true,app_inherits:false,
    original_refund_trigger:true,claim_bound_forward_guard:true});
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL ROLE ozzyl_g16_refund_allocation_writer');
    await client.query("SELECT set_config('app.shop_id',$1,true)",[randomUUID()]);
    assert.equal((await client.query('SELECT count(*)::int n FROM g10_exchange_cash_refund_links')).rows[0].n,0);
  } finally { await client.query('ROLLBACK'); }
  console.log('PASS NOLOGIN original allocator can tenant-read CASH links and original deferred claim-bound refund gate is installed');
  // The real ordinary application LOGIN can execute this original source
 // command, but an arbitrary tenant/actor/claim has NO original payment to
 // attribute. Its failure must not leave either original allocation journal.
 const ordinary=new pg.Client({connectionString:'postgres://ozzyl_app@127.0.0.1:'+process.env.G16_QA_PORT+'/g16qa'});
 await ordinary.connect();
 try{
  await ordinary.query('BEGIN');
  const [shop,claim,original,refund,actor]=Array.from({length:5},()=>randomUUID());
  await ordinary.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await assert.rejects(ordinary.query(
   'SELECT public.g16_allocate_original_warranty_paid_source($1,$2,$3,$4,$5,$6)',
   [shop,claim,original,refund,actor,'synthetic-absent-source-owner-hash']),
   (error:unknown)=>['42501','23514'].includes((error as {code?:string}).code??''),
   'Unprovisioned app actor and forged paid source must be denied');
  await ordinary.query('ROLLBACK');
 }finally{await ordinary.end();}
 assert.equal((await client.query('SELECT count(*)::int n FROM g16_refund_payment_allocations')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::int n FROM g10_exchange_allocations')).rows[0].n,0);
 console.log('PASS real app LOGIN forged source denied, G16/G10 original allocation tables remain empty');
}finally{await client.end();}
