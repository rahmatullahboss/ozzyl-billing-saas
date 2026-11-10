/**
 * Isolated-only A05 browser regression:
 * 1. npm ci in a disposable checkout (never production /data/pos)
 * 2. npx vite tests/dealer-a05-fixture --host 127.0.0.1 --port 5187
 * 3. A05_BROWSER_URL=http://127.0.0.1:5187 npx playwright test tests/dealer-a05-browser.spec.ts
 * The fixture supplies synthetic API records; no real server auth, fees or merchant records.
 */
import {test,expect} from '@playwright/test';

const url=process.env.A05_BROWSER_URL;
test.describe('A05 isolated synthetic browser QA',()=>{
test.skip(!url,'An isolated synthetic Vite fixture URL is required; never target production.');
test.beforeEach(async({page})=>{
  if(!url)return;
  await page.goto(url);
  await expect(page.getByText(/A05 SYNTHETIC QA ONLY/)).toBeVisible();
});

test('R01: session switch removes old dealer PII and private contract before repaint',async({page})=>{
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'বিস্তারিত'}).click();
  await expect(page.getByText('SYNTHETIC-DEALER-A')).toBeVisible();
  await expect(page.getByText('৳১০০.01')).toBeVisible();
  await page.getByRole('button',{name:'QA Switch principal'}).click();
  await expect(page.getByText('SYNTHETIC-DEALER-A')).toHaveCount(0);
  await expect(page.getByText('৳১০০.01')).toHaveCount(0);
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'বিস্তারিত'}).click();
  await expect(page.getByText('SYNTHETIC-DEALER-B')).toBeVisible();
  await expect(page.getByText('৳২০০.02')).toBeVisible();
});

test('R01: permission downgrade, auth loss and delayed old response reveal no stale data',async({page})=>{
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'QA Delay next contract GET'}).click();
  await page.getByRole('button',{name:'বিস্তারিত'}).click();
  await page.getByRole('button',{name:'QA Toggle private grant'}).click();
  await expect(page.getByText('৳১০০.01')).toHaveCount(0);
  await page.waitForTimeout(180);
  await expect(page.getByText('৳১০০.01')).toHaveCount(0);
  await page.getByRole('button',{name:'QA Authorization OFF'}).click();
  await expect(page.getByText('SYNTHETIC-DEALER-A')).toHaveCount(0);
  await expect(page.getByText('৳১০০.01')).toHaveCount(0);
  await expect(page.getByText(/যাচাইকৃত Super Admin session scope নেই/)).toBeVisible();
});

