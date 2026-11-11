import React, {useRef, useState} from 'react';
import {ArrowLeft, ArrowRight, CheckCircle2, LockKeyhole, Send} from 'lucide-react';
import {DealerSiteFooter, DealerSiteHeader, useDealerPageMeta} from './DealerLandingPage.js';
import './dealer-landing.css';

export const DEALER_PRIVACY_CONSENT_VERSION = 'dealer-inquiry-v1-2026-11-07';

type Draft = {name: string; phone: string; preferredArea: string; businessName: string; email: string; message: string; privacyConsent: boolean; marketingConsent: boolean};
type Field = keyof Draft;
type Errors = Partial<Record<Field, string>>;
const initial: Draft = {name: '', phone: '', preferredArea: '', businessName: '', email: '', message: '', privacyConsent: false, marketingConsent: false};
const strip = (value: string) => value.trim().replace(/\s+/g, ' ');
export function normalizeDealerPhone(value: string) {
  const phone = value.replace(/[\s()-]/g, '');
  if (/^8801[3-9]\d{8}$/.test(phone)) return '+' + phone;
  return phone;
}
export function validateDealerDraft(values: Draft): Errors {
  const errors: Errors = {};
  if (strip(values.name).length < 2 || strip(values.name).length > 100) errors.name = '২ থেকে ১০০ অক্ষরের নাম লিখুন।';
  if (!/^(?:01[3-9]\d{8}|\+8801[3-9]\d{8})$/.test(normalizeDealerPhone(values.phone))) errors.phone = 'সঠিক বাংলাদেশি মোবাইল নম্বর লিখুন (01… অথবা +8801…)।';
  if (strip(values.preferredArea).length < 2 || strip(values.preferredArea).length > 160) errors.preferredArea = 'জেলা, উপজেলা বা এলাকার নাম ২–১৬০ অক্ষরে লিখুন।';
  if (strip(values.businessName).length > 120) errors.businessName = 'প্রতিষ্ঠানের নাম সর্বোচ্চ ১২০ অক্ষর।';
  if (values.email.trim() && (values.email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))) errors.email = 'সঠিক ইমেইল ঠিকানা লিখুন।';
  if (values.message.trim().length > 1000) errors.message = 'বার্তা সর্বোচ্চ ১০০০ অক্ষর।';
  if (!values.privacyConsent) errors.privacyConsent = 'আবেদনের তথ্য ব্যবহারে সম্মতি দিতে হবে।';
  return errors;
}

