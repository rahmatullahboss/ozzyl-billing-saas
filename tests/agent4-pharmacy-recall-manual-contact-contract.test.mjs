import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const base=new URL('../',import.meta.url);
const read=(path)=>readFile(new URL(path,base),'utf8');
const [admitted,routes,panel,manifest]=await Promise.all([
  'sql/210_agent6_forward_agent4_pharmacy_recall_manual_contact.sql',
  'src/pharmacy/batch-routes.ts',
  'web/retail/PharmacyCustodyPanel.tsx',
  'src/migration-manifest.ts'
].map(read));

test('contact schema remains A00-gated, private, tenant scoped and immutable',()=>{
  // Admitted as migration 210; keep safety assertions intact (no gate weakening).
  assert.match(manifest,/'210_agent6_forward_agent4_pharmacy_recall_manual_contact\.sql'/);
  assert.match(admitted,/CREATE TABLE public\.pharmacy_recall_manual_contacts/);
  assert.match(admitted,/FORCE ROW LEVEL SECURITY/);
  assert.match(admitted,/CREATE POLICY pharmacy_recall_contact_select/);
  assert.match(admitted,/CREATE POLICY pharmacy_recall_contact_insert/);
  assert.match(admitted,/PHARMACY_CONTACT_TENANT_DENIED/);
  assert.match(admitted,/PHARMACY_CONTACT_OWNER_REQUIRED/);
  assert.match(admitted,/PHARMACY_CONTACT_IMMUTABLE/);
  assert.doesNotMatch(admitted,/CREATE TABLE\s+public\.(?:stock_movements|location_stock|pharmacy_batches|pharmacy_batch_events)\b/i);
});

test('manual recall cannot be posted against an unsold or unrecalled batch',()=>{
  assert.match(admitted,/b\.recalled/);
  assert.match(admitted,/e\.kind='SALE'/);
  assert.match(admitted,/sm\.kind='SALE'/);
  assert.match(admitted,/i\.id=NEW\.invoice_id/);
  assert.match(admitted,/PHARMACY_CONTACT_ORIGINAL_SALE_REQUIRED/);
  assert.match(admitted,/PHARMACY_CONTACT_RECALL_REQUIRED/);
  assert.doesNotMatch(admitted,/UPDATE public\.(?:pharmacy_batches|catalog_products|location_stock)/i);
});

test('original shop owner uses canonical transaction and idempotency to write evidence',()=>{
  assert.match(routes,/manualContactBody=z\.strictObject/);
  assert.match(routes,/PHARMACY_MANUAL_RECALL_CONTACT_/);
  assert.match(routes,/await assertOwnerTx\(tx,shopId,actor\.id\)/);
  assert.match(routes,/await requireCustodyTable\(tx,'pharmacy_recall_manual_contacts'\)/);
  assert.match(routes,/await claimMutation\(tx,shopId,action,key,/);
  assert.match(routes,/await finishMutation\(tx,shopId,action,key,response\)/);
  assert.match(routes,/PHARMACY_RECALL_MANUAL_CONTACT_RECORDED/);
  assert.match(routes,/notificationSent:false/);
  assert.match(routes,/manualContactReady:contactReady/);
});

test('shared web Android form is blocked before migration and never claims delivery',()=>{
  assert.match(panel,/manualContactReady/);
  assert.match(panel,/Record manual follow-up/);
  assert.match(panel,/contactEvidence\.trim\(\)\.length<8/);
  assert.match(panel,/!chosen\?\.recalled/);
  assert.match(panel,/No external message was sent/);
  assert.match(panel,/Unverified operator report/);
});