test('R02: uncertain POST exits modal read-only, recovers original key and blocks duplicates',async({page})=>{
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await page.getByRole('button',{name:'অনুমোদন',exact:true}).click();
  const modal=page.getByRole('dialog',{name:'সুরক্ষিত পরিবর্তন নিশ্চিতকরণ'});
  await modal.getByRole('textbox',{name:/User UUID/}).fill('33333333-3333-4333-8333-333333333333');
  await modal.getByRole('textbox',{name:/সিদ্ধান্তের কারণ/}).fill('Synthetic approval confirmed with consent');
  await modal.getByRole('checkbox').check();
  await modal.getByRole('button',{name:'নিশ্চিত করে পাঠান'}).click();
  await expect(modal.getByText(/ডিলার অ্যাডমিন সেবা এখনো চালু/)).toBeVisible();
  await modal.getByRole('button',{name:'পঠন-মাত্র তালিকায় ফিরুন'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText(/আগের পরিবর্তনের ফল নিশ্চিত নয়/)).toBeVisible();
  await expect(page.getByRole('button',{name:'অনুমোদন',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'QA Toggle write grant'}).click();
  await expect(page.getByRole('button',{name:'আগের অনুরোধ পুনরুদ্ধার'})).toHaveCount(0);
  await page.getByRole('button',{name:'QA Toggle write grant'}).click();
  await page.getByRole('button',{name:'আগের অনুরোধ পুনরুদ্ধার'}).click();
  const reopened=page.getByRole('dialog');
  await reopened.getByRole('checkbox').check();
  await reopened.getByRole('button',{name:'একই অনুরোধ Retry'}).click();
  const keys=await page.evaluate(()=>window.__a05Requests);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  await expect(page.getByText(/সার্ভার অনুরোধটি নিশ্চিত করেছে/)).toBeVisible();
});

test('New Dealer form retries uncertain POST using exact original requestKey',async({page})=>{
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await page.getByRole('button',{name:'নতুন ডিলার নিবন্ধন'}).click();
  const modal=page.getByRole('dialog',{name:'সুরক্ষিত পরিবর্তন নিশ্চিতকরণ'});
  await expect(modal.getByRole('textbox',{name:'ডিলারের নাম',exact:true})).toBeFocused();
  await modal.getByRole('textbox',{name:'ডিলারের নাম',exact:true}).fill('Synthetic New Dealer');
  await modal.getByRole('textbox',{name:'ডিলারের আইনি নাম'}).fill('Synthetic New Dealer Ltd');
  await modal.getByRole('textbox',{name:/যোগাযোগ নম্বর/}).fill('01711111773');
  await modal.getByRole('textbox',{name:/সিদ্ধান্তের কারণ/}).fill('Synthetic verified operator onboarding');
  await modal.getByRole('checkbox').check();
  await modal.getByRole('button',{name:'নিশ্চিত করে পাঠান'}).click();
  await expect(modal.getByText(/ডিলার অ্যাডমিন সেবা এখনো চালু/)).toBeVisible();
  await modal.getByRole('button',{name:'পঠন-মাত্র তালিকায় ফিরুন'}).click();
  await expect(page.getByRole('button',{name:'নতুন ডিলার নিবন্ধন'})).toBeDisabled();
  await page.getByRole('button',{name:'আগের অনুরোধ পুনরুদ্ধার'}).click();
  const restored=page.getByRole('dialog');
  await expect(restored.getByRole('textbox',{name:'ডিলারের নাম',exact:true})).toHaveValue('Synthetic New Dealer');
  await expect(restored.getByRole('textbox',{name:/যোগাযোগ নম্বর/})).toHaveValue('01711111773');
  await restored.getByRole('checkbox').check();
  await restored.getByRole('button',{name:'একই অনুরোধ Retry'}).click();
  const keys=await page.evaluate(()=>window.__a05Requests);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  await expect(page.getByText(/সার্ভার অনুরোধটি নিশ্চিত করেছে/)).toBeVisible();
});
test('New Dealer registration dialog remains usable at 360px',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.reload();
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'নতুন ডিলার নিবন্ধন'}).click();
  const modal=page.getByRole('dialog',{name:'সুরক্ষিত পরিবর্তন নিশ্চিতকরণ'});
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('textbox',{name:'ডিলারের নাম',exact:true})).toBeFocused();
  const overflow=await page.evaluate(()=>
    document.documentElement.scrollWidth>window.innerWidth);
  expect(overflow).toBe(false);
});
test('Territory grant requires a signed Dealer contract',async({page})=>{
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'বিস্তারিত'}).click();
  await expect(page.getByRole('button',{name:'নতুন এলাকা বরাদ্দ'})).toBeDisabled();
  await expect(page.getByText(/স্বাক্ষরিত বৈধ চুক্তি ছাড়া/)).toBeVisible();
});
test('Signed Dealer territory grant retries same key after uncertain 503',async({page})=>{
  await page.getByRole('button',{name:'QA Dealer active + signed'}).click();
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'বিস্তারিত'}).click();
  const grant=page.getByRole('button',{name:'নতুন এলাকা বরাদ্দ'});
  await expect(grant).toBeEnabled();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await grant.click();
  const modal=page.getByRole('dialog',{name:'সুরক্ষিত পরিবর্তন নিশ্চিতকরণ'});
  await modal.getByLabel('অনুমোদিত এলাকা').selectOption('88888888-8888-4888-8888-888888888888');
  const dates=await page.evaluate(()=>{
    const local=(time:number)=>{
      const d=new Date(time);
      return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
    };
    return {start:local(Date.now()+3600_000),end:local(Date.now()+3*86400_000)};
  });
  await modal.getByLabel('শুরু (স্থানীয় সময়)').fill(dates.start);
  await modal.getByLabel('শেষ (স্থানীয় সময়)').fill(dates.end);
  await modal.getByRole('checkbox',{name:/একচেটিয়া এলাকা বরাদ্দ/}).check();
  await modal.getByRole('textbox',{name:/সিদ্ধান্তের কারণ/}).fill('Synthetic approved grant within signed contract term');
  await modal.getByRole('checkbox',{name:/আমি সঠিক রেকর্ড/}).check();
  await modal.getByRole('button',{name:'নিশ্চিত করে পাঠান'}).click();
  await expect(modal.getByText(/ডিলার অ্যাডমিন সেবা এখনো চালু/)).toBeVisible();
  await modal.getByRole('button',{name:'পঠন-মাত্র তালিকায় ফিরুন'}).click();
  await page.getByRole('button',{name:'আগের অনুরোধ পুনরুদ্ধার'}).click();
  const restored=page.getByRole('dialog');
  await expect(restored.getByLabel('অনুমোদিত এলাকা')).toHaveValue('88888888-8888-4888-8888-888888888888');
  await restored.getByRole('checkbox',{name:/আমি সঠিক রেকর্ড/}).check();
  await restored.getByRole('button',{name:'একই অনুরোধ Retry'}).click();
  const keys=await page.evaluate(()=>window.__a05Requests);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  await expect(page.getByText(/সার্ভার অনুরোধটি নিশ্চিত করেছে/)).toBeVisible();
});
test.describe('Bangladesh local Dealer territory time preservation',()=>{
  test.use({timezoneId:'Asia/Dhaka'});
  test('503 recovery restores the exact typed Dhaka-local grant dates',async({page})=>{
    await page.getByRole('button',{name:'QA Dealer active + signed'}).click();
    await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
    await page.getByRole('button',{name:'বিস্তারিত'}).click();
    await page.getByRole('button',{name:'QA Next POST 503'}).click();
    await page.getByRole('button',{name:'নতুন এলাকা বরাদ্দ'}).click();
    const modal=page.getByRole('dialog');
    await modal.getByLabel('অনুমোদিত এলাকা').selectOption('88888888-8888-4888-8888-888888888888');
    const dates=await page.evaluate(()=>{
      const local=(time:number)=>{
        const d=new Date(time);
        return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
      };
      return {start:local(Date.now()+3600_000),end:local(Date.now()+3*86400_000)};
    });
    await modal.getByLabel('শুরু (স্থানীয় সময়)').fill(dates.start);
    await modal.getByLabel('শেষ (স্থানীয় সময়)').fill(dates.end);
    await modal.getByRole('textbox',{name:/সিদ্ধান্তের কারণ/}).fill('Approved synthetic geography time contract');
    await modal.getByRole('checkbox',{name:/আমি সঠিক রেকর্ড/}).check();
    await modal.getByRole('button',{name:'নিশ্চিত করে পাঠান'}).click();
    await expect(modal.getByText(/ডিলার অ্যাডমিন সেবা এখনো চালু/)).toBeVisible();
    await modal.getByRole('button',{name:'পঠন-মাত্র তালিকায় ফিরুন'}).click();
    await page.getByRole('button',{name:'আগের অনুরোধ পুনরুদ্ধার'}).click();
    const retry=page.getByRole('dialog');
    await expect(retry.getByLabel('শুরু (স্থানীয় সময়)')).toHaveValue(dates.start);
    await expect(retry.getByLabel('শেষ (স্থানীয় সময়)')).toHaveValue(dates.end);
  });
});
test('Draft contract hashes local PDF, records exact paisha and safely retries same key',async({page})=>{
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'বিস্তারিত'}).click();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await page.getByRole('button',{name:'নতুন চুক্তির খসড়া'}).click();
  const modal=page.getByRole('dialog',{name:'সুরক্ষিত পরিবর্তন নিশ্চিতকরণ'});
  await modal.getByRole('spinbutton',{name:'চুক্তির সংস্করণ'}).fill('2');
  const dates=await page.evaluate(()=>{
    const local=(time:number)=>{
      const d=new Date(time);
      return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
    };
    return {start:local(Date.now()+3600_000),end:local(Date.now()+35*86400_000)};
  });
  await modal.getByLabel('মেয়াদ শুরু (স্থানীয় সময়)').fill(dates.start);
  await modal.getByLabel('মেয়াদ শেষ (স্থানীয় সময়)').fill(dates.end);
  await modal.getByLabel(/ডিলার ফি প্রস্তাব/).fill('123.45');
  const pdf=Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n');
  await modal.getByLabel(/আসল চুক্তি PDF/).setInputFiles({
    name:'synthetic-terms.pdf',mimeType:'application/pdf',buffer:pdf
  });
  const sha=await modal.locator('code.od-hash').textContent();
  expect(sha).toMatch(/^[a-f0-9]{64}$/);
  await modal.getByRole('textbox',{name:/সিদ্ধান্তের কারণ/})
    .fill('Synthetic operator-reviewed private Dealer draft agreement');
  await modal.getByRole('checkbox',{name:/আমি সঠিক রেকর্ড/}).check();
  await modal.getByRole('button',{name:'নিশ্চিত করে পাঠান'}).click();
  await expect(modal.getByText(/ডিলার অ্যাডমিন সেবা এখনো চালু/)).toBeVisible();
  await modal.getByRole('button',{name:'পঠন-মাত্র তালিকায় ফিরুন'}).click();
  await expect(page.getByRole('button',{name:'নতুন চুক্তির খসড়া'})).toBeDisabled();
  await page.getByRole('button',{name:'আগের অনুরোধ পুনরুদ্ধার'}).click();
  const restored=page.getByRole('dialog');
  await expect(restored.getByRole('spinbutton',{name:'চুক্তির সংস্করণ'})).toHaveValue('2');
  await expect(restored.getByLabel('মেয়াদ শুরু (স্থানীয় সময়)')).toHaveValue(dates.start);
  await expect(restored.getByLabel('মেয়াদ শেষ (স্থানীয় সময়)')).toHaveValue(dates.end);
  await expect(restored.getByLabel(/ডিলার ফি প্রস্তাব/)).toHaveValue('123.45');
  await expect(restored.locator('code.od-hash')).toHaveText(sha!);
  await restored.getByRole('checkbox',{name:/আমি সঠিক রেকর্ড/}).check();
  await restored.getByRole('button',{name:'একই অনুরোধ Retry'}).click();
  const requests=await page.evaluate(()=>({keys:window.__a05Requests,bodies:window.__a05Bodies}));
  expect(requests.keys).toHaveLength(2);
  expect(requests.keys[0]).toBe(requests.keys[1]);
  expect(requests.bodies[0]).toEqual(requests.bodies[1]);
  expect(requests.bodies[0].status).toBe('DRAFT');
  expect(requests.bodies[0].commissionBps).toBe(5000);
  expect(requests.bodies[0].feeQuoteMinor).toBe('12345');
  expect(requests.bodies[0].termsHash).toBe(sha);
  expect(JSON.stringify(requests.bodies)).not.toContain('%PDF');
  await expect(page.getByText(/সার্ভার অনুরোধটি নিশ্চিত করেছে/)).toBeVisible();
});
test('Invalid draft PDF blocks creation and revoking private access hides form',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'বিস্তারিত'}).click();
  await page.getByRole('button',{name:'নতুন চুক্তির খসড়া'}).click();
  const modal=page.getByRole('dialog');
  await modal.getByLabel(/আসল চুক্তি PDF/).setInputFiles({
    name:'synthetic-terms.pdf',mimeType:'application/pdf',buffer:Buffer.from('this is not pdf')
  });
  await expect(modal.getByText(/ফাইলটি PDF নয়/)).toBeVisible();
  await expect(modal.getByRole('button',{name:'নিশ্চিত করে পাঠান'})).toBeDisabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  await modal.getByRole('button',{name:'বাতিল'}).click();
  await page.getByRole('button',{name:'QA Toggle private grant'}).click();
  await expect(page.getByRole('button',{name:'নতুন চুক্তির খসড়া'})).toHaveCount(0);
});
test('CP63 manual bKash claim 503 retry then second Admin evidence review never posts income',async({page})=>{
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'ম্যানুয়াল SaaS payment evidence'});
  await expect(panel.getByText(/Admin evidence inbox/)).toBeVisible();
  await panel.getByLabel('দোকানের যাচাইকৃত Shop UUID').fill('99999999-9999-4999-8999-999999999999');
  await panel.getByLabel('Transaction/reference নম্বর').fill('CP63REF20260001');
  await panel.getByLabel(/দাবিকৃত SaaS subscription টাকা/).fill('123.45');
  const local=await page.evaluate(()=>{
    const d=new Date(Date.now()-120000);
    return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  });
  await panel.getByLabel('পেমেন্টের দাবিকৃত সময়').fill(local);
  await panel.getByLabel('Subscription শুরু').fill('2026-11-01');
  await panel.getByLabel('Subscription শেষ').fill('2026-12-01');
  const png=Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4,5,6]);
  await panel.getByLabel(/আসল প্রমাণ PNG/).setInputFiles({
    name:'synthetic-claim.png',mimeType:'image/png',buffer:png
  });
  await expect(panel.getByText(/Local SHA-256/)).toBeVisible();
  await panel.getByLabel('জমার কারণ').fill('Synthetic QR payment claim requiring independent checking');
  await panel.getByRole('checkbox',{name:/এটি কেবল যাচাইবিহীন দাবি/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'PENDING প্রমাণ জমা দিন'}).click();
  await expect(panel.getByRole('button',{name:'একই অনুরোধ Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই অনুরোধ Retry'}).click();
  await expect(panel.getByText(/Payment evidence PENDING হিসেবে নথিভুক্ত হয়েছে/)).toBeVisible();
  const first=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.paymentChannel));
  expect(first).toHaveLength(2);
  expect(first[0]).toEqual(first[1]);
  expect(first[0].amountMinor).toBe('12345');
  expect(first[0].externalReference).toBe('CP63REF20260001');
  expect(first[0].statementSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(first)).not.toContain('synthetic-claim.png');
  await page.getByRole('button',{name:'QA Switch principal'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const checker=page.getByRole('region',{name:'ম্যানুয়াল SaaS payment evidence'});
  await expect(checker.getByText(/CP63REF20260001/)).toBeVisible();
  await checker.getByRole('button',{name:'স্বাধীন Admin review নির্বাচন'}).click();
  await checker.getByLabel('Statement-এ দেখা transaction reference').fill('CP63REF20260001');
  await checker.getByLabel('Statement-এ দেখা amount (৳)').fill('123.45');
  await checker.getByLabel(/স্বাধীনভাবে দেখা statement PNG/).setInputFiles({
    name:'synthetic-independent.png',mimeType:'image/png',buffer:png
  });
  await checker.getByLabel('Review কারণ').fill('Independent operator matched manual merchant transaction entry');
  await checker.getByRole('checkbox',{name:/স্বাধীনভাবে reference ও amount/}).check();
  await checker.getByRole('button',{name:'শুধু evidence review সংরক্ষণ'}).click();
  await expect(checker.getByText(/শুধু evidence review সংরক্ষিত হয়েছে/)).toBeVisible();
  await expect(checker.getByText(/দ্বিতীয় Admin প্রমাণ মিলিয়েছেন/)).toBeVisible();
  const review=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.decision));
  expect(review).toHaveLength(1);
  expect(review[0].confirmedAmountMinor).toBe('12345');
  expect(review[0].decision).toBe('EVIDENCE_CHECKED');
  expect(JSON.stringify(review)).not.toContain('synthetic-independent.png');
});
test('CP64 third Finance actor uses matching statement digest, same-key 503 retry, no revenue',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed reviewed claim + Finance principal'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'স্বাধীন Finance statement attestation'});
  await expect(panel.getByText('CP64FINANCE001')).toBeVisible();
  await panel.getByRole('button',{name:'স্বতন্ত্র Finance যাচাই নির্বাচন'}).click();
  await expect(panel.getByLabel('নির্বাচিত Claim UUID'))
    .toHaveValue('77777777-7777-4777-8777-777777777777');
  await panel.getByLabel('Statement-এ দেখা transaction reference').fill('CP64FINANCE001');
  await panel.getByLabel('Statement-এ দেখা সম্পূর্ণ অঙ্ক (৳)').fill('123.45');
  const png=Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4,5,6]);
  await panel.getByLabel(/আসল merchant\/bank statement PNG/).setInputFiles({
    name:'independent-merchant-statement.png',mimeType:'image/png',buffer:png
  });
  const digest=await panel.locator('code.od-hash').textContent();
  expect(digest).toMatch(/^[a-f0-9]{64}$/);
  const now=await page.evaluate(()=>{
    const d=new Date(Date.now()-60000);
    return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  });
  await panel.getByLabel('স্বাধীন statement দেখার সময়').fill(now);
  await panel.getByLabel('Finance reconciliation কারণ')
    .fill('Independent official synthetic merchant statement proof reviewed');
  await panel.getByRole('checkbox',{name:/আমি maker বা checker নই/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'শুধু Manual Finance attestation সংরক্ষণ'}).click();
  await expect(panel.getByRole('button',{name:'একই Finance অনুরোধ Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই Finance অনুরোধ Retry'}).click();
  await expect(panel.getByText(/Finance statement-এর ম্যানুয়াল attestation সংরক্ষিত/)).toBeVisible();
  await expect(panel.getByText(/Finance attestation-এর জন্য কোনো claim অপেক্ষমাণ নেই/)).toBeVisible();
  const seen=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.settlementReference));
  expect(seen).toHaveLength(2);
  expect(seen[0]).toEqual(seen[1]);
  expect(seen[0].settlementReference).toBe('CP64FINANCE001');
  expect(seen[0].grossReceivedMinor).toBe('12345');
  expect(seen[0].statementSha256).toBe(digest);
  expect(JSON.stringify(seen)).not.toContain('independent-merchant-statement.png');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP65 Finance-only subscription allocation freezes Shop/amount/period and same-key retry',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed Finance-attested allocation source'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'SaaS subscription allocation candidates'});
  await expect(panel.getByText('CP65FINANCE001')).toBeVisible();
  await expect(panel.getByText(/৳123.45/)).toBeVisible();
  await expect(panel.getByText(/paid receipt, subscription extension/)).toBeVisible();
  await panel.getByRole('button',{name:'Allocation-এর জন্য নির্বাচন'}).click();
  await expect(panel.getByLabel('নির্বাচিত Finance attestation ID'))
    .toHaveValue('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  await panel.getByLabel('Allocation-এর Audit কারণ')
    .fill('Manual synthetic finance settlement source allocation only');
  await panel.getByRole('checkbox',{name:/এটি শুধু allocation candidate/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'Allocation candidate সংরক্ষণ'}).click();
  await expect(panel.getByRole('button',{name:'একই Allocation অনুরোধ Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই Allocation অনুরোধ Retry'}).click();
  await expect(panel.getByText(/Source-derived allocation candidate সংরক্ষিত/)).toBeVisible();
  await expect(panel.getByText(/2026-11-01 — 2026-12-01/)).toBeVisible();
  const body=await page.evaluate(()=>window.__a05Bodies.filter(v=>v.financeAttestationId));
  expect(body).toHaveLength(2);
  expect(body[0]).toEqual(body[1]);
  expect(Object.keys(body[0]).sort()).toEqual(
    ['financeAttestationId','reason','requestKey'].sort()
  );
  expect(JSON.stringify(body)).not.toContain('12345');
  expect(JSON.stringify(body)).not.toContain('99999999-9999-4999-8999-999999999999');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP66 50 percent eligibility preview is source-only, odd-paisa exact, same-key retry',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed commission eligibility source'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'Dealer commission eligibility preview'});
  await expect(panel.getByText('CP66PREVIEW001')).toBeVisible();
  await panel.getByRole('button',{name:'সম্ভাব্য Dealer যোগ্যতা নির্বাচন'}).click();
  await expect(panel.getByLabel('নির্বাচিত Allocation candidate UUID'))
    .toHaveValue('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  await panel.getByLabel('Audit কারণ')
    .fill('Synthetic eligible signed dealer preview with no real collected money');
  await panel.getByRole('checkbox',{name:/এটি কেবল সম্ভাব্য হিসাব/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'যোগ্যতার প্রিভিউ সংরক্ষণ'}).click();
  await expect(panel.getByRole('button',{name:'একই Preview Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই Preview Retry'}).click();
  await expect(panel.getByText(/শুধু সম্ভাব্য ৫০% যোগ্যতা যাচাই হয়েছে/)).toBeVisible();
  await expect(panel.getByText(/অবশিষ্ট অর্ধ পয়সা/)).toBeVisible();
  await expect(panel.getByText(/৳61.72/)).toBeVisible();
  const requests=await page.evaluate(()=>window.__a05Bodies.filter(v=>v.allocationCandidateId));
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(Object.keys(requests[0]).sort()).toEqual(
    ['allocationCandidateId','reason','requestKey'].sort());
  expect(JSON.stringify(requests)).not.toContain('12345');
  expect(JSON.stringify(requests)).not.toContain('99999999-9999-4999-8999-999999999999');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP67 independent manual clearing has masked account, file SHA and exact-key retry',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed independent clearing source'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'Independent SaaS manual clearing candidate'});
  await expect(panel.getByText('CP67CLEARING001')).toBeVisible();
  await panel.getByRole('button',{name:'স্বাধীন Clearing-এর জন্য নির্বাচন'}).click();
  await expect(panel.getByLabel('নির্বাচিত Allocation UUID'))
    .toHaveValue('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  await panel.getByLabel('Owner-অনুমোদিত receiving account')
    .selectOption('66666666-6666-4666-8666-666666666666');
  const bytes=Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4,5,6]);
  await panel.getByLabel(/নিজে দেখা official bank\/bKash statement PNG/).setInputFiles({
    name:'synthetic-independent-merchant-statement.png',
    mimeType:'image/png',buffer:bytes
  });
  const digest=await panel.locator('code.od-hash').textContent();
  expect(digest).toMatch(/^[a-f0-9]{64}$/);
  const localAt=await page.evaluate(()=>{
    const d=new Date(Date.now()-60000);
    return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  });
  await panel.getByLabel('Statement-এ দেখা settlement timestamp').fill(localAt);
  await panel.getByLabel('স্বতন্ত্র clearing check ও audit কারণ')
    .fill('Independently checked the official synthetic bKash merchant statement');
  await panel.getByRole('checkbox',{name:/আমি আগের চার ধাপের operator নই/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'শুধু Clearing candidate সংরক্ষণ'}).click();
  await expect(panel.getByRole('button',{name:'একই Clearing অনুরোধ Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই Clearing অনুরোধ Retry'}).click();
  await expect(panel.getByText(/শুধু manual clearing candidate সংরক্ষিত/)).toBeVisible();
  await expect(panel.getByText(/Received নয়, payable নয়/)).toBeVisible();
  const recorded=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.receivingAccountId));
  expect(recorded).toHaveLength(2);
  expect(recorded[0]).toEqual(recorded[1]);
  expect(Object.keys(recorded[0]).sort()).toEqual(
    ['allocationCandidateId','receivingAccountId','statementSha256',
      'observedSettledAt','reason','requestKey'].sort());
  expect(recorded[0].statementSha256).toBe(digest);
  expect(JSON.stringify(recorded)).not.toContain('12345');
  expect(JSON.stringify(recorded)).not.toContain('synthetic-independent-merchant-statement.png');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP68 owner-source manual SaaS receipt, exact 503 key and no renewal/commission',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed independently owner-certified settlement'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'Owner-certified SaaS manual receipts'});
  await expect(panel.getByText('CP68CERT00001')).toBeVisible();
  await expect(panel.getByText(/৳123.45/)).toBeVisible();
  await panel.getByRole('button',{name:'Final independent Finance posting-এর জন্য নির্বাচন'}).click();
  await expect(panel.getByLabel('নির্বাচিত Owner-certificate UUID'))
    .toHaveValue('88888888-8888-4888-8888-888888888888');
  await panel.getByLabel('Original statement reconciliation ও audit কারণ')
    .fill('Independent original bKash settlement certificate statement reviewed');
  await panel.getByRole('checkbox',{name:/আমি আগের maker, reviewer/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'শুধু Internal SaaS Receipt সংরক্ষণ'}).click();
  await expect(panel.getByRole('button',{name:'একই SaaS Receipt Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই SaaS Receipt Retry'}).click();
  await expect(panel.getByText(/Owner-certified manual SaaS collection receipt সংরক্ষিত/)).toBeVisible();
  await expect(panel.getByText(/Subscription active নয়, commission\/payout নয়/)).toBeVisible();
  const bodies=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.certificateId));
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toEqual(bodies[1]);
  expect(Object.keys(bodies[0]).sort()).toEqual([
    'certificateId','clearingCandidateId','reason','requestKey'
  ].sort());
  expect(JSON.stringify(bodies)).not.toContain('12345');
  expect(JSON.stringify(bodies)).not.toContain('99999999-9999-4999-8999-999999999999');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP69 internal refund and net reconciliation use exact original key, not mutable amount',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed owner-certified SaaS refund'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'Manual SaaS refund and net reconciliation'});
  await expect(panel.getByText('CP69REFUND0001')).toBeVisible();
  await expect(panel.getByText(/Net ৳123.45/)).toBeVisible();
  await panel.getByRole('button',{name:'স্বাধীন Refund posting-এর জন্য নির্বাচন'}).click();
  await expect(panel.getByLabel('নির্বাচিত Refund certificate UUID'))
    .toHaveValue('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaae');
  await panel.getByLabel('Original statement reconciliation এবং audit কারণ')
    .fill('Independent original merchant refund statement synthetic check');
  await panel.getByRole('checkbox',{name:/আমি original receipt maker বা refund certificate issuer নই/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'শুধু Internal SaaS Refund সংরক্ষণ'}).click();
  await expect(panel.getByRole('button',{name:'একই SaaS Refund Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই SaaS Refund Retry'}).click();
  await expect(panel.getByText(/Original SaaS receipt অপরিবর্তিত রেখে compensating/)).toBeVisible();
  await expect(panel.getByText(/Net ৳43.45/)).toBeVisible();
  await expect(panel.getByText(/−৳80.00/)).toBeVisible();
  const posted=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.certificateId));
  expect(posted).toHaveLength(2);
  expect(posted[0]).toEqual(posted[1]);
  expect(Object.keys(posted[0]).sort()).toEqual([
    'certificateId','receiptId','reason','requestKey'
  ].sort());
  expect(JSON.stringify(posted)).not.toContain('8000');
  expect(JSON.stringify(posted)).not.toContain('99999999-9999-4999-8999-999999999999');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP70 owner-priced subscription activation, exact Retry and refund review without cancellation',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed owner-approved SaaS price'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'Owner-approved SaaS subscription entitlements'});
  await expect(panel.getByText(/Approved price ৳123.45/)).toBeVisible();
  await panel.getByRole('button',{
    name:'স্বাধীন Paid Subscription activation-এর জন্য নির্বাচন'
  }).click();
  await expect(panel.getByLabel('নির্বাচিত Owner-approved price UUID'))
    .toHaveValue('dddddddd-dddd-4ddd-8ddd-ddddddddddee');
  await panel.getByLabel('Paid period/Shop যাচাই ও audit কারণ')
    .fill('Independent synthetic owner price and original unrefunded receipt checked');
  await panel.getByRole('checkbox',{name:/আমি আগের maker\/reviewer/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'Approved Paid Subscription Activate'}).click();
  await expect(panel.getByRole('button',{name:'একই Subscription Activation Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই Subscription Activation Retry'}).click();
  await expect(panel.getByText(/Owner-approved paid period অনুযায়ী Shop entitlement সংরক্ষিত/)).toBeVisible();
  await expect(panel.getByText(/Unrefunded paid receipt — Dealer payable নয়/)).toBeVisible();
  const posts=await page.evaluate(()=>window.__a05Bodies.filter(v=>v.priceCertificateId));
  expect(posts).toHaveLength(2);
  expect(posts[0]).toEqual(posts[1]);
  expect(Object.keys(posts[0]).sort()).toEqual(
    ['receiptId','priceCertificateId','reason','requestKey'].sort());
  expect(JSON.stringify(posts)).not.toContain('12345');
  expect(JSON.stringify(posts)).not.toContain('2035');
  await page.getByRole('button',{name:'QA Simulate refund after subscription activation'}).click();
  // A05 fixture rotates the authenticated session scope and resets the menu.
  // Reopen Finance only after the replacement scope is authorized.
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  await expect(panel.getByText(/Refund review প্রয়োজন: ৳80.00/)).toBeVisible();
  await expect(panel.getByText(/গ্রাহকের subscription স্বয়ংক্রিয়ভাবে বাতিল হয়নি/)).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP71 paginated owner-approved prices and entitlement history remain reachable at 360px',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed 2-page subscription entitlement'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'Owner-approved SaaS subscription entitlements'});
  await expect(panel.getByText(/Approved price ৳123.45/)).toBeVisible();
  await expect(panel.getByText(/Approved price ৳234.56/)).toHaveCount(0);
  await panel.getByRole('button',{name:'আরও অনুমোদিত মূল্য দেখুন'}).click();
  await expect(panel.getByText(/Approved price ৳234.56/)).toBeVisible();
  await expect(panel.getByRole('button',{name:'আরও অনুমোদিত মূল্য দেখুন'})).toHaveCount(0);
  await panel.getByRole('button',{name:'স্বাধীন Paid Subscription activation-এর জন্য নির্বাচন'}).last().click();
  await expect(panel.getByLabel('নির্বাচিত Owner-approved price UUID'))
    .toHaveValue('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeef');
  await expect(panel.getByText(/৳234.56 · Until/)).toHaveCount(0);
  await panel.getByRole('button',{name:'আরও activation history দেখুন'}).click();
  await expect(panel.getByText(/৳234.56 · Until/)).toBeVisible();
  await expect(panel.getByRole('button',{name:'আরও activation history দেখুন'})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP72 Finance refund-only triage preserves pagination and merchant access at 360px',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed 2-page subscription entitlement'}).click();
  await page.getByRole('button',{name:'QA Simulate refund after subscription activation'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'Owner-approved SaaS subscription entitlements'});
  await expect(panel.getByText(/Refund Review প্রয়োজন 1টি/)).toBeVisible();
  await expect(panel.getByText(/অবশিষ্ট net receipt ৳43.45/)).toBeVisible();
  await panel.getByRole('checkbox',{name:'শুধু Refund Review প্রয়োজন দেখুন'}).check();
  await expect(panel.getByText(/Net after refund: ৳43.45/)).toBeVisible();
  await expect(panel.getByText(/গ্রাহকের subscription স্বয়ংক্রিয়ভাবে বাতিল হয়নি/)).toBeVisible();
  await panel.getByRole('button',{name:'আরও activation history দেখুন'}).click();
  await expect(panel.getByText(/৳234.56 · Until/)).toHaveCount(0);
  await expect(panel.getByText(/লোড হওয়া 2টি activation-এর মধ্যে/)).toBeVisible();
  await panel.getByRole('checkbox',{name:'শুধু Refund Review প্রয়োজন দেখুন'}).uncheck();
  await expect(panel.getByText(/৳234.56 · Until/)).toBeVisible();
  const writes=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.priceCertificateId));
  expect(writes).toHaveLength(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP72 read-only refund refresh detects newly posted source without altering expiry',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed 2-page subscription entitlement'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'Owner-approved SaaS subscription entitlements'});
  const filter=panel.getByRole('checkbox',{name:'শুধু Refund Review প্রয়োজন দেখুন'});
  await filter.check();
  await expect(panel.getByText(/Refund Review প্রয়োজন 0টি/)).toBeVisible();
  await page.getByRole('button',{name:'QA Post refund without session switch'}).click();
  await expect(panel.getByText(/Refund Review প্রয়োজন 0টি/)).toBeVisible();
  await panel.getByRole('button',{name:'রিফান্ড স্ট্যাটাস রিফ্রেশ'}).click();
  await expect(panel.getByText(/Refund Review প্রয়োজন 1টি/)).toBeVisible();
  await expect(panel.getByText(/Net after refund: ৳43.45/)).toBeVisible();
  await expect(filter).toBeChecked();
  await expect(panel.getByText(/গ্রাহকের subscription স্বয়ংক্রিয়ভাবে বাতিল হয়নি/)).toBeVisible();
  const writes=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.priceCertificateId));
  expect(writes).toHaveLength(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP73 Finance read-only net source shows refund-aware half-paisa without payout',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed 2-page subscription entitlement'}).click();
  await page.getByRole('button',{name:'QA Post refund without session switch'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'Dealer commission eligibility preview'});
  await panel.getByRole('button',{name:'CP73 Net source যাচাই'}).click();
  const details=panel.getByRole('region',{name:'CP73 internal net readiness'});
  await expect(details.getByText(/internal net ৳43.45/)).toBeVisible();
  await expect(details.getByText(/Provisional 50% floor ৳21.72/)).toBeVisible();
  await expect(details.getByText(/অর্ধ পয়সা/)).toBeVisible();
  await expect(details.getByText(/PSP verified: NO · Payable: NO/)).toBeVisible();
  await expect(details.getByText(/Refund review প্রয়োজন/)).toBeVisible();
  const writes=await page.evaluate(()=>window.__a05Bodies.filter(x=>
    x.priceCertificateId||x.dealerCommissionId));
  expect(writes).toHaveLength(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP74 Finance opens immutable refund case with exact retry and no service change',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed 2-page subscription entitlement'}).click();
  await page.getByRole('button',{name:'QA Post refund without session switch'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'Independent SaaS refund review case intake'});
  await expect(panel.getByText(/Refund ৳80.00/)).toBeVisible();
  await panel.getByRole('button',{name:'স্বাধীন Finance Case খুলুন'}).click();
  await panel.getByLabel('Finance reviewer-এর audit কারণ')
    .fill('Synthetic independent Finance reviewer opens case without decision');
  await panel.getByRole('checkbox',{name:/আমি সংশ্লিষ্ট refund poster/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'AWAITING_POLICY Case Open'}).click();
  await expect(panel.getByRole('button',{name:'একই Refund Case Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই Refund Case Retry'}).click();
  await expect(panel.getByText(/Refund review case খোলা হয়েছে/)).toBeVisible();
  await expect(panel.getByText(/AWAITING_POLICY · Case:/)).toBeVisible();
  await expect(panel.getByRole('button',{name:'স্বাধীন Finance Case খুলুন'})).toHaveCount(0);
  const bodies=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.refundId));
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toEqual(bodies[1]);
  expect(Object.keys(bodies[0]).sort()).toEqual(['refundId','reason','requestKey'].sort());
  expect(JSON.stringify(bodies)).not.toContain('8000');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP75 Finance requests external proof, same-key retry and no bank verification',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed 2-page subscription entitlement'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const panel=page.getByRole('region',{name:'CP75 independent settlement proof requests'});
  await expect(panel.getByText(/Internal source amount ৳123.45/)).toBeVisible();
  await panel.getByRole('button',{name:'স্বাধীন Evidence Request খুলুন'}).click();
  await panel.getByLabel('Evidence custody / Finance review-এর কারণ')
    .fill('Synthetic bank reconciliation proof required, not authenticated yet');
  await panel.getByRole('checkbox',{name:/আমি original receipt poster/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'AWAITING_EXTERNAL_PROOF Request Open'}).click();
  await expect(panel.getByRole('button',{name:'একই Proof Request Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই Proof Request Retry'}).click();
  await expect(panel.getByText(/External proof request সংরক্ষিত/)).toBeVisible();
  await expect(panel.getByText(/AWAITING_EXTERNAL_PROOF · Request:/)).toBeVisible();
  await expect(panel.getByRole('button',{name:'স্বাধীন Evidence Request খুলুন'})).toHaveCount(0);
  const requests=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.receiptId&&
    !x.priceCertificateId&&!x.certificateId));
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(Object.keys(requests[0]).sort()).toEqual(['receiptId','reason','requestKey'].sort());
  expect(JSON.stringify(requests)).not.toContain('12345');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP76 local-hash evidence intake stays unverified with same-key retry',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed 2-page subscription entitlement'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const cp75=page.getByRole('region',{name:'CP75 independent settlement proof requests'});
  await cp75.getByRole('button',{name:'স্বাধীন Evidence Request খুলুন'}).click();
  await cp75.getByLabel('Evidence custody / Finance review-এর কারণ')
    .fill('Synthetic private statement proof collection request');
  await cp75.getByRole('checkbox',{name:/আমি original receipt poster/}).check();
  await cp75.getByRole('button',{name:'AWAITING_EXTERNAL_PROOF Request Open'}).click();
  await expect(cp75.getByText(/External proof request সংরক্ষিত/)).toBeVisible();
  const panel=page.getByRole('region',{name:'CP76 unverified external evidence intake'});
  await panel.getByRole('button',{name:'Evidence Queue Refresh'}).click();
  await expect(panel.getByText(/Internal original ৳123.45/)).toBeVisible();
  await panel.getByRole('button',{name:'Evidence Metadata নির্বাচন'}).click();
  await panel.getByLabel(/Statement-এ দেখা Gross/).fill('123.45');
  await panel.getByLabel('Statement external transaction reference').fill('CP75_QA_PAY_01');
  await panel.getByLabel('Statement observed settlement date/time').fill('2026-11-09T12:00');
  await panel.getByLabel(/Approved private archive custody ID/).fill('QA_PRIVATE_ARCHIVE_2026');
  await panel.getByLabel(/Local statement PDF\/CSV/).setInputFiles({
    name:'synthetic-statement.pdf',mimeType:'application/pdf',
    buffer:Buffer.from('%PDF-1.7\\nSynthetic evidence only\\n%%EOF')
  });
  await panel.getByLabel('Independent Finance reason').fill(
    'Independent evidence digest intake and reconciliation pending third-party proof');
  await panel.getByRole('checkbox',{name:/আমি original proof requester/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await panel.getByRole('button',{name:'EVIDENCE_SUBMITTED_UNVERIFIED'}).click();
  await expect(panel.getByRole('button',{name:'একই Evidence Retry'})).toBeVisible();
  await panel.getByRole('button',{name:'একই Evidence Retry'}).click();
  await expect(panel.getByText(/Metadata archived as UNVERIFIED/)).toBeVisible();
  await expect(panel.getByText(/1 quarantined submissions/)).toBeVisible();
  const records=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.proofRequestId));
  expect(records).toHaveLength(2);
  expect(records[0]).toEqual(records[1]);
  expect(Object.keys(records[0]).sort()).toEqual([
    'proofRequestId','observedAmountMinor','observedPaymentChannel',
    'observedExternalReference','observedSettledAt','evidenceSha256',
    'privateCustodyReference','reason','requestKey'
  ].sort());
  expect(String(records[0].evidenceSha256)).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(records)).not.toContain('%PDF-');
  expect(JSON.stringify(records)).not.toContain('synthetic-statement.pdf');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP77 reviewer HOLD then REVOKE without ever accepting bank/PSP evidence',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed 2-page subscription entitlement'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const cp75=page.getByRole('region',{name:'CP75 independent settlement proof requests'});
  await cp75.getByRole('button',{name:'স্বাধীন Evidence Request খুলুন'}).click();
  await cp75.getByLabel('Evidence custody / Finance review-এর কারণ')
    .fill('Bank statement authentication requested for synthetic QA');
  await cp75.getByRole('checkbox',{name:/আমি original receipt poster/}).check();
  await cp75.getByRole('button',{name:'AWAITING_EXTERNAL_PROOF Request Open'}).click();
  await expect(cp75.getByText(/External proof request সংরক্ষিত/)).toBeVisible();
  const intake=page.getByRole('region',{name:'CP76 unverified external evidence intake'});
  await intake.getByRole('button',{name:'Evidence Queue Refresh'}).click();
  await intake.getByRole('button',{name:'Evidence Metadata নির্বাচন'}).click();
  await intake.getByLabel(/Statement-এ দেখা Gross/).fill('123.45');
  await intake.getByLabel('Statement external transaction reference').fill('CP75_QA_PAY_01');
  await intake.getByLabel('Statement observed settlement date/time').fill('2026-11-09T12:00');
  await intake.getByLabel(/Approved private archive custody ID/).fill('CP77_PRIVATE_ARCHIVE_2026');
  await intake.getByLabel(/Local statement PDF\/CSV/).setInputFiles({
    name:'cp77-statement.pdf',mimeType:'application/pdf',
    buffer:Buffer.from('%PDF-1.7\\nIndependent evidence QA\\n%%EOF')
  });
  await intake.getByLabel('Independent Finance reason')
    .fill('Evidence entered only for independent reviewer decision');
  await intake.getByRole('checkbox',{name:/আমি original proof requester/}).check();
  await intake.getByRole('button',{name:'EVIDENCE_SUBMITTED_UNVERIFIED'}).click();
  await expect(intake.getByText(/Metadata archived as UNVERIFIED/)).toBeVisible();
  const review=page.getByRole('region',{name:'CP77 independent evidence reviewer'});
  await review.getByRole('button',{name:'Review Queue Refresh'}).click();
  await expect(review.getByText(/Status: PENDING_REVIEW/)).toBeVisible();
  await review.getByRole('button',{name:'Independent Review নির্বাচন'}).click();
  await review.getByLabel('Independent reviewer-এর audit কারণ')
    .fill('External bank authenticity has not been independently established');
  await review.getByRole('checkbox',{name:/আমি evidence submitter/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await review.getByRole('button',{name:'Independent Review Record'}).click();
  await expect(review.getByRole('button',{name:'একই Review Retry'})).toBeVisible();
  await review.getByRole('button',{name:'একই Review Retry'}).click();
  await expect(review.getByText(/HOLD_FOR_PROVIDER_AUTHENTICATION recorded immutably/))
    .toBeVisible();
  await expect(review.getByText(/Status: HOLD_FOR_PROVIDER_AUTHENTICATION/))
    .toBeVisible();
  await review.getByRole('button',{name:'Independent Review নির্বাচন'}).click();
  await review.getByLabel('Independent reviewer-এর audit কারণ')
    .fill('Evidence custody assurance revoked; reject evidence for any future verification');
  await review.getByRole('checkbox',{name:/আমি evidence submitter/}).check();
  await review.getByRole('button',{name:'Independent Review Record'}).click();
  await expect(review.getByText(/REVOKE_EVIDENCE recorded immutably/)).toBeVisible();
  await expect(review.getByText(/Status: REVOKE_EVIDENCE/)).toBeVisible();
  await expect(review.getByText(/Terminal review closed/)).toBeVisible();
  await expect(review.getByRole('button',{name:'Independent Review নির্বাচন'})).toHaveCount(0);
  const actions=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.submissionId));
  expect(actions).toHaveLength(3);
  expect(actions[0]).toEqual(actions[1]);
  expect(actions[0].action).toBe('HOLD_FOR_PROVIDER_AUTHENTICATION');
  expect(actions[2].action).toBe('REVOKE_EVIDENCE');
  for(const row of actions)expect(Object.keys(row).sort()).toEqual(
    ['submissionId','action','reason','requestKey'].sort());
  expect(JSON.stringify(actions)).not.toContain('providerApiVerified');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP78 risk queue remains not configured after HOLD and terminal REVOKE',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.getByRole('button',{name:'QA Seed 2-page subscription entitlement'}).click();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  const cp75=page.getByRole('region',{name:'CP75 independent settlement proof requests'});
  await cp75.getByRole('button',{name:'স্বাধীন Evidence Request খুলুন'}).click();
  await cp75.getByLabel('Evidence custody / Finance review-এর কারণ')
    .fill('Bank statement authentication requested for synthetic QA');
  await cp75.getByRole('checkbox',{name:/আমি original receipt poster/}).check();
  await cp75.getByRole('button',{name:'AWAITING_EXTERNAL_PROOF Request Open'}).click();
  await expect(cp75.getByText(/External proof request সংরক্ষিত/)).toBeVisible();
  const intake=page.getByRole('region',{name:'CP76 unverified external evidence intake'});
  await intake.getByRole('button',{name:'Evidence Queue Refresh'}).click();
  await intake.getByRole('button',{name:'Evidence Metadata নির্বাচন'}).click();
  await intake.getByLabel(/Statement-এ দেখা Gross/).fill('123.45');
  await intake.getByLabel('Statement external transaction reference').fill('CP75_QA_PAY_01');
  await intake.getByLabel('Statement observed settlement date/time').fill('2026-11-09T12:00');
  await intake.getByLabel(/Approved private archive custody ID/).fill('CP77_PRIVATE_ARCHIVE_2026');
  await intake.getByLabel(/Local statement PDF\/CSV/).setInputFiles({
    name:'cp77-statement.pdf',mimeType:'application/pdf',
    buffer:Buffer.from('%PDF-1.7\\nIndependent evidence QA\\n%%EOF')
  });
  await intake.getByLabel('Independent Finance reason')
    .fill('Evidence entered only for independent reviewer decision');
  await intake.getByRole('checkbox',{name:/আমি original proof requester/}).check();
  await intake.getByRole('button',{name:'EVIDENCE_SUBMITTED_UNVERIFIED'}).click();
  await expect(intake.getByText(/Metadata archived as UNVERIFIED/)).toBeVisible();
  const review=page.getByRole('region',{name:'CP77 independent evidence reviewer'});
  await review.getByRole('button',{name:'Review Queue Refresh'}).click();
  await expect(review.getByText(/Status: PENDING_REVIEW/)).toBeVisible();
  await review.getByRole('button',{name:'Independent Review নির্বাচন'}).click();
  await review.getByLabel('Independent reviewer-এর audit কারণ')
    .fill('External bank authenticity has not been independently established');
  await review.getByRole('checkbox',{name:/আমি evidence submitter/}).check();
  await page.getByRole('button',{name:'QA Next POST 503'}).click();
  await review.getByRole('button',{name:'Independent Review Record'}).click();
  await expect(review.getByRole('button',{name:'একই Review Retry'})).toBeVisible();
  await review.getByRole('button',{name:'একই Review Retry'}).click();
  await expect(review.getByText(/HOLD_FOR_PROVIDER_AUTHENTICATION recorded immutably/))
    .toBeVisible();
  await expect(review.getByText(/Status: HOLD_FOR_PROVIDER_AUTHENTICATION/))
    .toBeVisible();
  await review.getByRole('button',{name:'Independent Review নির্বাচন'}).click();
  await review.getByLabel('Independent reviewer-এর audit কারণ')
    .fill('Evidence custody assurance revoked; reject evidence for any future verification');
  await review.getByRole('checkbox',{name:/আমি evidence submitter/}).check();
  await review.getByRole('button',{name:'Independent Review Record'}).click();
  await expect(review.getByText(/REVOKE_EVIDENCE recorded immutably/)).toBeVisible();
  await expect(review.getByText(/Status: REVOKE_EVIDENCE/)).toBeVisible();
  const risk=page.getByRole('region',{name:'CP78 external provider authentication risk'});
  await risk.getByRole('button',{name:'Risk Queue Refresh'}).click();
  await expect(risk.getByText(/Risk: REVOKED_EVIDENCE/)).toBeVisible();
  await expect(risk.getByText(/Bank transfer — NOT_CONFIGURED/)).toBeVisible();
  await expect(risk.getByText(/bKash Merchant — NOT_CONFIGURED/)).toBeVisible();
  await expect(risk.getByText(/Provider authenticated: No/)).toBeVisible();
  await expect(risk.getByText(/Revoked evidence — excluded/)).toBeVisible();
  await expect(risk.getByRole('button',{name:/Verify|Payout|Approve|Earn/i})).toHaveCount(0);

  await expect(review.getByText(/Terminal review closed/)).toBeVisible();
  await expect(review.getByRole('button',{name:'Independent Review নির্বাচন'})).toHaveCount(0);
  const actions=await page.evaluate(()=>window.__a05Bodies.filter(x=>x.submissionId));
  expect(actions).toHaveLength(3);
  expect(actions[0]).toEqual(actions[1]);
  expect(actions[0].action).toBe('HOLD_FOR_PROVIDER_AUTHENTICATION');
  expect(actions[2].action).toBe('REVOKE_EVIDENCE');
  for(const row of actions)expect(Object.keys(row).sort()).toEqual(
    ['submissionId','action','reason','requestKey'].sort());
  expect(JSON.stringify(actions)).not.toContain('providerApiVerified');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP81 Platform Admin navigation stays fail-closed after a default-OFF server capability handshake',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.goto(url+'/platform/dealers');
  await expect(page.getByRole('button',{name:'ডিলার পরিচালনা'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'ডিলার পরিচালনা — অনুমোদন অপেক্ষমাণ'}))
    .toBeVisible();
  await expect(page.getByText(/ডিলার Admin সেবার চালু হওয়ার অনুমোদন এখনও নেই/)).toBeVisible();
  await expect(page.getByRole('button',{name:/Dealer.*Register|New Dealer/i})).toHaveCount(0);
  const calls=await page.evaluate(()=>window.__a05Requests);
  expect(calls.some(x=>x.includes('/api/platform/dealer-capabilities'))).toBe(true);
  expect(calls.some(x=>x.includes('/api/platform/dealers?'))).toBe(false);
});
test('R03: Tab and Shift+Tab stay in dialog and Escape restores trigger focus',async({page})=>{
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  const trigger=page.getByRole('button',{name:'অনুমোদন',exact:true});
  await trigger.click();
  const modal=page.getByRole('dialog',{name:'সুরক্ষিত পরিবর্তন নিশ্চিতকরণ'});
  await expect(modal).toHaveAttribute('aria-modal','true');
  await expect(modal.getByRole('textbox',{name:/সিদ্ধান্তের কারণ/})).toBeFocused();
  const buttons=modal.locator('button:not([disabled])');
  await buttons.last().focus();
  await page.keyboard.press('Tab');
  await expect(buttons.first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(buttons.last()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('R03: at 360px no overflow and uncertified operations remain disabled',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.reload();
  await expect(page.getByRole('heading',{name:'ডিলার পরিচালনা'})).toBeVisible();
  await page.getByRole('button',{name:'এলাকা ও হিসাব'}).click();
  await expect(page.getByRole('button',{name:'ডিলার নির্বাচন করে এলাকা বরাদ্দ'})).toBeEnabled();
  for(const name of ['লিড অনুমোদন অনুপলব্ধ',
    'Transfer অনুপলব্ধ','Payout অনুমোদন বন্ধ']){
    await expect(page.getByRole('button',{name})).toBeDisabled();
  }
  const overflow=await page.evaluate(()=>
    document.documentElement.scrollWidth>window.innerWidth);
  expect(overflow).toBe(false);
});

test('401/403 revocation hides previous private data without trying to recover it',async({page})=>{
  await page.getByRole('button',{name:'ডিলার তালিকা'}).click();
  await page.getByRole('button',{name:'বিস্তারিত'}).click();
  await expect(page.getByText('SYNTHETIC-DEALER-A')).toBeVisible();
  await page.getByRole('button',{name:'QA Next GET 403'}).click();
  await page.getByRole('button',{name:'রিফ্রেশ'}).click();
  await expect(page.getByText('SYNTHETIC-DEALER-A')).toHaveCount(0);
  await expect(page.getByText(/অনুমতি প্রত্যাখ্যাত/)).toBeVisible();
});

});
