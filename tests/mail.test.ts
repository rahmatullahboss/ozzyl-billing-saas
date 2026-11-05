import {test} from 'node:test';
import assert from 'node:assert/strict';
import {identityMailContent} from '../src/mail.js';

test('identity templates preserve secret links in URL fragments and have stable idempotency',()=>{
  const token='A'.repeat(43);
  const address='synthetic@example.invalid';
  for(const kind of ['verify','invite','reset'] as const){
    const first=identityMailContent(address,token,kind,'QA Shop');
    const next=identityMailContent(address,token,kind,'QA Shop');
    assert.deepEqual(first,next);
    assert.ok(first.text.includes('/#'+kind+'='+token));
    assert.ok(!first.subject.includes(token));
    assert.match(first.idempotencyKey,/^[a-f0-9]{64}$/);
    assert.ok(first.text.includes('single-use'));
    assert.equal(first.to,address);
    assert.notEqual(first.idempotencyKey,identityMailContent(address,'B'.repeat(43),kind).idempotencyKey);
  }
  assert.notEqual(identityMailContent(address,token,'verify').idempotencyKey,identityMailContent(address,token,'reset').idempotencyKey);
});
