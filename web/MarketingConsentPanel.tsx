import React, {useCallback, useEffect, useState} from 'react';
import {
  MARKETING_CHANNELS, MARKETING_NOTICE_VERSION, MARKETING_PURPOSES,
  MARKETING_PURPOSE_LABEL, MARKETING_CHANNEL_LABEL, marketingNotice,
  type MarketingChannel, type MarketingPurpose, type MarketingConsentView
} from '../shared/marketing-consent-contract.js';
import './MarketingConsentPanel.css';

export type MarketingConsentPanelResponse = Readonly<{
  purpose: MarketingPurpose;
  consents: Readonly<Record<MarketingChannel, MarketingConsentView>>;
}>;
export type MarketingConsentPanelCommand =
  | Readonly<{decision: 'OPT_IN'; channel: MarketingChannel; purpose: MarketingPurpose;
      commandId: string; affirmative: true; expectedRevision: string | null;
      noticeVersion: typeof MARKETING_NOTICE_VERSION}>
  | Readonly<{decision: 'REVOKE'; channel: MarketingChannel; purpose: MarketingPurpose;
      commandId: string}>;

/** Injected by A00 after schema/route wiring; component cannot send messages. */
export interface MarketingConsentTransport {
  load(shopId: string, customerId: string, purpose: MarketingPurpose,
    signal?: AbortSignal): Promise<MarketingConsentPanelResponse>;
  command(shopId: string, customerId: string,
    body: MarketingConsentPanelCommand): Promise<{consent: MarketingConsentView}>;
}
export type MarketingConsentPanelProps = Readonly<{
  shopId: string;
  customerId: string;
  owner: boolean;
  transport: MarketingConsentTransport;
}>;

const off = (): Record<MarketingChannel, boolean> => ({SMS: false, EMAIL: false});
const sourceLabel = (source: MarketingConsentView['lastSource']) =>
  source === 'OWNER_RECORDED_AFFIRMATION' ? 'মালিক কর্তৃক নথিভুক্ত' :
  source === 'VERIFIED_CUSTOMER_ACTION' ? 'যাচাইকৃত গ্রাহকের সরাসরি সম্মতি' : 'কোনো উৎস নেই';
function statusLabel(view: MarketingConsentView): string {
  switch (view.status) {
    case 'OPTED_IN': return 'সম্মতি সক্রিয়';
    case 'REVOKED': return view.lastDecision === 'UNSUBSCRIBE' ?
      'গ্রাহক আনসাবস্ক্রাইব করেছেন' : 'সম্মতি প্রত্যাহার করা হয়েছে';
    case 'ARCHIVED': return 'গ্রাহক নিষ্ক্রিয় — প্রচার নিষিদ্ধ';
    case 'INTEGRITY_BLOCKED': return 'রেকর্ড যাচাই করা যাচ্ছে না — প্রচার নিষিদ্ধ';
    default: return 'কোনো সম্মতি নেই — প্রচার নিষিদ্ধ';
  }
}
function readableDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString('bn-BD', {timeZone: 'Asia/Dhaka'}) : '—';
}

