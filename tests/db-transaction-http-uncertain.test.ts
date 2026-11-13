import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildApp} from '../src/app.js';
import {uncertainCommitError} from '../src/db-transaction-policy.js';

test('F6: HTTP response preserves COMMIT ambiguity and never says transaction failed',async t=>{
  const app=await buildApp();
  t.after(async()=>{await app.close();});
  const secret='internal-socket-diagnostic-must-not-be-sent';
  app.get('/__a13_f6_probe_ambiguous_commit',async()=>{
    throw uncertainCommitError(new Error(secret));
  });
  app.get('/__a13_f6_probe_unexpected_failure',async()=>{
    throw new Error('generic server failure');
  });

  const uncertain=await app.inject({method:'GET',url:'/__a13_f6_probe_ambiguous_commit'});
  assert.equal(uncertain.statusCode,409,uncertain.body);
  assert.equal(uncertain.headers['cache-control'],'no-store');
  const outcome=uncertain.json();
  assert.deepEqual(Object.keys(outcome).sort(),['code','message']);
  assert.equal(outcome.code,'DB_COMMIT_OUTCOME_UNKNOWN');
  assert.match(outcome.message,/যাচাই/);
  assert.match(outcome.message,/নতুন করে জমা দেবেন না/);
  assert.doesNotMatch(uncertain.body,/INTERNAL_ERROR|success|failed|rolled back|internal-socket-diagnostic/);
  assert.doesNotMatch(uncertain.body,new RegExp(secret));

  const ordinary=await app.inject({method:'GET',url:'/__a13_f6_probe_unexpected_failure'});
  assert.equal(ordinary.statusCode,500);
  assert.equal(ordinary.json().code,'INTERNAL_ERROR');
  assert.doesNotMatch(ordinary.body,/generic server failure/);
});
