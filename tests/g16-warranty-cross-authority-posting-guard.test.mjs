import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import test from 'node:test';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source=relative=>readFileSync(resolve(repo,relative),'utf8');

/**
 * A source-level safety tripwire, NOT proof of actual PostgreSQL authorization.
 * A00 must replace this HOLD with authenticated PG18 positive posting evidence
 * only after admitting a reviewed, exact-claim-scoped cross-authority command.
 */
test('ACTIVE G16 physical return retains real session principal and original actor/epoch',()=>{
  const original=source('sql/candidates/a00_partial_return_cross_branch_nonstock_compat_UNNUMBERED.sql');
  assert.match(original,/session_user\s*<>\s*'ozzyl_app'/);
  assert.match(original,/current_setting\('app.shop_id',true\)/);
  assert.match(original,/g16_assert_actor\(p_shop,p_actor,p_session,'OWNER',true\)/);
  assert.match(original,/g16_shop_authority[^;]*mode='ACTIVE' AND epoch=p_epoch/);
  assert.match(original,/g16_lock_active_branch\(p_shop,branch,p_actor,'OWNER'\)/);
});

test('G10 restricted money executor remains a dedicated genuine session login',()=>{
  const runner=source('src/commerce/exchange-db.ts');
  const ports=source('src/commerce/exchange-canonical-writer-ports.ts');
  const allocation=source('sql/candidates/079_g10_non_cash_exchange_allocation.sql');
  assert.match(runner,/session_user\s*=\s*current_user/);
  assert.match(runner,/session_user NOT IN \('ozzyl_app','ozzyl_owner'\)/);
  assert.match(runner,/pg_has_role\(session_user,'ozzyl_exchange_writer','USAGE'\)/);
  assert.match(ports,/session_user\s*<>\s*'ozzyl_app' AND current_user=session_user/);
  assert.match(allocation,/session_user\s*<>\s*'ozzyl_app'/);
  assert.match(allocation,/CREATE CONSTRAINT TRIGGER g10_allocation_consistency/);
  assert.match(allocation,/CREATE CONSTRAINT TRIGGER g10_internal_payment_receipt/);
  assert.match(allocation,/CREATE CONSTRAINT TRIGGER g10_internal_refund_receipt/);
  assert.match(allocation,/REVOKE ALL ON public.g10_exchange_allocations FROM PUBLIC,ozzyl_app/);
});

test('legacy exchange and ordinary ACTIVE return never silently bypass the mismatch',()=>{
  const legacy=source('src/commerce/exchange-canonical-writer-ports.ts');
  const ordinary=source('src/order-partial-return-repository.ts');
  const advisory=source('src/commerce/exchange-g16-warranty-preflight.ts');
  assert.match(legacy,/g10LocationAuthorityActive\(tx,actor.shopId\)/);
  assert.match(legacy,/G10_ACTIVE_LOCATION_WRITER_PENDING/);
  assert.match(ordinary,/if\(g16&&warrantyReturn\)orderFail\('G10_ACTIVE_LOCATION_WRITER_PENDING'/);
  assert.match(advisory,/postingAllowed:\s*false/);
});

test('approved G16 warranty claims require their own original nonstock custody writer',()=>{
  const warranty=source('sql/candidates/serial_p0_g16_warranty_repair_UNNUMBERED.sql');
  const serial=source('sql/candidates/serial_p0_g16_exact_partial_return_UNNUMBERED.sql');
  const partial=source('sql/candidates/a00_partial_return_cross_branch_nonstock_compat_UNNUMBERED.sql');
  const pending=source('src/order-partial-return-repository.ts');
  assert.match(warranty,/CREATE FUNCTION public\.g16_serial_open_claim_return_guard\(\)/);
  assert.match(warranty,/c\.status IN\s*\('OPEN','IN_REPAIR','REPLACEMENT_APPROVED'\)/);
  assert.match(warranty,/G16_SERIAL_OPEN_WARRANTY_CLAIM/);
  assert.match(warranty,/G16_WARRANTY_REPAIR_PROTECTED_WRITER_REQUIRED/);
  assert.match(serial,/G16_SERIAL_PARTIAL_HISTORY_DENIED/);
  assert.match(serial,/session_user<>'ozzyl_app'/);
  // Existing G16 original refund cannot be relabelled as fake cash:
  // one exact warranty source needs its own verified noncash exchange pairing.
  assert.match(partial,/f\.method NOT IN\('CASH','MANUAL_BANK','MANUAL_MOBILE'\)/);
  assert.match(pending,/if\(g16&&warrantyReturn\)orderFail\('G10_ACTIVE_LOCATION_WRITER_PENDING'/);
});

test('two conflicting PostgreSQL session identities cannot be mistaken for a shared executor',()=>{
  const g16=(source('sql/candidates/a00_partial_return_cross_branch_nonstock_compat_UNNUMBERED.sql')
    .match(/session_user\s*<>\s*'([^']+)'/)??[])[1];
  const dedicated=(source('src/commerce/exchange-canonical-writer-ports.ts')
    .match(/session_user\s*<>\s*'([^']+)' AND current_user=session_user/)??[])[1];
  assert.equal(g16,'ozzyl_app');
  assert.equal(dedicated,'ozzyl_app');
  // G16 requires equality and G10 requires inequality to the SAME login.
  // SET ROLE changes current_user, not session_user. No single existing login
  // satisfies both; only a reviewed narrow SQL capability can safely bridge.
  assert.equal(g16,dedicated);
});
