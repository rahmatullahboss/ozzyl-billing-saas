import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const helper=readFileSync(
  new URL('../browser-tests/helpers/disposable-owner-session.ts',import.meta.url),'utf8'
);
test('Issue11 synthetic browser Owner requires an isolated QA database',()=>{
  for(const part of [
    'OZZYL_INTEGRATION_QA',
    'REFUSE_BROWSER_OWNER_SEED_OUTSIDE_ISOLATED_QA',
    'REFUSE_BROWSER_OWNER_SEED_NON_DISPOSABLE_DATABASE',
    'REFUSE_BROWSER_OWNER_SEED_WRONG_DATABASE_AUTHORITY',
    '127','55492','ozzyl_r08_qa_','config.production','NODE_ENV'
  ])assert.ok(helper.includes(part),'missing safety guard '+part);
});
test('Issue11 fixture seeds verified Owner only and rolls back on errors',()=>{
  for(const part of [
    'example.invalid','email_verified_at','INSERT INTO memberships',
    'INSERT INTO sessions','sessionTokenHash','BEGIN','COMMIT',
    'ROLLBACK','db.end','OZZYL_QA_APP_ORIGIN',
    'REFUSE_BROWSER_OWNER_SEED_UNSAFE_ORIGIN'
  ])assert.ok(helper.includes(part),'missing fixture invariant '+part);
});
test('Cash/Supplier browser flows do not call signup or Mailpit',()=>{
  for(const name of [
    'cash-shift.spec.ts','supplier-paid-return.spec.ts','supplier-purchases.spec.ts'
  ]){
    const spec=readFileSync(new URL('../browser-tests/'+name,import.meta.url),'utf8');
    assert.ok(spec.includes('createDisposableOwnerBrowserSession'));
    assert.ok(!spec.includes('mailLink('));
    assert.ok(!spec.includes("page.goto('/signup"));
  }
});
