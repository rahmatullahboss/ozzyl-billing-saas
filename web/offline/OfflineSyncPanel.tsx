import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { OfflineSyncEngine, type OfflineLeaseHealth } from './offline-sync-client.js';
import { createDefaultOfflineStorageAdapter } from './offline-storage-adapter.js';
import { desktopBridge, isTauriDesktopRuntime, type DesktopPrinterInfo } from './tauri-bridge.js';
import './offline-sync-panel.css';

interface ConflictItem {
  id: string;
  localReceiptNo: string;
  commandType: string;
  conflictType: string;
  details: Record<string, unknown>;
  resolutionStatus: string;
  createdAt: string;
}

export interface OfflineSyncPanelProps {
  shopId: string;
  isOwner: boolean;
  lang?: 'bn' | 'en';
}

export function OfflineSyncPanel({ shopId, isOwner, lang = 'bn' }: OfflineSyncPanelProps) {
  const bn = lang === 'bn';
  const engine = useMemo(() => new OfflineSyncEngine(shopId, createDefaultOfflineStorageAdapter()), [shopId]);
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [lease, setLease] = useState<OfflineLeaseHealth>({ registered: false, valid: false, reason: 'NOT_REGISTERED' });
  const [pendingCount, setPendingCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<ConflictItem[]>([]);
  const [printers, setPrinters] = useState<DesktopPrinterInfo[]>([]);
  const desktop = isTauriDesktopRuntime();

  const refreshState = useCallback(async () => {
    await engine.init();
    setLease(await engine.checkLeaseHealth());
    setPendingCount(await engine.getPendingOutboxCount());
    if (desktop) {
      try {
        setPrinters(await desktopBridge.listPrinters());
      } catch {
        // Printer discovery is optional
      }
    }
    if (isOwner && (typeof navigator === 'undefined' || navigator.onLine)) {
      try {
        const res = await fetch(`/api/shops/${encodeURIComponent(shopId)}/offline-sync/conflicts`, {
          credentials: 'include',
        });
        if (res.ok) {
          const data = (await res.json()) as { conflicts: ConflictItem[] };
          setConflicts(data.conflicts);
        }
      } catch {
        // Offline
      }
    }
  }, [desktop, engine, isOwner, shopId]);

  useEffect(() => {
    void refreshState();
    const onOnline = () => {
      setOnline(true);
      void refreshState();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshState]);

  const handleRegisterAndSync = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const label = desktop ? 'Windows Counter PC' : 'Browser POS';
      await engine.registerDevice(label);
      const pull = await engine.pullDelta();
      const push = await engine.syncPendingOutbox();
      await refreshState();
      setStatusMsg(
        bn
          ? `সিঙ্ক সম্পন্ন: ${pull.productsSynced} পণ্য, ${pull.customersSynced} গ্রাহক আপডেট; ${push.confirmed} বিল কনফার্মড।`
          : `Synced: ${pull.productsSynced} products, ${pull.customersSynced} customers; ${push.confirmed} bills confirmed.`,
      );
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Sync failed');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConflict = async (conflictId: string, resolutionStatus: 'ACKNOWLEDGED' | 'ADJUSTED') => {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/shops/${encodeURIComponent(shopId)}/offline-sync/conflicts/${encodeURIComponent(conflictId)}/resolve`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ resolutionStatus }),
        },
      );
      if (res.ok) await refreshState();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="off01-sync-panel" aria-label={bn ? 'অফলাইন সিঙ্ক স্ট্যাটাস' : 'Offline Sync Status'}>
      <header className="off01-sync-header">
        <div>
          <h3>{bn ? 'অনলাইন / অফলাইন সিঙ্ক (৭-দিন লিজ)' : 'Online / Offline Sync (7-Day Lease)'}</h3>
          <p className="off01-meta">
            <span className={online ? 'off01-badge ok' : 'off01-badge warn'}>
              {online ? (bn ? 'অনলাইন' : 'Online') : (bn ? 'অফলাইন মোড' : 'Offline Mode')}
            </span>
            {lease.valid && lease.sequencePrefix && (
              <span>
                {' · '}
                {lease.sequencePrefix} ({bn ? `বাকি ${lease.remainingHours ?? 0} ঘণ্টা` : `${lease.remainingHours ?? 0}h left`})
              </span>
            )}
            {' · '}
            {bn ? `পেন্ডিং বিল: ${pendingCount}` : `Pending bills: ${pendingCount}`}
          </p>
        </div>
        <button type="button" disabled={busy || !online} onClick={() => void handleRegisterAndSync()}>
          {busy ? (bn ? 'সিঙ্ক হচ্ছে...' : 'Syncing...') : (bn ? 'এখনই সিঙ্ক করুন' : 'Sync Now')}
        </button>
      </header>

      {statusMsg && <p className="off01-status">{statusMsg}</p>}

      {desktop && (
        <div className="off01-desktop-hw">
          <strong>{bn ? 'Windows Desktop হার্ডওয়্যার (Tauri v2):' : 'Windows Desktop Hardware (Tauri v2):'}</strong>{' '}
          <span>
            {printers.length > 0
              ? printers.map(p => `${p.name}${p.isDefault ? ' ★' : ''}`).join(', ')
              : (bn ? 'কোনো প্রিন্টার পাওয়া যায়নি' : 'No printers detected')}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void desktopBridge.openCashDrawer().then(() => setStatusMsg(bn ? 'ক্যাশ ড্রয়ার সিগন্যাল পাঠানো হয়েছে' : 'Cash drawer signal sent'))}
          >
            {bn ? 'ক্যাশ ড্রয়ার খুলুন' : 'Open Cash Drawer'}
          </button>
        </div>
      )}

      {isOwner && conflicts.length > 0 && (
        <div className="off01-conflicts">
          <h4>{bn ? `অফলাইন কনফ্লিক্ট রিভিউ (${conflicts.length})` : `Offline Conflict Review (${conflicts.length})`}</h4>
          <ul>
            {conflicts.map(c => (
              <li key={c.id}>
                <span>
                  <strong>{c.localReceiptNo}</strong> ({c.commandType}) — {c.conflictType}
                </span>
                <div className="off01-conflict-actions">
                  <button type="button" disabled={busy} onClick={() => void handleResolveConflict(c.id, 'ACKNOWLEDGED')}>
                    {bn ? 'স্বীকার করুন' : 'Acknowledge'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => void handleResolveConflict(c.id, 'ADJUSTED')}>
                    {bn ? 'সমন্বয় সম্পন্ন' : 'Adjusted'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
