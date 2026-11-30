/**
 * Agent 4: isolated compatibility probe for the original pharmacy G16 reservation.
 * Never accepts production URLs, a shared database or an already migrated target.
 * The existing A00 110 candidate manifest is source truth, not admitted migration.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import pg from 'pg';

if(process.env.NODE_ENV==='production'||process.env.AGENT4_PHARMACY_DISPOSABLE_QA!=='YES'||
 ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k]))
 throw Error('AGENT4_DISPOSABLE_QA_ONLY');
const port=process.env.G16_QA_PORT;
assert.match(port??'',/^55\d{3}$/);
const target=`127.0.0.1:${port}/g16qa`;
Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:'postgres://postgres@'+target,
 DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_APP_PASSWORD:'qa'});
const db=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL});
const manifest=JSON.parse(await readFile(new URL('../docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json',import.meta.url),'utf8'));
assert.equal(manifest.status,'QA_ONLY_NOT_ADMITTED');
assert.equal(manifest.baselineLedgerEntries,87);
assert.equal(manifest.candidates.length,110);
await db.connect();
try{
 const info=(await db.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS pg,to_regclass('public.schema_migrations') AS existing")).rows[0];
 assert.equal(info.db,'g16qa');assert.equal(Math.floor(info.pg/10000),18);assert.equal(info.existing,null);
 await db.query("DO $agent4_role$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_owner') THEN CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS; END IF; END $agent4_role$;");
 const {migrate}=await import('../src/migrate.js');
 await migrate();
 const original=(await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(original.length,87);
 await db.query('BEGIN');
 try{
  for(const [i,c] of manifest.candidates.entries()){
   assert.equal(c.order,i+1);assert.equal(c.admission,'NOT_ADMITTED');
   const bytes=await readFile(new URL('../'+c.path,import.meta.url));
   assert.equal(createHash('sha256').update(bytes).digest('hex'),c.sha256,c.path);
   try{await db.query(bytes.toString('utf8'));}catch(e){throw Error('A00_CANDIDATE_'+c.order+' '+c.path+' '+e.message,{cause:e});}
  }
  console.log('A00_110_CANDIDATES_APPLIED');
  const canonicalOrder=(await db.query("SELECT pg_get_functiondef('public.g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)'::regprocedure) AS body")).rows[0].body;
  assert.match(canonicalOrder,/G16_ORDER_BATCH_CUSTODY_NOT_CERTIFIED/);
  const canonicalSale=(await db.query("SELECT pg_get_functiondef('public.pharmacy092_apply_canonical_movement()'::regprocedure) AS body")).rows[0].body;
  assert.doesNotMatch(canonicalSale,/public\.pharmacy_g16_lot_locations/);
  // Probe the older ancestry without admitting or persisting its now-incompatible
  // stock/movement trigger bodies. Their removed relation names are unsafe in A00.
  const legacy=await readFile(new URL('../docs/pharmacy/sql/UNNUMBERED_PHARMACY_G16_RESERVATION.sql',import.meta.url),'utf8');
  await db.query('SAVEPOINT agent4_legacy_reservation');
  await db.query(legacy);
  const oldSale=(await db.query("SELECT pg_get_functiondef('public.pharmacy092_apply_canonical_movement()'::regprocedure) AS body")).rows[0].body;
  assert.match(oldSale,/public\.pharmacy_g16_lot_locations/);
  assert.equal((await db.query("SELECT to_regclass('public.pharmacy_g16_lot_locations') AS old")).rows[0].old,null);
  await db.query('ROLLBACK TO SAVEPOINT agent4_legacy_reservation');
  assert.equal((await db.query("SELECT to_regclass('public.pharmacy_g16_reservation_evidence') AS old")).rows[0].old,null);
  const oldReturn=await readFile(new URL('../docs/pharmacy/sql/UNNUMBERED_PHARMACY_G16_CUSTOMER_PARTIAL_RETURN.sql',import.meta.url),'utf8');
  assert.match(oldReturn,/public\.pharmacy_g16_transfer_evidence/);
  assert.equal((await db.query("SELECT to_regclass('public.pharmacy_g16_transfer_evidence') AS old")).rows[0].old,null);
  assert.ok((await db.query("SELECT to_regclass('public.g16_pharmacy_lot_location') AS canonical")).rows[0].canonical);
  console.log('PASS: ANCESTRAL_RESERVATION_RETURN_NOT_SAFE_TO_REMERGE');
  if(process.env.AGENT4_PHARMACY_POSTING_QA==='YES'){
   for(const candidate of ['agent4_pharmacy_g16_claims_UNNUMBERED.sql','agent4_pharmacy_g16_handover_UNNUMBERED.sql','agent4_pharmacy_g16_partial_release_UNNUMBERED.sql','agent4_pharmacy_g16_customer_return_UNNUMBERED.sql','agent4_pharmacy_g16_owner_expiry_UNNUMBERED.sql']){
    const source=await readFile(new URL('../sql/candidates/'+candidate,import.meta.url),'utf8');
    await db.query(source);
    console.log('AGENT4_QA_CANDIDATE_APPLIED',candidate);
   }
  }
  // Same restricted executor bootstrap as the original combined QA runner.
  await db.query('CREATE ROLE g16_writer LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE');
  await db.query('GRANT ozzyl_g16_executor TO g16_writer WITH INHERIT TRUE');
  await db.query('GRANT USAGE ON SCHEMA public TO g16_writer');
  assert.deepEqual((await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,original);
  await db.query('COMMIT');
  console.log('PASS: A00_110_PRESERVED_ORIGINAL_87_NO_LEGACY_ADMISSION');
 }catch(e){await db.query('ROLLBACK');throw e;}
}finally{await db.end();}
