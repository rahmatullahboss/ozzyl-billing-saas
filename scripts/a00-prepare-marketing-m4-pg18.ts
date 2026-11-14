/** A00 M4 source readback: DISPOSABLE localhost PG18 only; no writes. */
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
if(process.env.A00_MARKETING_M4_DISPOSABLE_QA!=='YES'||
   process.env.NODE_ENV!=='test')throw Error('A00_G11M4_EXPLICIT_GUARD_REQUIRED');
const db=new pg.Client({connectionString:
  'postgresql://ozzyl_owner@127.0.0.1:55679/ozzyl_billing',
  connectionTimeoutMillis:3000});
try{
  await db.connect();
  const v=Number((await db.query('SHOW server_version_num')).rows[0].server_version_num);
  if(v<180000||v>=190000)throw Error('A00_MARKETING_M4_PG18_ONLY');
  const baseline=await db.query(`SELECT
    to_regclass('public.g11_campaigns') IS NOT NULL AS m3,
    to_regclass('public.g11_marketing_verified_channel_events') IS NOT NULL AS m4,
    to_regclass('public.invoices') IS NOT NULL AS invoice_schema`);
  // The Agent09-M fixture applies both M3 and M4 in a single synthetic database
  // after raw canonical files; it has no schema_migrations evidence table.
  if(!baseline.rows[0].m3||!baseline.rows[0].m4||!baseline.rows[0].invoice_schema||
     MIGRATION_FILES.length!==71)
    throw Error('A00_MARKETING_M4_EXPECTS_CANONICAL_AND_BOTH_CANDIDATES');
  const privileges=await db.query(`SELECT
    has_table_privilege('ozzyl_app','g11_marketing_verified_channel_events','INSERT') AS app_insert,
    has_table_privilege('ozzyl_marketing_writer','g11_marketing_verified_channel_events','INSERT') AS writer_insert,
    (SELECT count(*)::int FROM pg_class WHERE relname IN (
      'g11_marketing_verified_channel_events','g11_marketing_provider_accounts')
      AND relrowsecurity AND relforcerowsecurity) AS forced`);
  const r=privileges.rows[0];
  if(r.app_insert||!r.writer_insert||r.forced!==2)throw Error('A00_M4_RLS_GRANT_BOUNDARY_INVALID');
  console.log(JSON.stringify({status:'A00_MARKETING_M4_DISPOSABLE_READBACK_PASS',
    canonicalMigrations:MIGRATION_FILES.length,m3M4SqlUnregistered:true,forcedRls:r.forced,
    appInsertDenied:true,productionMutated:false}));
}finally{await db.end().catch(()=>undefined);}
