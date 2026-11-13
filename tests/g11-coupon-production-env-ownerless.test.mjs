import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
const read=path=>readFile(new URL(path,root),'utf8');
test('G11 Coupon production HTTP app owns no schema-owner secret',async()=>{
  const compose=await read('compose.yml');
  const app=compose.split('\n  app:\n')[1]?.split('\n  tunnel:\n')[0];
  assert.ok(app,'Missing canonical app service');
  assert.ok(!/^[ \t]+DATABASE_OWNER_URL:/m.test(app));
  assert.ok(!/^[ \t]+BILLING_DB_OWNER_PASSWORD:/m.test(app));
  assert.match(app,/G11_COUPON_CHECKOUT_DATABASE_URL:\s*\$\{BILLING_G11_COUPON_CHECKOUT_DATABASE_URL:-\}/);
  for(const key of [
    'G11_COUPON_LEDGER_PRESENT',
    'G11_COUPON_MANAGEMENT_ENABLED',
    'G11_COUPON_POSTING_ENABLED'
  ])assert.ok(app.includes(key+': ${BILLING_'+key+':-false}'),
    key+' must default fail-closed OFF');
});
test('G11 writer target checks canonical app, owner only when explicitly configured',async()=>{
  const source=await read('src/g11-coupon-checkout-db.ts');
  assert.match(source,/const configuredOwner=process\.env\.DATABASE_OWNER_URL\?/);
  assert.match(source,/!sameTarget\(writer,ordinary\)/);
  assert.match(source,/configuredOwner!==null&&!sameTarget\(writer,configuredOwner\)/);
  assert.ok(!source.includes('sameTarget(writer,new URL(config.ownerUrl))'));
  assert.match(source,/writer\.username==='ozzyl_owner'/);
  assert.match(source,/NOT member\.set_option/);
  assert.match(source,/NOT member\.admin_option/);
});
test('Coupon 065 remains unregistered pending controlled migration',async()=>{
  const manifest=await read('src/migration-manifest.ts');
  const names=[...manifest.matchAll(/'0[0-9]{2}_[a-z0-9_]+\.sql'/g)]
    .map(x=>x[0]);
  assert.ok(manifest.includes("'064_membership_row_lock_anchor.sql'"));
  assert.ok(!names.includes("'065_g11_coupon_financial_ledger.sql'"));
});
