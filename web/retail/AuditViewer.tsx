import React, { useEffect, useState } from 'react';
import { CalendarDays, FileClock, RefreshCw, ShieldCheck } from 'lucide-react';
import type { AuditEventView, AuditPage } from '../../src/retail/audit-repository.js';
import './audit-viewer.css';
import {useLanguage,getStoredLanguage,translate} from '../i18n.js';

export type AuditViewerProps = { shopId: string; visible?: boolean };
type Options = { actors: Array<{ id: string; name: string }>; actions: string[] };
type Filters = { from: string; to: string; actorId: string; action: string };
const localDate = (d: Date) => new Date(d.getTime() + 6 * 3600_000).toISOString().slice(0, 10);
const today = localDate(new Date());
const thirtyDaysAgo = localDate(new Date(Date.now() - 29 * 86400_000));
const initialFilters = (): Filters => ({ from: thirtyDaysAgo, to: today, actorId: '', action: '' });
const formatDate = (raw: string) => new Date(raw).toLocaleString(getStoredLanguage()==='bn'?'bn-BD':'en-BD', {
  timeZone: 'Asia/Dhaka', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
});

const actionKeys = {BILL_POSTED:'audit.billPosted',BILL_VOIDED:'audit.billVoided',STOCK_TRACKING_CHANGED:'audit.stockChanged',LABEL_PREFERENCES_CHANGED:'audit.labelChanged'} as const;
const friendlyAction = (action: string) => action in actionKeys ? translate(actionKeys[action as keyof typeof actionKeys],getStoredLanguage()) : action.replace(/_/g,' ');

