import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
const qa=readFileSync(join(root,'scripts/a00-v1-231-cash-only-privileged-tamper-qa.mjs'),'utf8');
test('privileged CASH-only fault source is disposable and never changes production money writers',()=>{
 for(const token of [
  "A00_G16_231_CASH_ONLY_TAMPER_QA",
  "process.env.NODE_ENV,'test'",
  "'DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'",
  "'g16qa'","A00_QA_DISPOSABLE_ONLY",
  'SECURITY DEFINER',
  'REVOKE ALL ON FUNCTION public.a00_qa_cash_only_tamper',
  'writeOriginalApprovedWarrantyNonstockTx',
  'g16_tracked_refund_allocation_complete_guard IMMEDIATE',
  "tampered&&e.code==='23514'",
  'assert.deepEqual(await facts(),beforeTamper)',
  'A00_231_SOLE_CASH_PRIVILEGED_FAULT_DEFERRED_DENIED_ROLLBACK_PASS',
  'AGENT6_CANONICAL_DISPOSABLE_DESTROYED'
 ]) assert.ok(qa.includes(token),'Missing negative security guard '+token);
 assert.ok(qa.includes("assert.deepEqual(sole.rows,[{method:'CASH',amount:'500'}])"));
 assert.doesNotMatch(qa,/ALTER\s+TABLE\s+refund_records|GRANT\s+DELETE\s+ON\s+public\.refund_records\s+TO\s+ozzyl_app/i);
});
test('original public application is not given an ephemeral money-writer mutation command',()=>{
 const original=readFileSync(join(root,'scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'),'utf8');
 const production=readFileSync(join(root,'src/commerce/exchange-g16-warranty-original-return.ts'),'utf8');
 assert.doesNotMatch(original,/a00_qa_cash_only_tamper/);
 assert.doesNotMatch(production,/a00_qa_cash_only_tamper/);
 const guard=readFileSync(join(root,'sql/candidates/agent6_g16_post_funding_refund_guard_forward_successor_UNNUMBERED.sql'),'utf8');
 assert.match(guard,/G16_WARRANTY_REFUND_CONSERVATION_MISMATCH/);
 assert.match(guard,/G16_WARRANTY_REFUND_FULL_SOURCE_PROOF_REQUIRED/);
 assert.match(guard,/G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED/);
});
