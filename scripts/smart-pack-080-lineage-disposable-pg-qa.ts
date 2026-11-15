/**
 * Non-production PG18 rehearsal for an observed 065 -> 080 migration ledger.
 * Creates ONLY a fresh, randomly named localhost test database. Never connects
 * to a running production database, writes R2, changes cron or alters live data.
 *
 * This is structural evidence, NOT authorization to apply this sequence to a
 * genuine restored production copy without full backup/media/finance gates.
 */
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.js';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {assessSmartPackLedger} from './smart-pack-ledger-policy.mjs';

const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl);
const allowed=(url:URL,username:string)=>
  url.protocol==='postgres:'&&url.hostname==='127.0.0.1'&&url.port==='55492'&&
  url.username===username&&url.pathname==='/ozzyl_billing';
if(config.production||process.env.NODE_ENV==='production'||
   !allowed(app,'ozzyl_app')||!allowed(owner,'ozzyl_owner'))
  throw Error('REFUSED: 080 lineage rehearsal requires local disposable PG18 baseline');
assert.equal(MIGRATION_FILES.length,71);
assert.equal(MIGRATION_FILES[60],'065_g11_coupon_financial_ledger.sql');
assert.deepEqual(MIGRATION_FILES.slice(61,71),[
  '066_storefront_requests.sql','067_warranty_management.sql',
  '068_g07_cycle_count.sql','069_g08_product_variants.sql',
  '080_product_manufacturer_barcode_aliases.sql',
  '081_retail_smart_pack_groups.sql',
  '082_storefront_courier.sql','083_storefront_custom_domains.sql',
  '084_merchant_pathao_courier.sql','085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql','087_product_sale_units.sql'
]);

const name='ozzyl_r08_qa_'+randomBytes(8).toString('hex');
const url=(input:URL,database:string)=>{const next=new URL(input);next.pathname='/'+database;return next.toString();};
const admin=new pg.Client({connectionString:url(owner,'postgres')});
const dbOwnerUrl=url(owner,name),dbAppUrl=url(app,name);
const db=new pg.Client({connectionString:dbOwnerUrl});
const scripts=await Promise.all(MIGRATION_FILES.map(async filename=>{
  const sql=await readFile(new URL('../sql/'+filename,import.meta.url),'utf8');
  return {filename,sql,checksum:createHash('sha256').update(sql).digest('hex')};
}));
const sourceChecksums=new Map(scripts.map(s=>[s.filename,s.checksum]));
const ledger=()=>db.query('SELECT filename,checksum,applied_at::text AS applied_at FROM schema_migrations ORDER BY filename');
const rows=(result:{rows:Array<{filename:string;checksum:string}>})=>result.rows.map(
  ({filename,checksum})=>({filename,checksum}));
