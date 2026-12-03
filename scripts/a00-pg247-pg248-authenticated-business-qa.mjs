/**
 * PG247/PG248 authenticated business regression on the exact 232-entry review package.
 * Attested local Linux host only; hosted CI and external databases are always denied.
 */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {resolve} from 'node:path';

const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.NODE_ENV,'test','Explicit NODE_ENV=test is required');
assert.equal(process.platform,'linux','PG247/PG248 acceptance is restricted to the approved Linux server');
assert.equal(hostname(),'pcare','PG247/PG248 acceptance is restricted to host pcare');
assert.equal(process.env.OZZYL_LOCAL_CI,'1','Run only through the owner-approved local CI launcher');
assert.equal(process.env.OZZYL_LOCAL_CI_HOST,'pcare','Local CI host attestation is required');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,
  'Hosted CI/Codespaces/GitHub Actions are not acceptance');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','DATABASE_MIGRATION_URL','PGHOST','PGPORT','PGUSER','PGPASSWORD','PGDATABASE','G16_DATABASE_URL'])
  assert.ok(!process.env[key],'External database target denied: '+key);
const expectedSha=process.env.A00_PG247_PG248_EXPECTED_SHA;
assert.match(String(expectedSha||''),/^[0-9a-f]{40}$/,'A00_PG247_PG248_EXPECTED_SHA must name the immutable candidate SHA');
const head=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const branch=execFileSync('git',['branch','--show-current'],{cwd:root,encoding:'utf8'}).trim();
const dirty=execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim();
const expectedBranch=process.env.A00_PG247_PG248_EXPECTED_BRANCH??'task/a00-pg248-final-acceptance-20261130';
const expectedRemoteRef=process.env.A00_PG247_PG248_REMOTE_REF??'origin/task/a00-pg248-final-acceptance-20261130';
assert.equal(head,expectedSha,'QA source HEAD differs from the explicitly approved candidate SHA');
assert.equal(branch,expectedBranch,'QA must run on the explicitly approved final integrated candidate branch');
assert.equal(dirty,'','Exact-SHA acceptance requires a clean, immutable worktree');
const remoteHead=execFileSync('git',['rev-parse',expectedRemoteRef],{cwd:root,encoding:'utf8'}).trim();
const mainHead=execFileSync('git',['rev-parse','origin/main'],{cwd:root,encoding:'utf8'}).trim();
const ahead=Number(execFileSync('git',['rev-list','--count','origin/main..HEAD'],{cwd:root,encoding:'utf8'}).trim());
const behind=Number(execFileSync('git',['rev-list','--count','HEAD..origin/main'],{cwd:root,encoding:'utf8'}).trim());
assert.equal(remoteHead,expectedSha,'The pushed candidate branch must equal the immutable QA SHA; refresh origin refs first');
assert.equal(behind,0,'Candidate must include the latest Main before independent acceptance');
assert.ok(ahead>0,'Expected a review candidate ahead of Main, not the Main branch itself');
console.log('A00_PG247_PG248_EXACT_CANDIDATE_SHA '+head+' MAIN '+mainHead+' AHEAD '+ahead+' BEHIND '+behind);

function run(label,args,extraEnv,timeout=300000){
  const result=spawnSync(process.execPath,args,{
    cwd:root,
    env:{...process.env,...extraEnv},
    encoding:'utf8',
    timeout,
    maxBuffer:24*1024*1024
  });
  const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
  process.stdout.write(output);
  if(result.error||result.status!==0)
    throw Error(label+' failed: '+output.slice(-18000));
  return output;
}

const migration=run('PG247/PG248 migration/catalog compatibility',
  ['scripts/agent6-final-migrator-pg18-qa.mjs','business232'],
  {
    NODE_ENV:'test',
    AGENT6_MIGRATOR_DISPOSABLE_QA:'YES',
    A00_COMBINED_DISPOSABLE_QA:'YES',
    A00_PG247_FINANCE_COMPAT_QA:'YES',
    A00_PG248_FINANCE_COMPAT_QA:'YES',
    A00_232_ONE_SIDED_SERIAL_QA:'YES',
    A00_PG248_HISTORICAL_RECEIPT_QA:'YES',
    A00_232_ORIGINAL_CASH_QA:'YES'
  },1500000);
