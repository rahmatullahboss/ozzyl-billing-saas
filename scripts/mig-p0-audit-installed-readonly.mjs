/**
 * MIG-P0: per-installation, metadata-only migration history inspection.
 * No implicit target, secrets in output, SQL writes, migrations, feature flags or deploy.
 * Example (operator-owned read-only credentials):
 * MIG_P0_INSPECTION_APPROVED=1 MIG_P0_INSTALLATION_ID=qa-01
 * MIG_P0_EXPECTED_HOST=127.0.0.1 MIG_P0_EXPECTED_DATABASE=ozzyl_billing
 * MIG_P0_READONLY_URL=postgres://reader:...@127.0.0.1:5432/ozzyl_billing
 * node --import tsx scripts/mig-p0-audit-installed-readonly.mjs
 */
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {
  MIGRATION_FILES, assertMigrationNamespaceCompatible, assertMigrationPrefix,
  findMigrationNamespaceCollisions
} from '../src/migration-manifest.js';

function sha256(bytes) {return createHash('sha256').update(bytes).digest('hex');}
async function sourceManifest() {
  const expected = new Map();
  for (const filename of MIGRATION_FILES) {
    if (expected.has(filename)) throw Error('DUPLICATE_MANIFEST_FILE');
    const sql = await readFile(new URL('../sql/'+filename,import.meta.url));
    expected.set(filename, sha256(sql));
  }
  const duplicates = findMigrationNamespaceCollisions(MIGRATION_FILES,[]);
  if (duplicates.length) throw Error('SOURCE_NUMERIC_COLLISION');
  return expected;
}

