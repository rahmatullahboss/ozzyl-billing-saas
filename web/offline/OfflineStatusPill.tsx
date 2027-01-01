import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { OfflineSyncEngine } from './offline-sync-client.js';
import { createDefaultOfflineStorageAdapter } from './offline-storage-adapter.js';

export interface OfflineStatusPillProps {
  shopId: string;
  lang?: 'bn' | 'en';
  onOpenSettings: () => void;
}

export function OfflineStatusPill({ shopId, lang = 'bn', onOpenSettings }: OfflineStatusPillProps) {
  const bn = lang === 'bn';
  const engine = useMemo(() => new OfflineSyncEngine(shopId, createDefaultOfflineStorageAdapter()), [shopId]);
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const refreshAndAutoSync = useCallback(
    async (triggerPush: boolean) => {
      try {
        await engine.init();
        const currentPending = await engine.getPendingOutboxCount();
        setPendingCount(currentPending);

        if (triggerPush && typeof navigator !== 'undefined' && navigator.onLine) {
          const lease = await engine.checkLeaseHealth();
          if (lease.registered && currentPending > 0) {
            setSyncing(true);
            try {
              await engine.syncPendingOutbox();
              await engine.pullDelta();
              setPendingCount(await engine.getPendingOutboxCount());
            } finally {
              setSyncing(false);
            }
          }
        }
      } catch {
        // Silent background check; detailed errors are surfaced in OfflineSyncPanel
      }
    },
    [engine],
  );

  useEffect(() => {
    void refreshAndAutoSync(false);
    const handleOnline = () => {
      setOnline(true);
      void refreshAndAutoSync(true);
    };
    const handleOffline = () => {
      setOnline(false);
      void refreshAndAutoSync(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshAndAutoSync]);

  const label = syncing
    ? bn
      ? 'সিঙ্ক হচ্ছে…'
      : 'Syncing…'
    : !online
      ? bn
        ? `অফলাইন${pendingCount > 0 ? ` · ${pendingCount}` : ''}`
        : `Offline${pendingCount > 0 ? ` · ${pendingCount}` : ''}`
      : pendingCount > 0
        ? bn
          ? `পেন্ডিং সিঙ্ক: ${pendingCount}`
          : `Pending Sync: ${pendingCount}`
        : bn
          ? 'অনলাইন'
          : 'Online';

  const bg = !online ? '#fef3c7' : pendingCount > 0 ? '#e0f2fe' : '#dcfce7';
  const color = !online ? '#92400e' : pendingCount > 0 ? '#075985' : '#166534';
  const dot = !online ? '#d97706' : pendingCount > 0 ? '#0284c7' : '#16a34a';

  return (
    <button
      type="button"
      onClick={onOpenSettings}
      title={bn ? 'অফলাইন POS সিঙ্ক সেটিংস খুলুন' : 'Open Offline POS Sync settings'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '4px 10px',
        borderRadius: '999px',
        border: '1px solid transparent',
        background: bg,
        color,
        fontSize: '0.78rem',
        fontWeight: 600,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: '8px',
          height: '8px',
          borderRadius: '999px',
          background: dot,
          display: 'inline-block',
        }}
      />
      <span>{label}</span>
    </button>
  );
}
