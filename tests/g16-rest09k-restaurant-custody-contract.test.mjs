import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync('src/branch/g16-authority.ts','utf8');
const migration=readFileSync('sql/350_g16_restaurant_preparation_location_custody_read.sql','utf8');
const manifest=readFileSync('src/migration-manifest.ts','utf8');
const qa=readFileSync('scripts/g16-pg18-runtime-qa.ts','utf8');

test('all source-location custody FKs must be certified, unknown relations still HOLD',()=>{
 assert.match(code,/'restaurant_preparation_batches:source_location_id'/);
 assert.match(code,/!certifiedSources\.has\(ref\.table_name\+'\:'\+ref\.location_column\)/);
 assert.match(code,/g16Fail\('G16_LOCATION_CUSTODY_CHECK_NOT_CERTIFIED'\)/);
 assert.match(code,/G16_LOCATION_CUSTODY_HISTORY_BLOCKS_DEACTIVATION/);
});

test('migration grants only tenant-scoped source-ID SELECT; no financial/stock writer',()=>{
 assert.match(migration,/c\.relrowsecurity AND c\.relforcerowsecurity/);
 assert.match(migration,/position\('app.shop_id' in p\.qual\)>0/);
 assert.match(migration,/FOREIGN KEY \(shop_id, source_location_id\) REFERENCES inventory_locations\(shop_id, id\)/);
 assert.match(migration,/NOT r\.rolcanlogin AND NOT r\.rolsuper AND NOT r\.rolbypassrls/);
 assert.match(migration,/GRANT SELECT\(shop_id,source_location_id\)\s+ON public\.restaurant_preparation_batches TO ozzyl_g16_executor;/);
 assert.doesNotMatch(migration,/\bCREATE\s+(?:ROLE|USER)\b/i);
 assert.doesNotMatch(migration,/\bGRANT\s+(?:INSERT|UPDATE|DELETE|ALL)\b/i);
 assert.doesNotMatch(migration,/\bUPDATE\s+\w+\s+SET\b/i);
});

test('new forward migration is registered exactly once after 349',()=>{
 const migrationFile='350_g16_restaurant_preparation_location_custody_read.sql';
 assert.equal(manifest.split("'"+migrationFile+"'").length-1,1);
 assert.ok(manifest.indexOf("'349_restaurant_owner_finance_activation.sql'")<
  manifest.indexOf("'"+migrationFile+"'"));
});

test('native PostgreSQL G16 test guards FORCE RLS, custody reader and no invoice writer',()=>{
 assert.match(qa,/REST09 prepared KOT source-location custody is readable, FORCE RLS and never writable/);
 assert.match(qa,/has_column_privilege\('g16_writer','public\.restaurant_preparation_batches','source_location_id','SELECT'\)/);
 assert.match(qa,/has_table_privilege\('g16_writer','public\.invoice_payments','UPDATE'\)/);
 assert.match(qa,/prepared_write:false/);
});
