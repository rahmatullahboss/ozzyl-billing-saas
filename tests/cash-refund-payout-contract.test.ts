import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const sql=readFileSync(new URL('../sql/038_physical_cash_refund_evidence.sql',import.meta.url),'utf8');
const routes=readFileSync(new URL('../src/retail/cash-refund-payout-routes.ts',import.meta.url),'utf8');
const db=readFileSync(new URL('../src/db.ts',import.meta.url),'utf8');

test('G03 038 adds after 037 without rewriting canonical 031',()=>{
  const cashRefundIndex=MIGRATION_FILES.indexOf('038_physical_cash_refund_evidence.sql');
  assert.ok(cashRefundIndex>0,'038 migration must exist in the canonical manifest');
  assert.equal(MIGRATION_FILES[cashRefundIndex-1],'037_cash_drawer_source_guard.sql');
  assert.ok(MIGRATION_FILES.indexOf('039_supplier_paid_return_receivables.sql')>cashRefundIndex,
    '039 must remain a forward-only migration after 038');
  assert.equal(MIGRATION_FILES.includes('031_label_print_preferences.sql'),true);
  assert.equal(new Set(MIGRATION_FILES.map(x=>x.slice(0,3))).size,MIGRATION_FILES.length);
});
test('G03 refund payout immutable, same-shop sourced and RLS protected',()=>{
  assert.match(sql,/CREATE TABLE cash_refund_payouts/);
  assert.match(sql,/FOREIGN KEY\(shop_id,refund_record_id\)/);
  assert.match(sql,/FOREIGN KEY\(shop_id,shift_id,cashier_user_id\)/);
  assert.match(sql,/DEFERRABLE INITIALLY DEFERRED/);
  assert.match(sql,/cash_refund_payout_no_edit BEFORE UPDATE OR DELETE/);
  assert.match(sql,/cash_refund_source_paid_immutable BEFORE UPDATE OR DELETE/);
  assert.match(sql,/ALTER TABLE cash_refund_payouts FORCE ROW LEVEL SECURITY/);
  assert.match(sql,/REVOKE ALL ON cash_refund_payouts FROM PUBLIC,ozzyl_app/);
  assert.doesNotMatch(sql,/GRANT\s+(?:INSERT|UPDATE|DELETE|ALL)\s+ON cash_refund_payouts TO ozzyl_app/i);
  assert.match(sql,/CREATE ROLE ozzyl_cash_refund_executor NOLOGIN NOSUPERUSER/);
  assert.match(sql,/FROM PUBLIC,ozzyl_app/);
  assert.match(sql,/TO ozzyl_cash_refund_executor/);
  assert.doesNotMatch(sql,/GRANT EXECUTE ON FUNCTION confirm_physical_cash_refund\([\s\S]*?\) TO ozzyl_app/i);
  assert.match(sql,/GRANT UPDATE\(response_json\) ON idempotency_keys TO ozzyl_cash_refund_executor/);
});
test('G03 existing cash source guards preserved and refund requires original CASH',()=>{
  assert.match(sql,/source_payment\.received_by/);
  assert.match(sql,/source_payment\.tracked_order/);
  assert.match(sql,/Manual cash drawer adjustment requires active shop owner/);
  assert.match(sql,/payout\.original_method IS DISTINCT FROM 'CASH'/);
  assert.match(sql,/payout\.amount_minor IS DISTINCT FROM NEW\.amount_minor/);
  assert.match(sql,/Physical cash refund requires active shop owner/);
  assert.match(sql,/Partial or excess physical payout is unsupported/);
  assert.match(sql,/Insufficient or invalid expected drawer cash/);
});
test('G03 payout API is OWNER-only, scoped and independently idempotent',()=>{
  assert.match(routes,/actor\.role!=='OWNER'/);
  assert.match(routes,/scopedTx\(shopId/);
  assert.match(routes,/scopedCashRefundTx\(shopId/);
  assert.match(routes,/CASH_REFUND_PHYSICAL_DISBURSE/);
  assert.match(routes,/request_hash,response_json/);
  assert.match(routes,/confirm_physical_cash_refund/);
  assert.match(routes,/originalRefundRecordedOnly:true/);
  assert.match(routes,/bankSettlementVerified:false/);
  assert.match(db,/scopedCashRefundTx/);
  assert.match(db,/executor\.hostname!==app\.hostname/);
  assert.match(db,/executor\.port!==app\.port/);
  assert.match(db,/CASH_REFUND_EXECUTOR_UNAVAILABLE/);
});
