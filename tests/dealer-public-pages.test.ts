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
  // UI literals moved to the shared typed language catalog; both variants must
  // preserve the eligibility boundary and non-guaranteed commission disclaimer.
  const catalog=read('i18n.tsx');
  assert.match(publicFiles, /dealer\.commissionPercent/);
  assert.match(publicFiles, /dealer\.commissionNoGuarantee/);
  assert.match(catalog, /৫০% কমিশনের সুযোগ/);
  assert.match(catalog, /Potential 50% commission/);
  assert.match(catalog, /কোনো নির্দিষ্ট আয় বা কমিশন পরিশোধের নিশ্চয়তা নেই/);
  assert.match(catalog, /No earnings or commission payout is guaranteed/);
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

test('merchant landing FAQ truthfully describes optional stock, barcode labels and payment limits in both languages', () => {
  const landing=read('LandingPage.tsx');
  const catalog=read('i18n.tsx');
  assert.match(landing, /t\('landing\.q4'\)/);
  assert.match(landing, /t\('landing\.a4'\)/);
  const bn=catalog.match(/'landing\.a4': \{bn:"([^"]+)",en:"([^"]+)"\}/);
  assert.ok(bn, 'Paired BN/EN stock/payment FAQ must exist');
  assert.match(bn[1], /ঐচ্ছিক স্টক ট্র্যাকিং/);
  assert.match(bn[1], /বারকোড স্ক্যান/);
  assert.match(bn[1], /Code 128\/QR লেবেল/);
  assert.match(bn[1], /অনলাইন পেমেন্টের স্বয়ংক্রিয় যাচাই এখনো চালু হয়নি/);
  assert.doesNotMatch(bn[1], /স্টক ম্যানেজমেন্ট.*অন্তর্ভুক্ত নয়/);
  assert.match(bn[2], /Optional stock tracking/);
  assert.match(bn[2], /Automatic online-payment verification is not enabled yet/);
});
test('A01 public-facing branding uses Ozzyl Billing without the SaaS suffix', () => {
  const publicPages = ['LandingPage.tsx', 'DealerLandingPage.tsx', 'DealerApplyPage.tsx'].map(read).join('\n');
  assert.doesNotMatch(publicPages, /Ozzyl Billing SaaS|Billing SaaS/i);
  assert.match(publicPages, /Ozzyl Billing/);
});
