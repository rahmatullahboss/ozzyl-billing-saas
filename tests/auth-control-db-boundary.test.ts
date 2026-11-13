import test from 'node:test';
import assert from 'node:assert/strict';
import {isIsolatedAuthControlWriter} from '../src/auth-control-db.js';
const app='postgres://ozzyl_app:app-secret@127.0.0.1:5555/ozzyl';
const owner='postgres://ozzyl_owner:owner-secret@127.0.0.1:5555/ozzyl';
const authSession='postgres://auth_session:session-secret@127.0.0.1:5555/ozzyl';
const control='postgres://auth_control:control-secret@127.0.0.1:5555/ozzyl';

test('auth control writer is isolated from app, owner and session writer',()=>{
  assert.equal(isIsolatedAuthControlWriter(app,owner,control,authSession),true);
  for(const bad of [
    app,owner,authSession,'','not-an-url',
    'postgres://auth_control:app-secret@127.0.0.1:5555/ozzyl',
    'postgres://auth_control:owner-secret@127.0.0.1:5555/ozzyl',
    'postgres://auth_control:session-secret@127.0.0.1:5555/ozzyl',
    'postgres://auth_session:control-secret@127.0.0.1:5555/ozzyl',
    'postgres://auth_control:control-secret@127.0.0.1:5555/other',
    'postgres://auth_control:control-secret@127.0.0.1:5577/ozzyl'
  ])assert.equal(isIsolatedAuthControlWriter(app,owner,bad,authSession),false,bad);
});

test('auth control credential cannot reuse Dealer/finance writer',()=>{
  const dealer='postgres://dealer_user:dealer-secret@127.0.0.1:5555/ozzyl';
  const refund='postgres://refund_user:refund-secret@127.0.0.1:5555/ozzyl';
  const consent='postgres://consent_user:consent-secret@127.0.0.1:5555/ozzyl';
  assert.equal(isIsolatedAuthControlWriter(app,owner,control,authSession,dealer,refund,consent),true);
  assert.equal(isIsolatedAuthControlWriter(app,owner,control,authSession,dealer,refund,
    'postgres://auth_control:other-secret@127.0.0.1:5555/ozzyl'),false);
  assert.equal(isIsolatedAuthControlWriter(app,owner,control,authSession,dealer,refund,
    'postgres://consent_user:control-secret@127.0.0.1:5555/ozzyl'),false);
  assert.equal(isIsolatedAuthControlWriter(app,owner,control,authSession,
    'postgres://auth_control:diff@127.0.0.1:5555/ozzyl'),false);
});