export async function auditInstalled({env=process.env, Client=pg.Client}={}) {
  // Do not contact any DB, including local QA, without an explicit operator fence.
  if (env.MIG_P0_INSPECTION_APPROVED !== '1') throw Error('OPERATOR_READONLY_APPROVAL_REQUIRED');
  const id = env.MIG_P0_INSTALLATION_ID;
  if (!id || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,79}$/.test(id)) throw Error('INSTALLATION_ID_REQUIRED');
  const host = env.MIG_P0_EXPECTED_HOST;
  const database = env.MIG_P0_EXPECTED_DATABASE;
  const url = env.MIG_P0_READONLY_URL;
  if (!host || !database || !url) throw Error('EXPECTED_HOST_DATABASE_AND_READONLY_URL_REQUIRED');
  let target;
  try {target = new URL(url);} catch {throw Error('INVALID_TARGET_URL');}
  if (!['postgres:','postgresql:'].includes(target.protocol) ||
      target.hostname !== host || decodeURIComponent(target.pathname.slice(1)) !== database ||
      !target.username || !target.password) throw Error('TARGET_IDENTITY_FENCE_MISMATCH');
  if (env.MIG_P0_EXPECTED_USERNAME && decodeURIComponent(target.username)!==env.MIG_P0_EXPECTED_USERNAME)
    throw Error('TARGET_ROLE_FENCE_MISMATCH');

  const expected = await sourceManifest();
  const client = new Client({connectionString:url,connectionTimeoutMillis:5000,
    query_timeout:5000,application_name:'mig-p0-readonly-audit'});
  let opened = false;
  try {
    await client.connect();
    // Every statement runs inside a PostgreSQL-enforced READ ONLY transaction.
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    opened = true;
    const readOnly = (await client.query('SHOW transaction_read_only')).rows[0]?.transaction_read_only;
    if (readOnly !== 'on') throw Error('DATABASE_READONLY_GUARD_FAILED');
    const meta=(await client.query(`SELECT current_database() AS database, current_user AS actor,
      current_setting('server_version_num')::integer AS server_version_num`)).rows[0];
    if (meta.database !== database || meta.actor !== decodeURIComponent(target.username))
      throw Error('CONNECTED_DATABASE_OR_ROLE_IDENTITY_MISMATCH');
    const role=(await client.query(`SELECT rolsuper,rolbypassrls,rolcreaterole,rolcreatedb
      FROM pg_roles WHERE rolname=current_user`)).rows[0];
    // Never audit with a superuser/BYPASSRLS/admin login.
    if (!role || role.rolsuper || role.rolbypassrls || role.rolcreaterole || role.rolcreatedb)
      throw Error('PRIVILEGED_AUDIT_LOGIN_REJECTED');
    const present=(await client.query(
      "SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present"
    )).rows[0].present;
    const records=present
      ?(await client.query(`SELECT filename,checksum,applied_at,baselined
         FROM public.schema_migrations ORDER BY applied_at,filename`)).rows
      :[];
    const recorded=new Map(records.map(row=>[row.filename,row.checksum]));
    const duplicateNames=records.length!==recorded.size;
    const unknown=records.filter(row=>!expected.has(row.filename)).map(row=>row.filename);
    const mismatched=records.filter(row=>expected.has(row.filename)&&expected.get(row.filename)!==row.checksum)
      .map(row=>({filename:row.filename,installed_sha256:row.checksum,source_sha256:expected.get(row.filename)}));
    const missing=MIGRATION_FILES.filter(filename=>!recorded.has(filename));
    const numberConflicts=[];
    let historyGuard='PASS';
    try {
      assertMigrationNamespaceCompatible(MIGRATION_FILES,records.map(x=>x.filename));
      if (!duplicateNames) assertMigrationPrefix(new Set(recorded.keys()));
    } catch (err) { historyGuard=String(err?.message||err).slice(0,250); }
    for (const collision of findMigrationNamespaceCollisions(
      MIGRATION_FILES,records.map(x=>x.filename).filter(x=>/^\d{3}_[a-z0-9_]+\.sql$/.test(x))
    )) numberConflicts.push(collision);
    const tables=(await client.query(`SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname`)).rows;
    const nonForcedRls=tables.filter(t=>t.relrowsecurity&&!t.relforcerowsecurity).map(t=>t.relname);
    await client.query('ROLLBACK'); opened=false;
    const sourceCompatible=present && records.length>0 && !duplicateNames && !unknown.length && !mismatched.length
      && !numberConflicts.length && historyGuard==='PASS';
    return {
      status:sourceCompatible?'SOURCE_PREFIX_COMPATIBLE_RELEASE_HOLD':'HISTORY_UNVERIFIED_RELEASE_HOLD',
      installation_id:id, database:meta.database, postgres_major:Math.floor(meta.server_version_num/10000),
      login_role:meta.actor, schema_migrations_present:present,
      manifest_count:expected.size, installed_count:records.length,
      verified_checksum_matches:records.length-unknown.length-mismatched.length,
      unknown, mismatched, missing, number_collisions:numberConflicts, history_guard:historyGuard,
      // applied_at is not a durable sequence: a batch transaction can give equal timestamps.
      installed_applied_at_timestamps:records.map(r=>({filename:r.filename,applied_at:r.applied_at,baselined:r.baselined})),
      original_application_order_certified:false,
      public_table_count:tables.length, public_rls_enabled_count:tables.filter(t=>t.relrowsecurity).length,
      public_rls_force_count:tables.filter(t=>t.relforcerowsecurity).length,
      non_force_rls_tables:nonForcedRls,
      g10_102_103_admitted:false, g16_candidate_admitted:false, serial_candidate_admitted:false,
      production_migration_executed:false, flags_changed:false, activation:false,
      operator_release_approval:false
    };
  } finally {
    if (opened) await client.query('ROLLBACK').catch(()=>{});
    await client.end().catch(()=>{});
  }
}
if (process.argv[1] && new URL('file://'+process.argv[1]).href === import.meta.url) {
  try {console.log(JSON.stringify(await auditInstalled()));}
  catch (error) {
    // Exclude any connection strings, driver diagnostics or credentials from output.
    const safe=String(error?.message||'AUDIT_FAILED');
    console.error('MIG_P0_READONLY_HOLD '+(
      /^(OPERATOR_|INSTALLATION_|EXPECTED_|INVALID_|TARGET_|MISSING_|DATABASE_|CONNECTED_|PRIVILEGED_|SOURCE_)/.test(safe)
        ? safe : 'DB_AUDIT_UNAVAILABLE_OR_UNVERIFIED'));
    process.exitCode=2;
  }
}
