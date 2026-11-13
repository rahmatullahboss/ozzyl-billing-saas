/**
 * A00 G11 Coupon 065 — production role audit, strictly READ ONLY.
 * Run from QA checkout. Checks current running Postgres; never creates
 * a login, sets credentials, executes migration, or enables coupon posting.
 * A validated future login name may be supplied as
 * G11_COUPON_EXPECTED_LOGIN_ROLE; its value and all secrets are not printed.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  expectedCouponLedger,auditCouponLedgerHistory,parseCouponLedgerProof
} from './g11-coupon065-ledger-proof.mjs';

const db='ozzyl-billing-postgres-1';
function docker(args){
  const r=spawnSync('docker',args,{encoding:'utf8',timeout:20000,
    maxBuffer:1024*1024});
  if(r.error||r.status!==0)
    throw Error('Coupon audit read-only Docker query failed');
  return r.stdout.trim();
}
let output;
try{
  assert.equal(process.env.BILLING_COMPOSE_PROJECT??'ozzyl-billing',
    'ozzyl-billing','Only canonical Billing project can be audited');
  assert.equal(docker(['inspect','-f',
    '{{ index .Config.Labels "com.docker.compose.project" }}',db]),
    'ozzyl-billing','Unexpected PostgreSQL Docker project');
  const role=process.env.G11_COUPON_EXPECTED_LOGIN_ROLE??'ozzyl_coupon_checkout';
  assert.match(role,/^ozzyl_coupon_[a-z0-9_]{1,42}$/,
    'Unexpected dedicated coupon login identifier');
  // The interpolated identifier is strict allowlisted and used as a SQL string
  // value only; no dynamic SQL identifier or secret is sent to PostgreSQL.
  const expectedHistory=await expectedCouponLedger(
    resolve(dirname(fileURLToPath(import.meta.url)),'..'));
  const sql=`BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
  WITH login AS (
    SELECT oid,rolcanlogin,rolsuper,rolinherit,rolbypassrls,rolcreaterole,
      rolcreatedb,rolreplication
    FROM pg_roles WHERE rolname='${role}'
  ), grants AS (
    SELECT count(*)::int AS total,
      count(*) FILTER (WHERE gr.rolname IN ('ozzyl_app','ozzyl_coupon_writer')
        AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option)::int AS allowed
    FROM pg_auth_members m JOIN pg_roles gr ON gr.oid=m.roleid
    WHERE m.member=(SELECT oid FROM login)
  )
  SELECT
    (SELECT count(*)::int FROM schema_migrations)::text,
    (SELECT count(*)::int FROM pg_class WHERE relkind='r'
      AND relname IN ('g11_coupon_offers','g11_coupon_redemptions',
        'g11_coupon_reversals'))::text,
    (SELECT count(*)::int FROM pg_class WHERE relkind='r'
      AND relname IN ('g11_coupon_offers','g11_coupon_redemptions',
        'g11_coupon_reversals') AND relrowsecurity AND relforcerowsecurity)::text,
    (SELECT EXISTS(SELECT 1 FROM schema_migrations
      WHERE filename='065_g11_coupon_financial_ledger.sql'))::text,
    (SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_coupon_writer'
       AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
       AND NOT rolcreaterole AND NOT rolcreatedb))::text,
    (SELECT EXISTS(SELECT 1 FROM login WHERE rolcanlogin AND rolinherit
       AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
       AND NOT rolcreatedb AND NOT rolreplication))::text,
    (SELECT total=2 AND allowed=2 FROM grants)::text,
    (SELECT count(*)::int FROM pg_trigger
      WHERE tgname IN (
        'g11_coupon_closed_invoice_requires_compensation',
        'g11_coupon_partial_event_requires_compensation')
        AND tgdeferrable AND tginitdeferred AND tgenabled IN ('O','A'))::text,
    (SELECT NOT EXISTS(
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles receiver ON receiver.oid=m.member
      JOIN pg_roles granted ON granted.oid=m.roleid
      WHERE receiver.rolname='ozzyl_app'
        AND granted.rolname='ozzyl_coupon_writer'))::text;
  SELECT 'G11_065_LEDGER|'||filename||'|'||checksum
    FROM schema_migrations ORDER BY filename;
  ROLLBACK;`;
  const raw=docker(['exec',db,'psql','-X','-A','-t','-U','ozzyl_owner',
    '-d','ozzyl_billing','-v','ON_ERROR_STOP=1','-F','|','-c',sql]);
  const row=raw.split(/\r?\n/).find(x=>/^\d+\|\d+\|\d+\|(?:t|f|true|false)\|(?:t|f|true|false)\|(?:t|f|true|false)\|(?:t|f|true|false)\|\d+\|(?:t|f|true|false)$/.test(x));
  assert.ok(row,'Coupon audit result not parseable');
  const [ledger,tables,forced,migration,group,login,grants,guards,appNotWriter]=row.split('|');
  const yes=(value)=>value==='t'||value==='true';
  const ledgerProof=auditCouponLedgerHistory(
    parseCouponLedgerProof(raw),expectedHistory);
  const ready=ledger==='61'&&tables==='3'&&forced==='3'&&
    ledgerProof.status==='G11_065_EXACT_LEDGER_INSTALLED'&&
    guards==='2'&&yes(appNotWriter)&&
    yes(migration)&&yes(group)&&yes(login)&&yes(grants);
  output={
    status:ready?'G11_COUPON065_LOGIN_SCHEMA_READY_FOR_RELEASE_SIGNOFF':
      'G11_COUPON065_LOGIN_SCHEMA_HOLD',
    canonicalMigrations:Number(ledger),
    couponTables:Number(tables),forceRlsTables:Number(forced),
    migrationChecksumEvidence:ledgerProof.status,
    allRecordedChecksumsMatch:ledgerProof.allRecordedChecksumsMatch,
    historicalChecksumAndNamespaceErrors:ledgerProof.errors,
    exact61MigrationHistory:ledgerProof.status==='G11_065_EXACT_LEDGER_INSTALLED',
    candidate065Sha256:expectedHistory.candidateSha256,
    migration065Registered:yes(migration),
    writerGroupNoLogin:yes(group),
    dedicatedLoginLeastPrivilege:yes(login),
    exactTwoInheritedNonSetNonAdminRoles:yes(grants),
    activeDeferredFinancialGuards:Number(guards),
    genericPosNotCouponWriter:yes(appNotWriter),
    writesPerformed:false,credentialsLogged:false,
    couponPostingAuthorized:false,productionGo:false
  };
  if(!ready)process.exitCode=2;
}catch(error){
  process.exitCode=2;
  output={status:'G11_COUPON065_LOGIN_SCHEMA_AUDIT_FAILED',
    reason:String(error?.message??error).slice(0,160),
    writesPerformed:false,productionGo:false};
}finally{console.log(JSON.stringify(output));}
