import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  parseManifest,auditLineages,auditGitRefs,HISTORICAL_PREFIX_LENGTH
} from '../scripts/a00-audit-electronics-mus-namespace.mjs';

const historical=Array.from({length:HISTORICAL_PREFIX_LENGTH},(_,i)=>
  String(i+1).padStart(3,'0')+'_test.sql');
const electronics=[...historical,'087_emi.sql','088_invoice.sql','089_serial.sql'];
const mus=[...historical,'087_unit.sql','088_snapshot.sql','090_pack.sql'];

test('migration parser reads only the manifest, not unrelated filenames',()=>{
  const text=readFileSync(new URL('../src/migration-manifest.ts',import.meta.url),'utf8');
  const parsed=parseManifest(text);
  assert.equal(parsed.length,87);
  assert.equal(parsed[71],'086_auth_session_delete_lockdown.sql');
  assert.equal(parsed.at(-1),'101_commerce_shop_capability_authority.sql');
  assert.throws(()=>parseManifest('const migrations=[]'),/NOT_FOUND/);
});

test('auditor finds number-level conflicts even when SQL names differ',()=>{
  const result=auditLineages(historical,electronics,mus);
  assert.equal(result.status,'RELEASE_HOLD_NAMESPACE_COLLISION');
  assert.deepEqual(result.collisions.map(x=>x.version),[87,88]);
  assert.equal(result.certification,'NOT_CERTIFIED');
  assert.equal(result.databaseAccess,'NONE');
});

test('invalid or divergent historical source is always rejected',()=>{
  assert.throws(()=>auditLineages(historical.slice(1),electronics,mus),/NOT_72/);
  assert.throws(()=>auditLineages(historical,
    [...historical.slice(0,-1),'086_modified.sql',...electronics.slice(72)],mus),
  /HISTORICAL_PREFIX_DIVERGENCE/);
});

test('read-only exact repo source reconciliation reports collision and SQL evidence',()=>{
  const r=auditGitRefs();
  assert.equal(r.historicalCount,72);
  assert.equal(r.electronicsCount,6);
  assert.equal(r.musCount,8);
  assert.deepEqual(r.collisions.map(x=>x.version),[87,88,89,90,91,92]);
  assert.equal(r.sqlEvidence.length,14);
  assert.equal(r.proposal[8].proposed,'095_showroom_emi.sql');
  assert.equal(r.proposal.at(-1).proposed,'100_pos_sms_restricted_roles.sql');
  for(const row of r.sqlEvidence){
    assert.match(row.sha256,/^[a-f0-9]{64}$/);
    assert.ok(row.sqlBytes>100);
  }
  assert.ok(r.conditions.some(x=>x.includes('EVERY applied ledger')));
});