const runMigrator=()=>{
  const result=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{
    cwd:process.cwd(),encoding:'utf8',timeout:90000,maxBuffer:2*1024*1024,
    env:{...process.env,NODE_ENV:'test',DATABASE_URL:dbAppUrl,
      DATABASE_OWNER_URL:dbOwnerUrl,DATABASE_APP_PASSWORD:config.appPassword}
  });
  return {status:result.status,output:(result.stdout??'')+'\n'+(result.stderr??''),
    error:result.error};
};
let created=false,connected=false;
await admin.connect();
try{
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  await db.connect();connected=true;
  // Seed immutable historical 001-065 using the real source files.
  await db.query('BEGIN');
  try{
    await db.query(`CREATE TABLE schema_migrations(
      filename TEXT PRIMARY KEY,
      checksum TEXT NOT NULL CHECK(checksum ~ '^[a-f0-9]{64}$'),
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      baselined BOOLEAN NOT NULL DEFAULT false
    )`);
    for(const script of scripts.slice(0,61)){
      await db.query(script.sql);
      await db.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',
        [script.filename,script.checksum]);
    }
    await db.query('COMMIT');
  }catch(error){await db.query('ROLLBACK');throw error;}

  // Simulate the already-installed GTIN 080 from main, omitting 066-069.
  await db.query('BEGIN');
  try{
    const gtin=scripts[65];
    await db.query(gtin.sql);
    await db.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',
      [gtin.filename,gtin.checksum]);
    await db.query('COMMIT');
  }catch(error){await db.query('ROLLBACK');throw error;}

  // Historical catalog/physical stock must survive any additive catch-up.
  const user=randomUUID(),shop=randomUUID(),sku=randomUUID().slice(0,8),product=randomUUID();
  await db.query(
    "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'TEST',now())",
    [user,'lineage-'+sku+'@example.invalid','Lineage Synthetic Owner']);
  await db.query(
    "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
    [shop,'lineage-'+sku,'Synthetic Lineage Shop',user]);
  await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
  await db.query(
    "INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,'Synthetic Socks',$3,5500,true,true,12,'PCS')",
    [product,shop,'LINEAGE-'+sku]);
  const before=(await db.query('SELECT id,shop_id,unit_price_minor,stock_on_hand FROM catalog_products WHERE id=$1',[product])).rows[0];
  const source=await ledger();
  const observed=assessSmartPackLedger(rows(source),MIGRATION_FILES,sourceChecksums);
  assert.equal(observed.status,'KNOWN_MAIN_080_OUT_OF_ORDER_HOLD');
  assert.equal(source.rowCount,62);

  // A tampered already-applied GTIN080 checksum must fail BEFORE any later
  // migration SQL is attempted. All edits occur ONLY in this disposable DB.
  await db.query(
    "UPDATE schema_migrations SET checksum=$1 WHERE filename='080_product_manufacturer_barcode_aliases.sql'",
    ['0'.repeat(64)]);
  const rejected=runMigrator();
  assert.equal(rejected.error,undefined);
  assert.notEqual(rejected.status,0);
  assert.match(rejected.output,/MIGRATION_CHECKSUM_MISMATCH/);
  assert.equal((await ledger()).rowCount,62,'failed canonical migrator applied partial DDL');
  assert.equal((await db.query("SELECT to_regclass('public.retail_scan_groups') IS NULL AS absent")).rows[0].absent,true);
  assert.deepEqual((await db.query('SELECT id,shop_id,unit_price_minor,stock_on_hand FROM catalog_products WHERE id=$1',[product])).rows[0],before);
  await db.query(
    "UPDATE schema_migrations SET checksum=$1 WHERE filename='080_product_manufacturer_barcode_aliases.sql'",
    [scripts[65].checksum]);
  assert.deepEqual((await ledger()).rows,source.rows,'restoring synthetic checksum changed history');

  // The reviewed canonical migrator now recognizes exactly checksum-verified
  // 065→080, atomically installs missing 066–069 and additive 081 on local PG18.
  const forwarded=runMigrator();
  assert.equal(forwarded.error,undefined);
  assert.equal(forwarded.status,0,forwarded.output.slice(-1300));
  const forwardReceipt=JSON.parse(forwarded.output.trim().split(/\r?\n/).at(-1)??'{}');
  assert.deepEqual(
    {applied:forwardReceipt.applied,skipped:forwardReceipt.skipped,ledgerEntries:forwardReceipt.ledgerEntries},
    {applied:9,skipped:62,ledgerEntries:71}
  );
  const after=await ledger();
  assert.equal(after.rowCount,71);
  for(const old of source.rows){
    const current=after.rows.find(x=>x.filename===old.filename);
    assert.deepEqual(current,old,'original installed migration checksum or applied date changed');
  }
  const complete=assessSmartPackLedger(rows(after),MIGRATION_FILES,sourceChecksums);
  assert.equal(complete.status,'EXACT_CHECKSUM_PREFIX_READONLY');
  assert.equal(complete.pendingCount,0);
  const replay=runMigrator();
  assert.equal(replay.error,undefined);
  assert.equal(replay.status,0,replay.output.slice(-1300));
  const receipt=JSON.parse(replay.output.trim().split(/\r?\n/).at(-1)??'{}');
  assert.equal(receipt.applied,0);assert.equal(receipt.skipped,71);
  assert.deepEqual((await ledger()).rows,after.rows,'checksum replay changed original or reconciled history');
  assert.deepEqual((await db.query('SELECT id,shop_id,unit_price_minor,stock_on_hand FROM catalog_products WHERE id=$1',[product])).rows[0],before);
  const forced=await db.query(
    "SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname IN ('product_barcode_aliases','retail_scan_groups','retail_scan_group_items') AND relkind='r' ORDER BY relname");
  assert.equal(forced.rowCount,3);
  assert.ok(forced.rows.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
  const grants=await db.query(
    "SELECT has_table_privilege('ozzyl_app','retail_scan_group_items','UPDATE') AS can_update,has_table_privilege('ozzyl_app','retail_scan_group_items','DELETE') AS can_delete");
  assert.equal(grants.rows[0].can_update,false);
  assert.equal(grants.rows[0].can_delete,false);
  console.log(JSON.stringify({status:'DISPOSABLE_065_080_LINEAGE_REHEARSAL_PASS',
    originalLedger:62,tamperedChecksumMigrationDenied:true,
    canonicalForwardApplied:9,
    catchUpAppliedOnlyInDisposable:['066','067','068','069','081','082','083','084','085'],
    originalChecksumAndDatesUnchanged:true,manufacturer080Preserved:true,
    replayApplied:0,finalLedger:71,syntheticStockUnchanged:true,
    forcedRlsTables:3,productionDatabaseModified:false,
    trueProductionRestoreTest:false,releaseAuthorized:false}));
}finally{
  if(connected)await db.end().catch(()=>undefined);
  try{if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');}
  finally{await admin.end();}
}
