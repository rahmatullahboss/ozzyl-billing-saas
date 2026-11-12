import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const browser=readFileSync(new URL('../browser-tests/scan-listener.spec.ts',import.meta.url),'utf8');
const runner=readFileSync(new URL('../scripts/verify-retail-qa.ts',import.meta.url),'utf8');
const owner=readFileSync(new URL('../browser-tests/helpers/disposable-owner-session.ts',import.meta.url),'utf8');

test('Issue11 scanner-to-cart test uses isolated Owner instead of public signup',()=>{
  assert.match(browser,/createDisposableOwnerBrowserSession/);
  assert.doesNotMatch(browser,/mailLink/);
  assert.doesNotMatch(browser,/page\.goto\('\/signup/);
  assert.doesNotMatch(browser,/বিল কনফার্ম করুন/);
});
test('Issue11 scanner-to-cart checks duplicate quantity, Tab and guarded customer input',()=>{
  assert.match(browser,/page\.keyboard\.press\('Tab'\)/);
  assert.match(browser,/toHaveValue\('2'\)/);
  assert.match(browser,/toHaveValue\('3'\)/);
  assert.match(browser,/customerName\.focus/);
  assert.match(browser,/customerName\)\.toHaveValue\(code\)/);
});
test('Issue11 scan mode is strict allowlist on disposable 127.0.0.1 QA ports',()=>{
  assert.match(runner,/OZZYL_RETAIL_BROWSER_QA==='scan'/);
  assert.match(runner,/\['browser-tests\/scan-listener\.spec\.ts'\]/);
  assert.match(runner,/OZZYL_QA_APP_ORIGIN:'http:\/\/127\.0\.0\.1:'/);
  assert.match(runner,/ozzyl_r08_qa_/);
  assert.match(runner,/DROP DATABASE/);
  assert.match(owner,/REFUSE_BROWSER_OWNER_SEED_NON_DISPOSABLE_DATABASE/);
  assert.match(owner,/REFUSE_BROWSER_OWNER_SEED_UNSAFE_ORIGIN/);
});
