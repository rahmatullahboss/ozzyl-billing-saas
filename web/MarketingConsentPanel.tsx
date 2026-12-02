import React, {useCallback, useEffect, useState} from 'react';
import {
  MARKETING_CHANNELS, MARKETING_NOTICE_VERSION, MARKETING_PURPOSES,
  marketingNotice,
  type MarketingChannel, type MarketingPurpose, type MarketingConsentView
} from '../shared/marketing-consent-contract.js';
import './MarketingConsentPanel.css';
import {useLanguage,type TranslationKey} from './i18n.js';

export type MarketingConsentPanelResponse = Readonly<{
  purpose: MarketingPurpose;
  consents: Readonly<Partial<Record<MarketingChannel, MarketingConsentView>> &
    Pick<Record<MarketingChannel, MarketingConsentView>, 'SMS' | 'EMAIL'>>;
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

const off = (): Record<MarketingChannel, boolean> => ({SMS: false, EMAIL: false, WHATSAPP: false});
const sourceKey = (source: MarketingConsentView['lastSource']): TranslationKey =>
  source === 'OWNER_RECORDED_AFFIRMATION' ? 'consent.sourceOwner' :
  source === 'VERIFIED_CUSTOMER_ACTION' ? 'consent.sourceVerified' : 'consent.sourceNone';
function statusKey(view: MarketingConsentView): TranslationKey {
  switch (view.status) {
    case 'OPTED_IN': return 'consent.statusActive';
    case 'REVOKED': return view.lastDecision === 'UNSUBSCRIBE' ?
      'consent.statusUnsub' : 'consent.statusRevoked';
    case 'ARCHIVED': return 'consent.statusArchived';
    case 'INTEGRITY_BLOCKED': return 'consent.statusBlocked';
    default: return 'consent.statusNone';
  }
}
function readableDate(value: string | null, language: 'bn' | 'en'): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString(language === 'bn' ? 'bn-BD' : 'en-BD', {timeZone: 'Asia/Dhaka'}) : '—';
}

export function MarketingConsentPanel({
  shopId, customerId, owner, transport
}: MarketingConsentPanelProps) {
  const {t,language}=useLanguage();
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
              response.consents.EMAIL.purpose !== purpose ||
              MARKETING_CHANNELS.some(channel => {
                const consent = response.consents[channel];
                return consent !== undefined &&
                  (consent.channel !== channel || consent.purpose !== purpose);
              }))
            throw new Error(t('consent.mismatch'));
          setData(response);
        }
      }).catch(err => { if (!abort.signal.aborted) setError((err as Error).message); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [shopId, customerId, purpose, owner, transport, revision, language]);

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
        throw new Error(t('consent.resultMismatch'));
      setAgreements(off());
      setMessage(t(decision === 'REVOKE' ? 'consent.revSaved' : 'consent.optSaved'));
      refresh();
    } catch (err) {
      setAgreements(off()); // never retain an affirmative checkbox after an error
      setError((err as Error).message || t('consent.saveFailed'));
    } finally { setBusy(false); }
  }
  const availableChannels = data
    ? MARKETING_CHANNELS.filter(channel => data.consents[channel] !== undefined)
    : [];
  if (!owner) return null;
  return <section className="mc-panel" aria-label={t('consent.panel')}>
    <div className="mc-header">
      <div><h2>{t('consent.title')}</h2>
        <p>{t('consent.intro')}</p></div>
      <button type="button" className="secondary" disabled={busy || loading} onClick={refresh}>
        {t('common.refresh')}</button>
    </div>
    <label className="mc-purpose">{t('consent.purpose')}
      <select value={purpose} disabled={busy} onChange={e => {
        setPurpose(e.target.value as MarketingPurpose); setAgreements(off()); setMessage('');
      }}>
        {MARKETING_PURPOSES.map(item => <option key={item} value={item}>
          {t(item==='PROMOTIONAL_OFFERS'?'consent.promo':'consent.loyalty')}</option>)}
      </select>
    </label>
    {loading && <p role="status">{t('consent.checking')}</p>}
    {error && <p role="alert" className="mc-error">{error}</p>}
    {message && <p role="status" className="mc-success">{message}</p>}
    <div className="mc-grid">
      {availableChannels.map(channel => {
        const view = data?.consents[channel];
        const notice = marketingNotice(channel, purpose);
        const blocked = !view || view.status === 'INTEGRITY_BLOCKED' || view.status === 'ARCHIVED';
        return <article className="mc-card" key={channel}>
          <h3>{channel==='WHATSAPP'?'WhatsApp Business':t(channel==='SMS'?'consent.channelSMS':'consent.channelEMAIL')}</h3>
          <p className="mc-status" aria-live="polite">{t(view ? statusKey(view) : 'consent.statusOff')}</p>
          <p className="mc-notice">{notice.text}</p>
          <small>{t('consent.officialBangla')}</small>
          <small>{t('consent.notice')}: {notice.version}</small>
          <small>{t('consent.lastSource')}: {t(sourceKey(view?.lastSource ?? null))}</small>
          <small>{t('consent.lastChange')}: {readableDate(view?.lastChangedAt ?? null,language)}</small>
          <label className="mc-check">
            <input type="checkbox" checked={agreements[channel]}
              disabled={busy || loading || blocked || view?.eligible === true}
              onChange={e => setAgreements(current => ({...current, [channel]: e.target.checked}))}/>
            <span>{t('consent.affirmative')}</span>
          </label>
          <div className="mc-actions">
            <button type="button" disabled={busy || loading || blocked ||
              view?.eligible === true || !agreements[channel]}
              onClick={() => void perform(channel, 'OPT_IN')}>{t('consent.optIn')}</button>
            <button type="button" className="secondary"
              disabled={busy || loading || !view || view.status === 'INTEGRITY_BLOCKED'}
              onClick={() => void perform(channel, 'REVOKE')}>{t('consent.revoke')}</button>
          </div>
        </article>;
      })}
    </div>
    <p className="mc-footnote">{t('consent.footnote')}</p>
  </section>;
}
