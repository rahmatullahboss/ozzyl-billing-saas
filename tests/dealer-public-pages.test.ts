import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const read = (name: string) => readFileSync(new URL('../web/' + name, import.meta.url), 'utf8');
test('dealer public navigation, form and page exports remain route-owned by A00', () => {
  const landing = read('LandingPage.tsx');
  const dealer = read('DealerLandingPage.tsx');
  const apply = read('DealerApplyPage.tsx');
  assert.match(landing, /lp-nav[\s\S]*?href="\/dealers"/);
  // POSNEXT main uses its mobile-visible hero CTAs, not the old mobile nav.
  assert.match(landing, /lp-hero-actions[\s\S]*?href="\/dealers"/);
  assert.match(landing, /lp-footer-links[\s\S]*?href="\/dealers"/);
  assert.match(dealer, /export function DealerLandingPage/);
  assert.match(apply, /export function DealerApplyPage/);
  assert.match(apply, /\/api\/public\/dealer-applications/);
  assert.doesNotMatch(dealer + apply, /\/api\/platform\/|\/api\/dealer\/me/);
});
test('consent defaults OFF; only persisted HTTP 202 received=true requestId unlocks success', () => {
  const apply = read('DealerApplyPage.tsx');
  assert.match(apply, /privacyConsent: false, marketingConsent: false/);
  assert.match(apply, /privacyConsent: \{accepted: true as const, version: DEALER_PRIVACY_CONSENT_VERSION\}/);
  assert.match(apply, /requestKey: key/);
  assert.match(apply, /response\.status !== 202/);
  assert.match(apply, /result\.received !== true/);
  assert.match(apply, /setRequestId\(result\.requestId\)/);
  assert.match(apply, /disabled=\{busy \|\|/);
});
test('public dealer source avoids price, investment and guaranteed-earning content', () => {
  const publicFiles = ['DealerLandingPage.tsx','DealerApplyPage.tsx','dealer-landing.css'].map(read).join('\n');
  const prohibited = [/৳\s*\d/, /\bBDT\s*\d/i, /\bfee_quote_minor\b/i, /\bfeePaidMinor\b/, /guaranteed income/i, /investment calculator/i, /application\/ld\+json/i];
  for (const rule of prohibited) assert.doesNotMatch(publicFiles, rule);
  assert.match(publicFiles, /৫০%/);
  assert.match(publicFiles, /কোনো নির্দিষ্ট আয় বা কমিশন পরিশোধের নিশ্চয়তা নেই/);
});
test('form has semantic labels, direct privacy link and responsive rules', () => {
  const apply = read('DealerApplyPage.tsx');
  const css = read('dealer-landing.css');
  for (const id of ['dealer-name','dealer-phone','dealer-area','dealer-business','dealer-email','dealer-message']) {
    assert.ok(apply.includes('htmlFor="' + id + '"'));
    assert.ok(apply.includes('id="' + id + '"'));
  }
  assert.match(apply, /role="alert"/);
  assert.match(apply, /href="\/privacy"/);
  assert.match(css, /@media\(max-width:560px\)/);
});

test('merchant landing FAQ accurately describes optional piece-stock, barcode labels and payment limits', () => {
  const landing = read('LandingPage.tsx');
  const faq = landing.match(/<details><summary>স্টক, বারকোড ও অটোমেটিক পেমেন্ট আছে\?<\/summary><p>(.*?)<\/p><\/details>/)?.[1];
  assert.ok(faq, 'The stock/payment FAQ must exist');
  assert.match(faq, /ঐচ্ছিক পিস-ভিত্তিক স্টক ট্র্যাকিং/);
  assert.match(faq, /বারকোড স্ক্যান/);
  assert.match(faq, /Code 128\/QR লেবেল/);
  assert.match(faq, /অনলাইন পেমেন্টের স্বয়ংক্রিয় যাচাই এখনো চালু হয়নি/);
  assert.doesNotMatch(faq, /স্টক ম্যানেজমেন্ট.*অন্তর্ভুক্ত নয়/);
});
test('A01 public-facing branding uses Ozzyl Billing without the SaaS suffix', () => {
  const publicPages = ['LandingPage.tsx', 'DealerLandingPage.tsx', 'DealerApplyPage.tsx'].map(read).join('\n');
  assert.doesNotMatch(publicPages, /Ozzyl Billing SaaS|Billing SaaS/i);
  assert.match(publicPages, /Ozzyl Billing/);
});
