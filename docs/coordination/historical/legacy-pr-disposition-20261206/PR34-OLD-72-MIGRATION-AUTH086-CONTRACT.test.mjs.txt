import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

const original=readFileSync('sql/candidates/UNNUMBERED_auth_p0_session_delete_lockdown.sql','utf8');
const registeredSql=readFileSync('sql/086_auth_session_delete_lockdown.sql','utf8');
const manifest=readFileSync('src/migration-manifest.ts','utf8');
const executable=s=>s.slice(s.indexOf('DO $p0_preflight$')).trim();

test('A00 forward-only registered 086 executable SQL remains equivalent to reviewed Auth P0 delta',()=>{
  assert.ok(original.includes('DO $p0_preflight$'));
  assert.ok(registeredSql.includes('DO $p0_preflight$'));
  assert.equal(executable(registeredSql),executable(original),
    '086 executable SQL must not silently diverge from Auth P0 reviewed candidate');
});

test('canonical Auth 086 appears exactly once, after 085; historical and reserved versions preserved',()=>{
  const entries=manifest.slice(manifest.indexOf('MIGRATION_FILES=['),manifest.indexOf('] as const;'));
  const files=[...entries.matchAll(/'([0-9]{3}_[a-z0-9_]+\.sql)'/g)].map(x=>x[1]);
  assert.equal(files.length,72);
  assert.equal(files.at(-1),'086_auth_session_delete_lockdown.sql');
  assert.equal(files.filter(f=>f.startsWith('086_')).length,1);
  assert.equal(readdirSync('sql').filter(f=>/^086_/.test(f)).length,1);
  assert.ok(!files.some(f=>f.startsWith('070_')||f.startsWith('079_')));
  assert.ok(!/CREATE\s+ROLE\s+\w+\s+LOGIN/i.test(registeredSql));
  assert.ok(!/GRANT\s+DELETE\s+ON\s+(?:TABLE\s+)?(?:public\.)?sessions\s+TO\s+ozzyl_app/i.test(registeredSql));
  assert.match(registeredSql,/REVOKE DELETE ON TABLE public\.sessions FROM PUBLIC, ozzyl_app;/);
  assert.match(registeredSql,/AUTH_P0_EFFECTIVE_ACL_FAILED/);
});