assert.match(migration,/A00_PG247_FINANCE_AFTER_PHARMACY_REPAIR_EFFECTIVE_WRITER_PASS/);
assert.match(migration,/A00_PG248_FINANCE_AFTER_PHARMACY_REPAIR_EFFECTIVE_SERIAL_GUARD_PASS/);
assert.match(migration,/A00_NUMBERED_232_ONE_SIDED_SERIAL_CUSTODY_PASS/);
assert.match(migration,/A00_NUMBERED_232_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS/);
assert.match(migration,/AGENT6_NUMBERED_232_COGS_SALVAGE_SCHEMA_AND_CLASSIFIER_PASS/);
assert.match(migration,/AGENT6_NUMBERED_232_COGS_RESTRICTED_APP_AND_MIGRATION_DENIAL_PASS/);
assert.match(migration,/A00_NUMBERED_232_AUTHENTICATED_CASH_AND_ZERO_BACKED_PASS/);
assert.match(migration,/A00_PG248_HISTORICAL_RECEIPT_ORIGINAL_FASTIFY_PG18_PASS/);
assert.match(migration,/A00_232_ORIGINAL_TRACKED_CASH_CORRECTION_PASS/);
assert.match(migration,/A00_232_ORIGINAL_IMMEDIATE_CASH_METHOD_PASS/);
assert.match(migration,/AGENT6_CANONICAL_DISPOSABLE_DESTROYED/);

const populated232=run('Unpatched populated 72-to-232 historical fixture rollback/replay/restore',
  ['scripts/agent6-final-migrator-pg18-qa.mjs','populated232'],
  {NODE_ENV:'test',AGENT6_MIGRATOR_DISPOSABLE_QA:'YES'},900000);
assert.match(populated232,/A00_NUMBERED_232_POPULATED_ATOMIC_ROLLBACK_160_PASS/);
assert.match(populated232,/A00_NUMBERED_232_POPULATED_72_HISTORY_AND_RESTORE_PASS/);

const sqlAdmission=run('A2 exact 232 effective catalog/RLS and seven-successor review',
  ['scripts/a2-independent-sql-232-pg18-qa.mjs'],
  {NODE_ENV:'test',AGENT6_V1_DISPOSABLE_PG18:'YES'});
assert.match(sqlAdmission,/A2_232_SEVEN_EFFECTIVE_SQL_CATALOG_PASS/);
assert.match(sqlAdmission,/A2_232_CANONICAL_PG18_PASS/);

const pharmacy=run('PG247 Pharmacy original COGS plus real React/Chromium/Fastify',
  ['scripts/a00-232-pharmacy-real-react-qa.mjs'],
  {NODE_ENV:'test',A00_232_PHARMACY_REAL_REACT_QA:'YES'},300000);
assert.match(pharmacy,/A00_232_ORIGINAL_REAL_REACT_CHROMIUM_PHARMACY_FASTIFY_PG18_PASS/);

const supplier=run('Supplier return and imported GRN/PO original Finance provenance',
  ['scripts/a00-232-supplier-finance-original-qa.mjs'],
  {NODE_ENV:'test',A00_SUPPLIER_COGS_SIDECAR_QA:'YES'},300000);
assert.match(supplier,/A00_232_SUPPLIER_COST_ORIGINAL_PG18_PASS/);
assert.match(supplier,/A00_232_SUPPLIER_IMPORTED_PURCHASE_COGS_EVENT_FINANCE_PARITY_PASS/);

const financeLoss=run('Original disposal/transit/refund/Pharmacy Finance parity',
  ['scripts/a00-232-finance-loss-original-qa.mjs'],
  {NODE_ENV:'test',A00_232_DISPOSAL_TRANSIT_ORIGINAL_QA:'YES'},300000);
assert.match(financeLoss,/A00_232_FINANCE_DISPOSAL_TRANSIT_ORIGINAL_PG18_PASS/);

const orderCash=run('Original authenticated order/collection and Cash Shift',
  ['scripts/a3-232-cash-order-qa.mjs'],
  {NODE_ENV:'test'},180000);
