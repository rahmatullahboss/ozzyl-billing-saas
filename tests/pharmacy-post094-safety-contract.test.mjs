import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const sqlPath=new URL('../docs/pharmacy/sql/UNNUMBERED_PHARMACY_POST094_CUSTODY_SAFETY.sql',import.meta.url);
const routePath=new URL('../src/pharmacy/batch-routes.ts',import.meta.url);
const webPath=new URL('../web/retail/PharmacyCustodyPanel.tsx',import.meta.url);
const manifestPath=new URL('../src/migration-manifest.ts',import.meta.url);
const [sql,routes,web,manifest]=await Promise.all(
  [sqlPath,routePath,webPath,manifestPath].map(url=>readFile(url,'utf8')));

test('candidate cannot silently replace A00 numbered migration authority',()=>{
  assert.match(sql,/A00-ONLY UNNUMBERED CANDIDATE/);
  assert.doesNotMatch(manifest,/UNNUMBERED_PHARMACY_POST094_CUSTODY_SAFETY/);
  assert.match(sql,/DROP TRIGGER pharmacy092_stock_movement/);
  assert.doesNotMatch(sql,/DROP TRIGGER pharmacy094_original_lot_return/);
  assert.match(sql,/pharmacy_original_sale_movement_id IS NULL/);
});

test('DB rejects generic medicine IN and stock correction before movement is posted',()=>{
  assert.match(sql,/NEW\.kind='IN'.*?PHARMACY_UNPROVENANCED_IN_FORBIDDEN/s);
  assert.match(sql,/PHARMACY_UNDOCUMENTED_STOCK_CORRECTION_FORBIDDEN/);
  assert.match(sql,/PHARMACY_ORIGINAL_GRN_REQUIRED/);
  assert.match(sql,/pharmacy_post094_batch_grn_required/);
  assert.match(routes,/PHARMACY_SUPPLIER_GRN_REQUIRED/);
});

test('supplier return is exact original GRN and credits existing AP not a second money writer',()=>{
  assert.match(sql,/pharmacy_supplier_lot_return_evidence/);
  assert.match(sql,/b\.purchase_receipt_line_id=v_return\.purchase_receipt_line_id/);
  assert.match(sql,/v_split\.ap_offset_minor\+v_split\.receivable_minor<>v_return\.credit_minor/);
  assert.match(routes,/refund_recorded_minor/);
  assert.doesNotMatch(sql,/CREATE TABLE\s+pharmacy_stock_movements/i);
});

test('restrictive recall is auditable and physical disposal is original-lot conserved',()=>{
  assert.match(sql,/PHARMACY_BATCH_RESTRICTED/);
  assert.match(sql,/PHARMACY_CONTROLLED_DISPOSAL/);
  assert.match(sql,/pharmacy_lot_action_immutable/);
  assert.match(sql,/pharmacy_post094_dispose_lot/);
  assert.match(sql,/INSERT INTO stock_movements/);
  assert.match(sql,/pharmacy_post094_stock_guard/);
});

test('only verified nonmerchant operator authority becomes eligible',()=>{
  assert.match(sql,/PHARMACY_INDEPENDENT_OPERATOR_VERIFICATION_REQUIRED/);
  assert.match(sql,/PHARMACY_OPERATOR_CURRENT_VERIFICATION_REQUIRED/);
  assert.match(sql,/PHARMACY_OPERATOR_SELF_APPROVAL_FORBIDDEN/);
  assert.match(sql,/pharmacy_operator_verification_events/);
  assert.match(sql,/GRANT SELECT,INSERT ON pharmacy_operator_verification_requests TO ozzyl_app/);
  assert.doesNotMatch(sql,/GRANT\s+UPDATE[^;]*pharmacy_operator_verification_requests\s+TO\s+ozzyl_app/i);
});

test('shop-local, idempotent pharmacy HTTP paths keep commercial activation gated',()=>{
  assert.match(routes,/ENABLE_MUS04_PHARMACY/);
  assert.match(routes,/PHARMACY_IDEMPOTENCY_MISMATCH/);
  assert.match(routes,/PHARMACY_OWNER_REVOKED/);
  assert.match(routes,/PHARMACY_CUSTODY_MIGRATION_NOT_INSTALLED/);
  assert.match(routes,/merchantMayApprove:false/);
  assert.match(sql,/FORCE ROW LEVEL SECURITY/g);
});

test('shared Web and Capacitor source hides write actions before A00 migration',()=>{
  assert.match(web,/custodyReady/);
  assert.match(web,/!custodyReady\|\|!chosen\|\|busy/);
  assert.match(web,/merchantMayApprove|Merchants cannot approve/);
  assert.match(web,/SECURE_IDEMPOTENCY_UNAVAILABLE/);
  assert.match(web,/pharmacySellingEnabled|Pharmacy selling is disabled/);
});
