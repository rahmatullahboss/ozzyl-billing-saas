import React, { useEffect, useState } from 'react';
import { CalendarDays, FileClock, RefreshCw, ShieldCheck } from 'lucide-react';
import type { AuditEventView, AuditPage } from '../../src/retail/audit-repository.js';
import './audit-viewer.css';

export type AuditViewerProps = { shopId: string; visible?: boolean };
type Options = { actors: Array<{ id: string; name: string }>; actions: string[] };
type Filters = { from: string; to: string; actorId: string; action: string };
const localDate = (d: Date) => new Date(d.getTime() + 6 * 3600_000).toISOString().slice(0, 10);
const today = localDate(new Date());
const thirtyDaysAgo = localDate(new Date(Date.now() - 29 * 86400_000));
const initialFilters = (): Filters => ({ from: thirtyDaysAgo, to: today, actorId: '', action: '' });
const formatDate = (raw: string) => new Date(raw).toLocaleString('bn-BD', {
  timeZone: 'Asia/Dhaka', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
});

const actionLabels: Record<string, string> = {
  BILL_POSTED: 'বিল তৈরি', BILL_VOIDED: 'বিল বাতিল',
  STOCK_TRACKING_CHANGED: 'স্টক ট্র্যাকিং', LABEL_PREFERENCES_CHANGED: 'লেবেল সেটিংস'
};
const friendlyAction = (action: string) => actionLabels[action] ?? action.replace(/_/g, ' ');

export function AuditViewer({ shopId, visible = true }: AuditViewerProps) {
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
      if (!response.ok) throw new Error(response.status === 403 ? 'এই পৃষ্ঠার অনুমতি নেই' : 'ফিল্টার আনা যায়নি');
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
      if (response.status === 401) throw new Error('লগইন করুন');
      if (response.status === 403) throw new Error('এই অডিট দেখার অনুমতি নেই');
      if (!response.ok) throw new Error('অডিট তথ্য আনা যায়নি');
      return response.json() as Promise<AuditPage>;
    }).then(setData).catch(error => {
      if (!controller.signal.aborted) { setData(null); setError(error instanceof Error ? error.message : 'সমস্যা হয়েছে'); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [shopId, visible, filters, page, limit, reload]);

  if (!visible) return null;

  const apply = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draft.from > draft.to) { setError('শুরুর তারিখ শেষের তারিখের পরে হতে পারে না'); return; }
    setError(''); setPage(1); setFilters({ ...draft });
  };
  return <section className="oz-audit" aria-labelledby="oz-audit-title">
    <header className="oz-audit-header">
      <div>
        <span className="oz-audit-eyebrow"><ShieldCheck size={16} aria-hidden="true"/> শুধু দোকানের মালিক</span>
        <h1 id="oz-audit-title"><FileClock size={25} aria-hidden="true"/> কার্যক্রমের অডিট</h1>
        <p>দোকানে কে, কখন, কী পরিবর্তন করেছেন তার নিরাপদ ইতিহাস।</p>
      </div>
      <button type="button" className="oz-audit-refresh" onClick={() => setReload(x => x + 1)} disabled={loading}>
        <RefreshCw size={16} aria-hidden="true"/> রিফ্রেশ
      </button>
    </header>

    <form className="oz-audit-filters" onSubmit={apply} aria-label="অডিট ফিল্টার">
      <label><span><CalendarDays size={14} aria-hidden="true"/> শুরু</span>
        <input type="date" value={draft.from} max={draft.to} onChange={e => setDraft(x => ({ ...x, from: e.target.value }))} required/>
      </label>
      <label><span>শেষ</span>
        <input type="date" value={draft.to} min={draft.from} onChange={e => setDraft(x => ({ ...x, to: e.target.value }))} required/>
      </label>
      <label><span>সদস্য</span>
        <select value={draft.actorId} onChange={e => setDraft(x => ({ ...x, actorId: e.target.value }))}>
          <option value="">সকল সদস্য</option>
          {options.actors.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      <label><span>কার্যক্রম</span>
        <select value={draft.action} onChange={e => setDraft(x => ({ ...x, action: e.target.value }))}>
          <option value="">সব কার্যক্রম</option>
          {options.actions.map(a => <option key={a} value={a}>{friendlyAction(a)}</option>)}
        </select>
      </label>
      <button type="submit">ফিল্টার প্রয়োগ</button>
    </form>

    <div className="oz-audit-toolbar">
      <span role="status" aria-live="polite">{loading ? 'তথ্য আনা হচ্ছে…' : error ? error : `মোট ${data?.total ?? 0}টি ঘটনা`}</span>
      <label>প্রতি পৃষ্ঠা
        <select value={limit} onChange={e => { setLimit(Number(e.target.value)); setPage(1); }}>
          <option value={10}>১০</option><option value={25}>২৫</option>
          <option value={50}>৫০</option><option value={100}>১০০</option>
        </select>
      </label>
    </div>

    {error ? <p className="oz-audit-error" role="alert">{error}</p> : null}
    <div className="oz-audit-scroll">
      <table>
        <caption className="sr-only">দোকানের অডিট কার্যক্রমের তালিকা</caption>
        <thead><tr><th scope="col">সময়</th><th scope="col">সদস্য</th><th scope="col">কার্যক্রম</th><th scope="col">রেকর্ড</th><th scope="col">কারণ ও পরিবর্তন</th><th scope="col">আইপি</th></tr></thead>
        <tbody>
          {(data?.events ?? []).map((event: AuditEventView) => <tr key={event.id}>
            <td data-label="সময়"><time dateTime={event.createdAt}>{formatDate(event.createdAt)}</time></td>
            <td data-label="সদস্য">{event.actor.name}</td>
            <td data-label="কার্যক্রম"><span className="oz-audit-action">{friendlyAction(event.action)}</span></td>
            <td data-label="রেকর্ড"><code title={event.targetId ?? ''}>{event.targetId ?? '—'}</code></td>
            <td data-label="কারণ ও পরিবর্তন"><strong>{event.summary}</strong>{event.reason && <p>{event.reason}</p>}</td>
            <td data-label="আইপি"><span className="oz-audit-ip">{event.ipAddress ?? '—'}</span></td>
          </tr>)}
          {!loading && !error && (data?.events.length ?? 0) === 0 && <tr><td colSpan={6} className="oz-audit-empty">এই ফিল্টারে কোনো কার্যক্রম নেই।</td></tr>}
        </tbody>
      </table>
    </div>
    <footer className="oz-audit-pagination" aria-label="পৃষ্ঠা পরিবর্তন">
      <span>পৃষ্ঠা {page} / {Math.max(1, Math.ceil((data?.total ?? 0) / limit))}</span>
      <div>
        <button type="button" disabled={loading || page <= 1} onClick={() => setPage(p => p - 1)}>আগের</button>
        <button type="button" disabled={loading || !data?.hasNext} onClick={() => setPage(p => p + 1)}>পরের</button>
      </div>
    </footer>
  </section>;
}
