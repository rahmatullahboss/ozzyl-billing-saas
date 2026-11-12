import test from 'node:test';
import assert from 'node:assert/strict';
import {isIsolatedAuthSessionWriter} from '../src/auth-session-writer.js';

const app='postgres://ozzyl_app:app-secret@127.0.0.1:5555/ozzyl';
const owner='postgres://ozzyl_owner:owner-secret@127.0.0.1:5555/ozzyl';
const writer='postgres://auth_login:writer-secret@127.0.0.1:5555/ozzyl';

test('auth writer requires a distinct server-only credential on the same DB',()=>{
  assert.equal(isIsolatedAuthSessionWriter(app,owner,writer),true);
  for(const bad of [
    app,owner,'', 'not-a-postgres-url',
    'postgres://ozzyl_app:writer-secret@127.0.0.1:5555/ozzyl',
    'postgres://auth_login:app-secret@127.0.0.1:5555/ozzyl',
    'postgres://auth_login:owner-secret@127.0.0.1:5555/ozzyl',
    'postgres://auth_login:writer-secret@127.0.0.1:5556/ozzyl',
    'postgres://auth_login:writer-secret@127.0.0.1:5555/other',
    'postgres://auth_login:writer-secret@otherhost:5555/ozzyl',
    'postgres://auth_login@127.0.0.1:5555/ozzyl'
  ])assert.equal(isIsolatedAuthSessionWriter(app,owner,bad),false,bad);
});

test('auth writer must not reuse Dealer or physical cash refund SQL login',()=>{
  const dealer='postgres://dealer_login:dealer-secret@127.0.0.1:5555/ozzyl';
  assert.equal(isIsolatedAuthSessionWriter(app,owner,writer,[dealer]),true);
  assert.equal(isIsolatedAuthSessionWriter(app,owner,writer,
    ['postgres://auth_login:different-secret@127.0.0.1:5555/ozzyl']),false);
  assert.equal(isIsolatedAuthSessionWriter(app,owner,writer,[writer]),false);
  // Different LOGIN names with the same password are not independent writers.
  assert.equal(isIsolatedAuthSessionWriter(app,owner,writer,
    ['postgres://auth_control:writer-secret@127.0.0.1:5555/ozzyl']),false);
  const control='postgres://auth_control:control-secret@127.0.0.1:5555/ozzyl';
  assert.equal(isIsolatedAuthSessionWriter(app,owner,writer,[control]),true);
});