assert.match(orderCash,/A3_232_AUTHENTICATED_ORDER_AND_CASH_PASS/);

const business=run('PG247/PG248 authenticated business compatibility',
  ['scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'],
  {
    NODE_ENV:'test',
    AGENT6_G16_232_FULL_RETURN_QA:'YES',
    A00_COMBINED_DISPOSABLE_QA:'YES',
    A00_PG247_SERIAL_COMPAT_QA:'YES',
    A00_PG248_SERIAL_TRUSTED_WRITER_QA:'YES'
  });
assert.match(business,/A00_PG248_BODYHASH_AND_EXACT_CALLER_ALLOWLIST_PASS/);
assert.match(business,/A00_PG248_VALID_WARRANTY_NESTED_WRAPPER_PASS/);
assert.match(business,/AGENT6_G16_FULL_232_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS/);

const successorModes=['serial-partial','paid-partial','nonstock-disposal','immediate-mixed','tracked-mixed','sealed-transfer'];
for(const mode of successorModes){
  const extra=mode==='tracked-mixed'?{
    A00_FORGED_COMPLETE_APP_POSTER_QA:'YES',
    A00_PACK_EVENT_LINK_QA:'YES',
    // The legacy historical-cost transition branch intentionally returns
    // before positive Nonstock salvage. The real pre/post-COMMIT SIGKILL and
    // restart-replay path runs separately below on its own disposable fixture.
    A00_G16_232_HISTORICAL_COST_TRANSITION_QA:'YES',
    A00_G16_COMMIT_ACK_KILL_QA:'NO',
    A00_NONSTOCK_RESTART_REPLAY_QA:'NO'
  }:mode==='sealed-transfer'?{A00_G16_BRANCH_WAREHOUSE_COUNT_QA:'YES'}:{};
  const output=run('PG247/PG248 authenticated successor '+mode,
    ['scripts/a3-232-g16-business-qa.mjs',mode],
    {
      NODE_ENV:'test',
      A00_COMBINED_DISPOSABLE_QA:'YES',
      AGENT6_G16_232_FULL_RETURN_QA:'YES',
      A00_PG247_SERIAL_COMPAT_QA:'YES',
      A00_PG248_SERIAL_TRUSTED_WRITER_QA:'YES',
      ...extra
    },mode==='sealed-transfer'?2000000:1100000);
  const marker='A3_232_'+mode.replaceAll('-','_').toUpperCase()+'_ORIGINAL_AUTHENTICATED_PASS';
  assert.ok(output.includes(marker),'PG247/PG248 successor matrix receipt missing: '+marker);
  if(mode==='tracked-mixed'){
    assert.match(output,/A00_G16_232_HISTORICAL_TRANSITION_ROLLBACK_PASS/);
    assert.match(output,/A00_APP_POSTER_SAME_XID_MIXED_GRAPH_RECEIPT_VERIFIED_PASS/);
    assert.match(output,/A00_PG248_REAL_APP_POSTER_FULL_SAME_XID_FORGED_GRAPH_REJECTED_PASS/);
  }
}
console.log('A00_PG247_PG248_SIX_SUCCESSOR_BUSINESS_CASES_PASS');

// The original tracked-mixed paid return must also prove the positive Nonstock
// salvage commit boundary: PRECOMMIT SIGKILL rolls back every Finance/Stock/
// Serial/COGS/custody/idempotency/audit effect, POSTACK SIGKILL leaves exactly
// one durable commit, and restart/replay is exactly-once. The historical-cost
// negative branch above cannot reach this path, so it runs separately here.
const trackedMixedCrash=run('PG247/PG248 original tracked-mixed pre/post-COMMIT SIGKILL and restart replay',
  ['scripts/a3-232-g16-business-qa.mjs','tracked-mixed'],
  {
    NODE_ENV:'test',
    A00_COMBINED_DISPOSABLE_QA:'YES',
    AGENT6_G16_232_FULL_RETURN_QA:'YES',
    A00_PG247_SERIAL_COMPAT_QA:'YES',
    A00_PG248_SERIAL_TRUSTED_WRITER_QA:'YES',
    A00_FORGED_COMPLETE_APP_POSTER_QA:'YES',
    A00_PACK_EVENT_LINK_QA:'YES',
    A00_G16_232_HISTORICAL_COST_TRANSITION_QA:'NO',
    A00_G16_COMMIT_ACK_KILL_QA:'YES',
    A00_NONSTOCK_RESTART_REPLAY_QA:'YES'
  },1100000);