export function DealerApplyPage() {
  useDealerPageMeta('ডিলারশিপ আবেদন | Ozzyl Billing', 'Ozzyl Billing ডিলারশিপ সম্পর্কে যোগাযোগের অনুরোধ পাঠান। আপনার এলাকা ও যোগাযোগের তথ্য দিন।', '/dealers/apply');
  const [form, setForm] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requestId, setRequestId] = useState('');
  const [trap, setTrap] = useState('');
  const attempt = useRef<{body: string; key: string} | null>(null);
  const update = (name: Field, value: string | boolean) => {
    setForm(old => ({...old, [name]: value}));
    setErrors(old => ({...old, [name]: undefined}));
    setError('');
  };

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || requestId) return;
    const problems = validateDealerDraft(form);
    setErrors(problems);
    if (Object.keys(problems).length) { setError('চিহ্নিত ঘরগুলো সংশোধন করুন।'); return; }
    if (trap) { setError('আবেদন পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'); return; }
    if (!globalThis.crypto?.randomUUID) { setError('নিরাপদ সংযোগে পৃষ্ঠাটি আবার খুলে চেষ্টা করুন।'); return; }
    const payload = {
      name: strip(form.name),
      phone: normalizeDealerPhone(form.phone),
      preferredArea: strip(form.preferredArea),
      ...(strip(form.businessName) ? {businessName: strip(form.businessName)} : {}),
      ...(form.email.trim() ? {email: form.email.trim().toLowerCase()} : {}),
      ...(form.message.trim() ? {message: form.message.trim()} : {}),
      privacyConsent: {accepted: true as const, version: DEALER_PRIVACY_CONSENT_VERSION},
      marketingConsent: form.marketingConsent
    };
    const canonical = JSON.stringify(payload);
    const key = attempt.current?.body === canonical ? attempt.current.key : globalThis.crypto.randomUUID();
    attempt.current = {body: canonical, key};
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/public/dealer-applications', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: {'content-type': 'application/json', 'x-ozzyl-client': '1'},
        body: JSON.stringify({...payload, requestKey: key})
      });
      if (response.status !== 202) {
        if (response.status === 404 || response.status === 503) throw new Error('এই মুহূর্তে অনলাইন আবেদন গ্রহণ চালু নেই। পরে আবার চেষ্টা করুন।');
        if (response.status === 429) throw new Error('অনেকবার চেষ্টা করা হয়েছে। পরে আবার আবেদন করুন।');
        if (response.status === 400 || response.status === 422) throw new Error('তথ্য গ্রহণ করা যায়নি। সঠিক তথ্য ও সম্মতি যাচাই করুন।');
        throw new Error('সার্ভারের কারণে আবেদন পাঠানো যায়নি। পরে আবার চেষ্টা করুন।');
      }
      const result: unknown = await response.json().catch(() => null);
      if (!result || typeof result !== 'object' || !('received' in result) || result.received !== true ||
          !('requestId' in result) || typeof result.requestId !== 'string' || result.requestId.length === 0) {
        throw new Error('আবেদন সংরক্ষণের নিশ্চিত উত্তর পাওয়া যায়নি। পুনরায় চেষ্টা করুন।');
      }
      setRequestId(result.requestId);
    } catch (cause) {
      setError(cause instanceof Error && !cause.message.toLowerCase().includes('fetch')
        ? cause.message : 'সংযোগ পাওয়া যায়নি। ইন্টারনেট পরীক্ষা করে আবার চেষ্টা করুন।');
    } finally { setBusy(false); }
  }

  return <div className="dl">
    <a className="dl-skip" href="#dl-apply-main">মূল বিষয়ে যান</a>
    <DealerSiteHeader/>
    <main id="dl-apply-main" className="dl-apply-main">
      <div className="dl-container">
        <a href="/dealers" className="dl-back"><ArrowLeft size={17}/> ডিলারশিপের বিস্তারিত দেখুন</a>
        <div className="dl-apply-layout">
          <div className="dl-apply-intro">
            <span className="dl-kicker">ডিলারশিপে আগ্রহ</span>
            <h1>আপনার এলাকার কথা জানান</h1>
            <p>যোগাযোগের তথ্য দিলে আবেদন যাচাইয়ের সুযোগ থাকবে। পরবর্তী আলোচনা ও লিখিত চুক্তি ছাড়া কোনো ডিলারশিপ অনুমোদিত নয়।</p>
            <div className="dl-apply-note"><LockKeyhole size={20}/><p>এখানে জাতীয় পরিচয়পত্র, আর্থিক নথি বা সংবেদনশীল কাগজপত্র পাঠাবেন না। কেবল প্রয়োজনীয় যোগাযোগের তথ্য দিন।</p></div>
            <p className="dl-apply-subtle">আবেদন গ্রহণের প্রযুক্তিগত সেবা চালু না থাকলে ফর্ম স্পষ্ট ত্রুটি জানাবে; কোনো তথ্য সংরক্ষণের ভান করবে না।</p>
          </div>
          <section className="dl-form-card" aria-labelledby="dl-form-title">
            {requestId ? <div className="dl-apply-success" role="status">
              <CheckCircle2 size={42} aria-hidden="true"/>
              <h2>আপনার যোগাযোগের অনুরোধ গ্রহণ করা হয়েছে</h2>
              <p>সার্ভার থেকে সংরক্ষণের নিশ্চয়তা পাওয়া গেছে। যাচাইয়ের পরে প্রয়োজন হলে যোগাযোগ করা হবে; এটি ডিলার অনুমোদন নয়।</p>
              <a className="dl-button dl-button-outline" href="/dealers">ডিলারশিপ পৃষ্ঠায় ফিরুন <ArrowRight size={17}/></a>
            </div> : <>
              <h2 id="dl-form-title">যোগাযোগের অনুরোধ</h2><p className="dl-form-help">* চিহ্নিত ঘরগুলো বাধ্যতামূলক।</p>
              <form onSubmit={submit} noValidate aria-busy={busy}>
                <div className="dl-form-grid">
                  <div className="dl-field"><label htmlFor="dealer-name">আপনার নাম <span aria-hidden="true">*</span></label><input id="dealer-name" name="name" autoComplete="name" value={form.name} onChange={e => update('name',e.target.value)} maxLength={100} required aria-invalid={!!errors.name} aria-describedby={errors.name?'dealer-name-error':undefined}/>{errors.name && <small id="dealer-name-error" className="dl-field-error">{errors.name}</small>}</div>
                  <div className="dl-field"><label htmlFor="dealer-phone">মোবাইল নম্বর <span aria-hidden="true">*</span></label><input id="dealer-phone" name="tel" type="tel" inputMode="tel" placeholder="01XXXXXXXXX" autoComplete="tel" value={form.phone} onChange={e => update('phone',e.target.value)} maxLength={20} required aria-invalid={!!errors.phone} aria-describedby={errors.phone?'dealer-phone-error':undefined}/>{errors.phone && <small id="dealer-phone-error" className="dl-field-error">{errors.phone}</small>}</div>
                  <div className="dl-field dl-full"><label htmlFor="dealer-area">পছন্দের জেলা / উপজেলা / এলাকা <span aria-hidden="true">*</span></label><input id="dealer-area" name="address-level2" autoComplete="address-level2" placeholder="যেমন: বরগুনা সদর" value={form.preferredArea} onChange={e => update('preferredArea',e.target.value)} maxLength={160} required aria-invalid={!!errors.preferredArea} aria-describedby={errors.preferredArea?'dealer-area-error':undefined}/>{errors.preferredArea && <small id="dealer-area-error" className="dl-field-error">{errors.preferredArea}</small>}</div>
                  <div className="dl-field"><label htmlFor="dealer-business">ব্যবসা বা প্রতিষ্ঠানের নাম <span>(ঐচ্ছিক)</span></label><input id="dealer-business" name="organization" autoComplete="organization" value={form.businessName} onChange={e => update('businessName',e.target.value)} maxLength={120} aria-invalid={!!errors.businessName}/>{errors.businessName && <small className="dl-field-error">{errors.businessName}</small>}</div>
                  <div className="dl-field"><label htmlFor="dealer-email">ইমেইল <span>(ঐচ্ছিক)</span></label><input id="dealer-email" name="email" type="email" autoComplete="email" value={form.email} onChange={e => update('email',e.target.value)} maxLength={254} aria-invalid={!!errors.email} aria-describedby={errors.email?'dealer-email-error':undefined}/>{errors.email && <small id="dealer-email-error" className="dl-field-error">{errors.email}</small>}</div>
                  <div className="dl-field dl-full"><label htmlFor="dealer-message">সংক্ষিপ্ত পরিচিতি বা বার্তা <span>(ঐচ্ছিক)</span></label><textarea id="dealer-message" name="message" rows={4} value={form.message} onChange={e => update('message',e.target.value)} maxLength={1000} aria-invalid={!!errors.message} aria-describedby={errors.message?'dealer-message-error':undefined}/>{errors.message && <small id="dealer-message-error" className="dl-field-error">{errors.message}</small>}</div>
                </div>
                <div className="dl-honeypot" aria-hidden="true"><label htmlFor="dealer-website">Website</label><input id="dealer-website" name="website" tabIndex={-1} autoComplete="off" value={trap} onChange={e=>setTrap(e.target.value)}/></div>
                <div className="dl-consents">
                  <label className="dl-checkbox"><input type="checkbox" checked={form.privacyConsent} onChange={e=>update('privacyConsent',e.target.checked)} required aria-invalid={!!errors.privacyConsent}/><span>আমার যোগাযোগ ও এলাকার তথ্য এই অনুসন্ধানের উত্তর দেওয়া ও যাচাইয়ের জন্য ব্যবহারে সম্মতি দিচ্ছি। <a href="/privacy">গোপনীয়তা নীতি</a> পড়েছি। <b aria-hidden="true">*</b></span></label>
                  {errors.privacyConsent && <small className="dl-field-error">{errors.privacyConsent}</small>}
                  <label className="dl-checkbox"><input type="checkbox" checked={form.marketingConsent} onChange={e=>update('marketingConsent',e.target.checked)}/><span>Ozzyl Billing-এর ভবিষ্যৎ প্রচারমূলক তথ্য পেতে চাই (সম্পূর্ণ ঐচ্ছিক)।</span></label>
                </div>
                {error && <div className="dl-submit-error" role="alert">{error}</div>}
                <button className="dl-button dl-button-primary dl-submit" type="submit" disabled={busy || !form.name.trim() || !form.phone.trim() || !form.preferredArea.trim() || !form.privacyConsent}>{busy ? 'আবেদন পাঠানো হচ্ছে…' : <>যোগাযোগের অনুরোধ পাঠান <Send size={17}/></>}</button>
                <p className="dl-form-help" role="status" aria-live="polite">{busy ? 'সার্ভারের নিশ্চয়তার জন্য অনুরোধ চলছে…' : 'আবেদন পাঠালেই ডিলার অ্যাকাউন্ট বা অনুমোদন তৈরি হয় না।'}</p>
              </form>
            </>}
          </section>
        </div>
      </div>
    </main>
    <DealerSiteFooter/>
  </div>;
}
