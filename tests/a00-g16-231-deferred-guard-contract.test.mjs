import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
const read=p=>readFileSync(join(root,p),'utf8');
test('original protected warranty fault injection is opt-in and disposable 231 only',()=>{
 const code=read('scripts/a00-v1-231-warranty-deferred-adversarial-qa.mjs');
 assert.match(code,/A00_G16_DEFERRED_ORIGINAL_231_QA/);
 assert.match(code,/NODE_ENV,'test'/);
 assert.match(code,/DATABASE_URL/);
 assert.match(code,/a00-v1-230-finance-original-qa\.mjs/);
 assert.match(code,/\.a00-231-warranty-deferred/);
 assert.match(code,/SET CONSTRAINTS g16_tracked_refund_allocation_complete_guard IMMEDIATE/);
 assert.match(code,/writeOriginalApprovedWarrantyNonstockTx/);
 assert.match(code,/lockG16WarrantyProtectedSourcesTx/);
 assert.match(code,/reachedRefundGuard&&e.code==='23514'/);
 assert.match(code,/\['CASH','MANUAL_BANK','MANUAL_MOBILE','EXCHANGE_CREDIT'\]/);
 assert.match(code,/A00_231_G16_UNAUTHORIZED_DIRECT_REFUND_FOUR_METHODS_42501_OR_23514_PASS/);
 assert.match(code,/e.code==='42501'\|\|\(e.code==='23514'/);
 assert.match(code,/assert.deepEqual\(await facts\(\),noMoneyBefore\)/);
 assert.match(code,/AGENT6_CANONICAL_DISPOSABLE_DESTROYED/);
 assert.doesNotMatch(code,/ALTER TABLE|DROP TABLE|DROP TRIGGER|REVOKE ALL ON/i);
});
test('protected original refund SQL still has deferred same-XID G10 and physical CASH fences',()=>{
 const sql=read('sql/candidates/agent6_g16_post_funding_refund_guard_forward_successor_UNNUMBERED.sql');
 for(const token of ['G16_TRACKED_REFUND_ALLOCATION_REQUIRED',
  'G16_WARRANTY_REFUND_FULL_SOURCE_PROOF_REQUIRED',
  'G16_WARRANTY_REFUND_CONSERVATION_MISMATCH',
  'G16_WARRANTY_REFUND_G10_ORIGINAL_PAIR_REQUIRED',
  'G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED',
  'pg_current_xact_id()','g10_exchange_cash_refund_links','cash_refund_payouts','cash_drawer_events'])
   assert.ok(sql.includes(token),'Missing DB contract '+token);
 const prior=read('scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts');
 assert.match(prior,/const beforeCash=await facts\(\)/);
 assert.doesNotMatch(prior,/A00_231_PROTECTED_ORIGINAL_REFUND_WITHOUT_G10_AND_CASH_DEFERRED_DENIED_PASS/,
  'Original test file must not be modified');
});