assert.ok(trackedMixedCrash.includes('A3_232_TRACKED_MIXED_ORIGINAL_AUTHENTICATED_PASS'));
assert.match(trackedMixedCrash,/A00_G16_REAL_PROCESS_SIGKILL_PRECOMMIT_ROLLBACK_PASS/);
assert.match(trackedMixedCrash,/A00_G16_REAL_PROCESS_SIGKILL_AFTER_COMMIT_ACK_PASS/);
assert.match(trackedMixedCrash,/A00_NONSTOCK_RESTART_POSTCOMMIT_REPLAY_PASS/);
assert.match(trackedMixedCrash,/A00_G16_232_TRACKED_MIXED_NONSTOCK_SOURCE_RECEIPT_PASS/,
  'Original fixture must consume AGENT_A_TRACKED_NONSTOCK_RESTORE_PASS and pack-open receipts');
assert.match(trackedMixedCrash,/A00_APP_POSTER_SAME_XID_MIXED_GRAPH_RECEIPT_VERIFIED_PASS/);
assert.match(trackedMixedCrash,/A00_PG248_REAL_APP_POSTER_FULL_SAME_XID_FORGED_GRAPH_REJECTED_PASS/);
console.log('A00_PG247_PG248_TRACKED_MIXED_SIGKILL_RESTART_EXACTLY_ONCE_PASS');

for(const mode of ['cash-role','cash-only']){
  const output=run('PG247/PG248 Warranty/Cash boundary '+mode,
    ['scripts/a00-232-warranty-boundary-qa.mjs',mode],
    {
      NODE_ENV:'test',
      A00_232_WARRANTY_BOUNDARY_QA:'YES',
      A00_COMBINED_DISPOSABLE_QA:'YES',
      A00_PG247_FINANCE_COMPAT_QA:'YES',
      A00_PG248_FINANCE_COMPAT_QA:'YES'
    },180000);
  const marker='A00_232_ORIGINAL_'+mode.replaceAll('-','_').toUpperCase()+'_AUTHENTICATED_FINANCE_BOUNDARY_PASS';
  assert.ok(output.includes(marker),'PG247/PG248 Warranty/Cash receipt missing: '+marker);
}
console.log('A00_PG247_PG248_WARRANTY_CASH_BOUNDARIES_PASS');

const replay=run('PG247/PG248 temporary 234 migration rollback/replay',
  ['scripts/a00-234-pg18-forward-qa.mjs'],
  {NODE_ENV:'test'},300000);
assert.match(replay,/A00_PG234_FORWARD_ROLLBACK_REPLAY_QUALIFICATION_PASS/);

const wal=run('PostgreSQL 18 server crash/WAL unknown-ack idempotency',
  ['scripts/a00-pg18-wal-crash-qa.mjs'],
  {NODE_ENV:'test',A00_PG18_WAL_CRASH_QA:'YES'},300000);
assert.match(wal,/A00_PG18_UNKNOWN_COMMIT_SERVER_CRASH_IDEMPOTENT_RECONCILIATION_PASS/);
assert.match(wal,/"status":"A00_LOCAL_PG18_CRASH_WAL_UNKNOWN_ACK_QA_PASS"/);
assert.match(wal,/"pgContainerRemoved":true/);

const a01=run('A01 full authenticated PostgreSQL 18 Fastify suite including Previous Bills historical receipt',
  ['--import','tsx','scripts/verify-a01-refund-qa.ts'],
  {NODE_ENV:'test',A01_FULL_SUITE:'1'},3700000);
assert.match(a01,/A01 FULL SERIAL DISPOSABLE QA PASS/);
assert.match(a01,/^ok \d+ - historical cashier receipt is own-only, read-only and cannot authorize refund\s*$/m,
  'Historical receipt case must actually execute and pass; skipped cases are not acceptance');

console.log('A00_PG247_PG248_AUTHENTICATED_BUSINESS_QA_PASS');
