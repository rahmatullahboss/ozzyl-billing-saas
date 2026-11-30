/** Replays ONLY the nine A00 QA-only successors on a disposable PG18 instance. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
if(process.env.NODE_ENV==='production'||process.env.AGENT3_MIXED_DISPOSABLE_QA!=='YES')
 throw Error('DISPOSABLE_ONLY');
const port=process.env.G16_QA_PORT;
assert.match(port??'',/^55\d{3}$/);
const c=new pg.Client({connectionString:'postgres://postgres@127.0.0.1:'+port+'/g16qa'});
const extra=[
 'agent1_g16_one_sided_serial_custody_UNNUMBERED.sql',
 'agent3_original_cash_payment_reclassification_UNNUMBERED.sql',
 'agent4_pharmacy_g16_claims_UNNUMBERED.sql',
 'agent4_pharmacy_g16_handover_UNNUMBERED.sql',
 'agent4_pharmacy_g16_partial_release_UNNUMBERED.sql',
 'agent4_pharmacy_g16_customer_return_UNNUMBERED.sql',
 'agent4_pharmacy_g16_owner_expiry_UNNUMBERED.sql',
 'agent3_immediate_cash_method_successor_UNNUMBERED.sql',
 'a00_agent3_cash_drawer_acl_successor_UNNUMBERED.sql'
];
try{
 await c.connect();
 const proof=(await c.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regprocedure('public.g16_post_original_manual_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text)') IS NOT NULL ready")).rows[0];
 assert.deepEqual([proof.db,Math.floor(proof.v/10000),proof.ledger,proof.ready],['g16qa',18,87,true]);
 await c.query('BEGIN');
 try{
  for(const f of extra){
   const sql=await readFile(new URL('../sql/candidates/'+f,import.meta.url),'utf8');
   await c.query(sql);
   console.log('QA_OVERLAY_APPLIED',f);
  }
  const a=(await c.query("SELECT has_function_privilege('ozzyl_app','public.g16_adjust_original_cash_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text)','EXECUTE') AS legacy,has_function_privilege('ozzyl_app','public.g16_post_original_manual_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text)','EXECUTE') AS canonical")).rows[0];
  assert.deepEqual(a,{legacy:false,canonical:true});
  assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,87);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}
 console.log('PASS 87 original ledger unchanged; 110 plus 9 disposable QA overlays, legacy function denied, canonical drawer allowed');
}finally{await c.end();}
