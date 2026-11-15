import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

const original=readFileSync('sql/candidates/UNNUMBERED_auth_p0_session_delete_lockdown.sql','utf8');
const candidate=readFileSync('sql/candidates/086_auth_session_delete_lockdown.sql','utf8');
const manifest=readFileSync('src/migration-manifest.ts','utf8');
const canonicalSql=s=>s.slice(s.indexOf('DO $p0_preflight$')).trim();

test('A00 reserved 086 Auth ACL candidate is executable-SQL-equivalent to independently tested P0 delta',()=>{
  assert.ok(original.includes('DO $p0_preflight$'));
  assert.ok(candidate.includes('DO $p0_preflight$'));
  assert.equal(canonicalSql(candidate),canonicalSql(original),
    '086 must not alter the tested session-delete lockdown SQL');
});

test('086 Auth ACL is collision-free and unregistered until restricted LOGIN and recovery gate',()=>{
  const entries=manifest.slice(manifest.indexOf('MIGRATION_FILES=['),manifest.indexOf('] as const;'));
  const registered=[...entries.matchAll(/'([0-9]{3}_[a-z0-9_]+\.sql)'/g)].map(x=>x[1]);
  const numbered=readdirSync('sql').filter(s=>/^086_/.test(s));
  assert.deepEqual(numbered,[]);
  assert.ok(!registered.some(s=>s.startsWith('086_')));
  assert.equal(registered.filter(s=>s.match(/^0\d\d_/)).length,71);
  assert.ok(!/CREATE\s+ROLE\s+\w+\s+LOGIN/i.test(candidate));
  assert.ok(!/GRANT\s+DELETE\s+ON\s+(?:TABLE\s+)?(?:public\.)?sessions\s+TO\s+ozzyl_app/i.test(candidate));
  assert.match(candidate,/REVOKE DELETE ON TABLE public\.sessions FROM PUBLIC, ozzyl_app;/);
  assert.match(candidate,/AUTH_P0_EFFECTIVE_ACL_FAILED/);
});