export function AuditViewer({ shopId, visible = true }: AuditViewerProps) {
  const {t,number}=useLanguage();
  const [draft, setDraft] = useState<Filters>(initialFilters);
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [options, setOptions] = useState<Options>({ actors: [], actions: [] });
  const [data, setData] = useState<AuditPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!visible || !shopId) return;
    const controller = new AbortController();
    setOptions({ actors: [], actions: [] });
    fetch('/api/shops/' + encodeURIComponent(shopId) + '/audit-events/filters', {
      credentials: 'same-origin', signal: controller.signal
    }).then(async response => {
      if (!response.ok) throw new Error(response.status === 403 ? t('audit.denied') : t('audit.filterFailed'));
      return response.json() as Promise<Options>;
    }).then(setOptions).catch(() => {
      if (!controller.signal.aborted) setOptions({ actors: [], actions: [] });
    });
    return () => controller.abort();
  }, [shopId, visible]);

  useEffect(() => {
    if (!visible || !shopId) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ from: filters.from, to: filters.to, page: String(page), limit: String(limit) });
    if (filters.actorId) params.set('actorId', filters.actorId);
    if (filters.action) params.set('action', filters.action);
    setLoading(true); setError('');
    fetch('/api/shops/' + encodeURIComponent(shopId) + '/audit-events?' + params, {
      credentials: 'same-origin', signal: controller.signal
    }).then(async response => {
      if (response.status === 401) throw new Error(t('audit.login'));
      if (response.status === 403) throw new Error(t('audit.denied'));
      if (!response.ok) throw new Error(t('audit.fetchFailed'));
      return response.json() as Promise<AuditPage>;
    }).then(setData).catch(error => {
      if (!controller.signal.aborted) { setData(null); setError(error instanceof Error ? error.message : t('audit.unknown')); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [shopId, visible, filters, page, limit, reload]);

  if (!visible) return null;

  const apply = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draft.from > draft.to) { setError(t('audit.invalidDate')); return; }
    setError(''); setPage(1); setFilters({ ...draft });
  };
  return <section className="oz-audit" aria-labelledby="oz-audit-title">
    <header className="oz-audit-header">
      <div>
        <span className="oz-audit-eyebrow"><ShieldCheck size={16} aria-hidden="true"/> {t('audit.owner')}</span>
        <h1 id="oz-audit-title"><FileClock size={25} aria-hidden="true"/> {t('audit.title')}</h1>
        <p>{t('audit.desc')}</p>
      </div>
      <button type="button" className="oz-audit-refresh" onClick={() => setReload(x => x + 1)} disabled={loading}>
        <RefreshCw size={16} aria-hidden="true"/> {t('common.refresh')}
      </button>
    </header>

    <form className="oz-audit-filters" onSubmit={apply} aria-label={t('audit.filters')}>
      <label><span><CalendarDays size={14} aria-hidden="true"/> {t('audit.from')}</span>
        <input type="date" value={draft.from} max={draft.to} onChange={e => setDraft(x => ({ ...x, from: e.target.value }))} required/>
      </label>
      <label><span>{t('audit.to')}</span>
        <input type="date" value={draft.to} min={draft.from} onChange={e => setDraft(x => ({ ...x, to: e.target.value }))} required/>
      </label>
      <label><span>{t('audit.actor')}</span>
        <select value={draft.actorId} onChange={e => setDraft(x => ({ ...x, actorId: e.target.value }))}>
          <option value="">{t('audit.allActors')}</option>
          {options.actors.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      <label><span>{t('audit.action')}</span>
        <select value={draft.action} onChange={e => setDraft(x => ({ ...x, action: e.target.value }))}>
          <option value="">{t('audit.allActions')}</option>
          {options.actions.map(a => <option key={a} value={a}>{friendlyAction(a)}</option>)}
        </select>
      </label>
      <button type="submit">{t('audit.apply')}</button>
    </form>

    <div className="oz-audit-toolbar">
      <span role="status" aria-live="polite">{loading ? t('audit.loading') : error ? error : t('audit.total')+' '+number(data?.total??0)+' '+t('audit.events')}</span>
      <label>{t('audit.pageSize')}
        <select value={limit} onChange={e => { setLimit(Number(e.target.value)); setPage(1); }}>
          <option value={10}>{number(10)}</option><option value={25}>{number(25)}</option>
          <option value={50}>{number(50)}</option><option value={100}>{number(100)}</option>
        </select>
      </label>
    </div>

    {error ? <p className="oz-audit-error" role="alert">{error}</p> : null}
    <div className="oz-audit-scroll">
      <table>
        <caption className="sr-only">{t('audit.list')}</caption>
        <thead><tr><th scope="col">{t('audit.time')}</th><th scope="col">{t('audit.actor')}</th><th scope="col">{t('audit.action')}</th><th scope="col">{t('audit.record')}</th><th scope="col">{t('audit.changes')}</th><th scope="col">{t('audit.ip')}</th></tr></thead>
        <tbody>
          {(data?.events ?? []).map((event: AuditEventView) => <tr key={event.id}>
            <td data-label={t('audit.time')}><time dateTime={event.createdAt}>{formatDate(event.createdAt)}</time></td>
            <td data-label={t('audit.actor')}>{event.actor.name}</td>
            <td data-label={t('audit.action')}><span className="oz-audit-action">{friendlyAction(event.action)}</span></td>
            <td data-label={t('audit.record')}><code title={event.targetId ?? ''}>{event.targetId ?? '—'}</code></td>
            <td data-label={t('audit.changes')}><strong>{event.summary}</strong>{event.reason && <p>{event.reason}</p>}</td>
            <td data-label={t('audit.ip')}><span className="oz-audit-ip">{event.ipAddress ?? '—'}</span></td>
          </tr>)}
          {!loading && !error && (data?.events.length ?? 0) === 0 && <tr><td colSpan={6} className="oz-audit-empty">{t('audit.empty')}</td></tr>}
        </tbody>
      </table>
    </div>
    <footer className="oz-audit-pagination" aria-label={t('audit.pagination')}>
      <span>{t('audit.page')} {number(page)} / {number(Math.max(1,Math.ceil((data?.total??0)/limit)))}</span>
      <div>
        <button type="button" disabled={loading || page <= 1} onClick={() => setPage(p => p - 1)}>{t('audit.prev')}</button>
        <button type="button" disabled={loading || !data?.hasNext} onClick={() => setPage(p => p + 1)}>{t('audit.next')}</button>
      </div>
    </footer>
  </section>;
}