export function MarketingConsentPanel({
  shopId, customerId, owner, transport
}: MarketingConsentPanelProps) {
  const [purpose, setPurpose] = useState<MarketingPurpose>('PROMOTIONAL_OFFERS');
  const [agreements, setAgreements] = useState(off);
  const [data, setData] = useState<MarketingConsentPanelResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);

  const refresh = useCallback(() => {
    setRevision(value => value + 1);
    setAgreements(off());
  }, []);
  useEffect(() => {
    if (!owner) { setData(null); return; }
    const abort = new AbortController();
    setLoading(true); setData(null); setError(''); setAgreements(off());
    void transport.load(shopId, customerId, purpose, abort.signal)
      .then(response => {
        if (!abort.signal.aborted) {
          if (response.purpose !== purpose ||
              response.consents.SMS.channel !== 'SMS' ||
              response.consents.EMAIL.channel !== 'EMAIL' ||
              response.consents.SMS.purpose !== purpose ||
              response.consents.EMAIL.purpose !== purpose)
            throw new Error('সম্মতির তথ্য মেলেনি');
          setData(response);
        }
      }).catch(err => { if (!abort.signal.aborted) setError((err as Error).message); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [shopId, customerId, purpose, owner, transport, revision]);

  async function perform(channel: MarketingChannel, decision: 'OPT_IN' | 'REVOKE') {
    const view = data?.consents[channel];
    if (!owner || !view || busy || loading) return;
    if (decision === 'OPT_IN' &&
        (!agreements[channel] || view.eligible || view.status === 'ARCHIVED' ||
         view.status === 'INTEGRITY_BLOCKED')) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const commandId = crypto.randomUUID();
      const body: MarketingConsentPanelCommand = decision === 'OPT_IN'
        ? {decision, channel, purpose, commandId, affirmative: true,
            expectedRevision: view.revision, noticeVersion: MARKETING_NOTICE_VERSION}
        : {decision, channel, purpose, commandId};
      const result = await transport.command(shopId, customerId, body);
      if (result.consent.channel !== channel || result.consent.purpose !== purpose)
        throw new Error('সম্মতির ফলাফল মেলেনি');
      setAgreements(off());
      setMessage(decision === 'REVOKE' ? 'সম্মতি প্রত্যাহারের অনুরোধ নথিভুক্ত হয়েছে' :
        'স্পষ্ট সম্মতি নথিভুক্ত হয়েছে');
      refresh();
    } catch (err) {
      setAgreements(off()); // never retain an affirmative checkbox after an error
      setError((err as Error).message || 'সম্মতি সংরক্ষণ করা যায়নি');
    } finally { setBusy(false); }
  }
  if (!owner) return null;
  return <section className="mc-panel" aria-label="গ্রাহকের বিপণন সম্মতি">
    <div className="mc-header">
      <div><h2>বিপণন বার্তার সম্মতি</h2>
        <p>মোবাইল নম্বর, ইমেইল বা কেনাকাটা নিজে থেকে অনুমতি নয়। নতুন সম্মতি সবসময় বন্ধ থাকে।</p></div>
      <button type="button" className="secondary" disabled={busy || loading} onClick={refresh}>
        রিফ্রেশ</button>
    </div>
    <label className="mc-purpose">কোন উদ্দেশ্যে বার্তা
      <select value={purpose} disabled={busy} onChange={e => {
        setPurpose(e.target.value as MarketingPurpose); setAgreements(off()); setMessage('');
      }}>
        {MARKETING_PURPOSES.map(item => <option key={item} value={item}>
          {MARKETING_PURPOSE_LABEL[item]}</option>)}
      </select>
    </label>
    {loading && <p role="status">সম্মতির তথ্য যাচাই হচ্ছে…</p>}
    {error && <p role="alert" className="mc-error">{error}</p>}
    {message && <p role="status" className="mc-success">{message}</p>}
    <div className="mc-grid">
      {MARKETING_CHANNELS.map(channel => {
        const view = data?.consents[channel];
        const notice = marketingNotice(channel, purpose);
        const blocked = !view || view.status === 'INTEGRITY_BLOCKED' || view.status === 'ARCHIVED';
        return <article className="mc-card" key={channel}>
          <h3>{MARKETING_CHANNEL_LABEL[channel]}</h3>
          <p className="mc-status" aria-live="polite">{view ? statusLabel(view) : 'সম্মতি বন্ধ'}</p>
          <p className="mc-notice">{notice.text}</p>
          <small>নোটিশ: {notice.version}</small>
          <small>সর্বশেষ উৎস: {sourceLabel(view?.lastSource ?? null)}</small>
          <small>সর্বশেষ পরিবর্তন: {readableDate(view?.lastChangedAt ?? null)}</small>
          <label className="mc-check">
            <input type="checkbox" checked={agreements[channel]}
              disabled={busy || loading || blocked || view?.eligible === true}
              onChange={e => setAgreements(current => ({...current, [channel]: e.target.checked}))}/>
            <span>গ্রাহককে এই নোটিশ দেখিয়ে তাঁর স্পষ্ট সম্মতি পেয়েছি</span>
          </label>
          <div className="mc-actions">
            <button type="button" disabled={busy || loading || blocked ||
              view?.eligible === true || !agreements[channel]}
              onClick={() => void perform(channel, 'OPT_IN')}>সম্মতি নথিভুক্ত</button>
            <button type="button" className="secondary"
              disabled={busy || loading || !view || view.status === 'INTEGRITY_BLOCKED'}
              onClick={() => void perform(channel, 'REVOKE')}>সম্মতি প্রত্যাহার</button>
          </div>
        </article>;
      })}
    </div>
    <p className="mc-footnote">এই প্যানেল থেকে কোনো এসএমএস বা ইমেইল পাঠানো হয় না। গ্রাহকের তথ্য বা নম্বর তালিকা এক্সপোর্ট করা হয় না।</p>
  </section>;
}
