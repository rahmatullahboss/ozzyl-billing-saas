import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {MIGRATION_FILES,assertMigrationPrefix,MigrationHistoryError} from '../src/migration-manifest.js';

const forward=[
  '031_label_print_preferences.sql',
  '032_purchase_goods_receiving.sql',
  '033_purchase_supplier_payables.sql',
  '034_walkin_full_paid_policy.sql',
  '035_purchase_supplier_returns.sql',
  '036_cashier_drawer_shifts.sql',
  '037_cash_drawer_source_guard.sql'
] as const;
const sql=(name:string)=>readFileSync(new URL('../sql/'+name,import.meta.url),'utf8');

test('POS-NEXT migration ordering preserves deployed label 031 and appends six forward versions',()=>{
  const labelIndex=MIGRATION_FILES.indexOf('031_label_print_preferences.sql');
  assert.ok(labelIndex>=0,'deployed label migration 031 must exist');
  assert.deepEqual(MIGRATION_FILES.slice(labelIndex,labelIndex+forward.length),forward);
  assert.equal(MIGRATION_FILES[labelIndex+forward.length],'038_physical_cash_refund_evidence.sql');
  assert.equal(MIGRATION_FILES[labelIndex+forward.length+1],'039_supplier_paid_return_receivables.sql');
  const versions=MIGRATION_FILES.map(file=>Number(file.slice(0,3)));
  assert.equal(new Set(versions).size,versions.length,'duplicate numeric migration prefixes');
  assert.deepEqual(versions,[...versions].sort((a,b)=>a-b),'out-of-order version');
  assert.equal(MIGRATION_FILES.includes('031_purchase_goods_receiving.sql' as never),false);
  assert.equal(MIGRATION_FILES.includes('036_cash_drawer_source_guard.sql' as never),false);
});

test('canonical label migration content stays unchanged',()=>{
  assert.equal(sql('031_label_print_preferences.sql'),
    "-- Saved printer defaults belong to each shop, not one browser.\n"+
    "-- Physical label settings remain unchanged for existing shops.\n"+
    "ALTER TABLE shops ADD COLUMN IF NOT EXISTS label_extra_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;\n"+
    "GRANT UPDATE(label_extra_preferences) ON shops TO ozzyl_app;\n\n");
});

test('receiving, AP, returns and cash migrations retain strict tenant isolation and immutable append-only events',()=>{
  const expectations:Record<string,string[]>={
    '032_purchase_goods_receiving.sql':['purchase_receipts','purchase_receipt_lines'],
    '033_purchase_supplier_payables.sql':['purchase_payables','purchase_supplier_payments'],
    '035_purchase_supplier_returns.sql':['purchase_supplier_returns'],
    '036_cashier_drawer_shifts.sql':['cash_shifts','cash_drawer_events']
  };
  for(const [filename,tables] of Object.entries(expectations)){
    const body=sql(filename);
    for(const table of tables){
      assert.match(body,new RegExp('ALTER TABLE '+table+' FORCE ROW LEVEL SECURITY;'));
      assert.match(body,new RegExp('REVOKE ALL ON [^;]*'+table+'[^;]* FROM PUBLIC,ozzyl_app;'));
    }
    assert.doesNotMatch(body,/GRANT\s+(?:ALL|DELETE)\b/i);
  }
  for(const filename of forward.slice(1)){
    const body=sql(filename);
    assert.doesNotMatch(body,/\bDROP\s+TABLE\b/i);
    assert.doesNotMatch(body,/\bTRUNCATE\b/i);
  }
  assert.match(sql('037_cash_drawer_source_guard.sql'),/Cash refund drawer event requires a separately certified source/);
});

test('existing recorded migration gaps fail closed instead of replaying older SQL',()=>{
  const cut=MIGRATION_FILES.indexOf('036_cashier_drawer_shifts.sql');
  assert.ok(cut>=0,'036 must exist for a meaningful gap fixture');
  const prefix=new Set<string>(MIGRATION_FILES.slice(0,cut));
  prefix.add('037_cash_drawer_source_guard.sql');
  assert.throws(()=>assertMigrationPrefix(prefix),(err:unknown)=>
    err instanceof MigrationHistoryError && err.reason==='MIGRATION_HISTORY_GAP');
  assert.doesNotThrow(()=>assertMigrationPrefix(new Set(MIGRATION_FILES.slice(0,forward.length))));
});
