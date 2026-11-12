import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {UAT_IDS} from '../scripts/a00-039-uat-contract.mjs';

const doc=readFileSync(new URL(
  '../docs/pos-next-agents-20261109/30-ISSUE11-CURRENT-MERCHANT-UAT-SEC01-20261112-BN.md',
  import.meta.url
),'utf8');
const rows=[...doc.matchAll(/^\|\s*(HW0[1-6]|CASH0[1-4]|SUP0[1-3]|SEC01)\s*\|([^\n]+)$/gm)]
  .map(x=>({id:x[1],text:x[2]}));

test('Issue11 physical case map has all 14 canonical IDs once in order',()=>{
  assert.deepEqual(rows.map(x=>x.id),UAT_IDS);
  assert.equal(new Set(rows.map(x=>x.id)).size,14);
});
test('Issue11 canonical cash case IDs differ from historic 039-mapping',()=>{
  const map=Object.fromEntries(rows.map(row=>[row.id,row.text]));
  assert.ok(map.CASH01.includes('opening float'));
  assert.ok(map.CASH02.includes('Recorded-only refund'));
  assert.ok(map.CASH03.includes('Owner-confirmed'));
  assert.ok(map.CASH04.includes('Shift close'));
});
test('Owner barcode success remains scoped; no physical case falsely marked PASS',()=>{
  assert.equal(rows.filter(x=>x.text.includes('PENDING_PHYSICAL_WITNESS')).length,14);
  assert.ok(doc.includes('PDF-generated **barcode**'));
  assert.ok(doc.includes('QR scan'));
  assert.ok(doc.includes('38 mm'));
  assert.ok(doc.includes('witness'));
});
test('Evidence instructions keep finance exact in poisha and never infer GO',()=>{
  assert.ok(doc.includes('poisha'));
  assert.ok(doc.includes('signed'));
  assert.ok(doc.includes('Issue #11 OPEN'));
  assert.ok(doc.includes('old 039-specific SHA'));
  assert.ok(doc.includes('CI-marked execution'));
});
