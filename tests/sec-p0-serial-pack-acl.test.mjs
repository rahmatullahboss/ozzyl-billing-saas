import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import test from 'node:test';

// SEC-P0 P0 regression. This only verifies the candidate SQL source.
// A separately provisioned, disposable PostgreSQL 18 role test is still
// required before *any* release certificate or activation.
const dirname=path.dirname(fileURLToPath(import.meta.url));
const sql=readFileSync(path.resolve(dirname,
  '../sql/candidates/serial_p0_physical_membership_UNNUMBERED.sql'),'utf8');
const tables=[
  'electronics_serial_pack_events',
  'electronics_serial_pack_containers',
  'electronics_serial_pack_memberships',
];
test('serial pack metadata remain FORCE-RLS and shop-scoped',()=>{
  assert.match(sql,/FORCE ROW LEVEL SECURITY/i);
  assert.match(sql,/CREATE POLICY[\s\S]*?app\.shop_id/i);
  assert.match(sql,/REVOKE ALL ON public\.%I FROM PUBLIC,ozzyl_app/i);
  for(const table of tables)assert.ok(sql.includes(table));
});
test('ozzyl_app is read-only for physical pack metadata',()=>{
  const grants=[...sql.matchAll(/\bGRANT\s+([^;]+);/gi)].map(m=>m[1]);
  for(const table of tables){
    const matched=grants.filter(g=>new RegExp('\\b'+table+'\\b','i').test(g)
      &&/\bTO\s+ozzyl_app\b/i.test(g));
    assert.ok(matched.some(g=>/^SELECT\s+ON\b/i.test(g.trim())),
      'missing read-only grant for '+table);
    for(const grant of matched){
      assert.ok(/^SELECT\s+ON\b/i.test(grant.trim()),
        'ordinary app DML can forge serial pack provenance: '+table+' '+grant);
    }
  }
});
test('pack executor cannot be substituted with an unrestricted owner role',()=>{
  assert.match(sql,/OWNER TO ozzyl_g16_bill_poster/i);
  assert.match(sql,/REVOKE ALL ON FUNCTION public\.electronics_pack_lock_source/i);
});
