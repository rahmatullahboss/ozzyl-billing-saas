/** CP82 synthetic route/browser isolation. Real POSNEXT App login/UI is
 * separately checked by source/native and Fastify/PG18 tests.
 * Fixture has NO production credentials, real Dealer membership or money.
 */
import {test,expect} from '@playwright/test';
const base='http://127.0.0.1:5187';
test('CP82 public Dealer information is visible and mobile-friendly without private API',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.goto(base+'/dealers');
  await expect(page.getByRole('heading',{level:1,name:/Ozzyl Billing-এর ডিলারশিপ নিন/})).toBeVisible();
  await expect(page.getByText(/কোনো নির্দিষ্ট আয় বা কমিশন পরিশোধের নিশ্চয়তা নেই/)).toBeVisible();
  await expect(page.getByRole('link',{name:/যোগাযোগ করুন/}).first()).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  expect(await page.evaluate(()=>window.__a05Requests)).toEqual([]);
});
test('CP82 /dealers/apply stays paused: zero input, zero PII network, noindex',async({page})=>{
  await page.goto(base+'/dealers/apply');
  await expect(page.getByRole('heading',{name:'অনলাইন আবেদন এখনো চালু হয়নি'})).toBeVisible();
  await expect(page.getByText(/গোপনীয়তা নীতির অনুমোদন/)).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
  await expect(page.getByRole('button',{name:/আবেদন জমা|Submit/i})).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content','noindex,nofollow');
  expect(await page.evaluate(()=>window.__a05Requests)).toEqual([]);
});
test('CP82 legal terms/privacy/refund and contact cannot masquerade as published',async({page})=>{
  for(const [path,heading] of [
    ['/privacy','অনুমোদিত নীতিমালা এখনো প্রকাশিত হয়নি'],
    ['/terms','অনুমোদিত নীতিমালা এখনো প্রকাশিত হয়নি'],
    ['/dealers/terms','অনুমোদিত নীতিমালা এখনো প্রকাশিত হয়নি'],
    ['/refund-policy','অনুমোদিত নীতিমালা এখনো প্রকাশিত হয়নি'],
    ['/contact','যোগাযোগের তথ্য যাচাই চলছে']
  ] as const){
    await page.goto(base+path);
    await expect(page.getByRole('heading',{name:heading})).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content','noindex,nofollow');
    await expect(page.locator('form')).toHaveCount(0);
  }
});
test('CP82 /dealer/login only directs to canonical login and cannot create Dealer identity',async({page})=>{
  await page.goto(base+'/dealer/login');
  await expect(page.getByRole('heading',{name:/ডিলার প্রবেশ/})).toBeVisible();
  await expect(page.getByRole('link',{name:/লগইন করুন/})).toHaveAttribute('href','/login');
  expect(await page.evaluate(()=>window.__a05Requests)).toEqual([]);
});
test('CP82 signed-out /dealer never requests or displays any private Dealer data',async({page})=>{
  await page.goto(base+'/dealer');
  await expect(page.getByText(/ডিলার পরিচয় যাচাইয়ের জন্য আগে/)).toBeVisible();
  await expect(page.getByRole('link',{name:/লগইন করুন/})).toHaveAttribute('href','/login');
  expect(await page.evaluate(()=>window.__a05Requests)).toEqual([]);
});
test('CP82 merchant-only session cannot bypass independently OFF Dealer backend',async({page})=>{
  await page.goto(base+'/dealer?qa=merchant');
  await expect(page.getByText(/ডিলার পোর্টাল এখনও প্রশাসনিকভাবে চালু করা হয়নি/)).toBeVisible();
  await expect(page.getByText(/দোকানের OWNER\/CASHIER পরিচয় দিয়ে এই তথ্য দেখা যাবে না/)).toBeVisible();
  const calls=await page.evaluate(()=>window.__a05Requests);
  expect(calls).toEqual(['/api/dealer/me']);
  await expect(page.getByText(/SYNTHETIC-PROSPECT|Commission Paid|PAYOUT AUTHORIZED/)).toHaveCount(0);
});
test('CP82 informational /about and /security remain available without application approval',async({page})=>{
  for(const path of ['/about','/security']){
    await page.goto(base+path);
    await expect(page.getByRole('heading',{level:1})).toBeVisible();
    await expect(page.locator('form')).toHaveCount(0);
  }
});
