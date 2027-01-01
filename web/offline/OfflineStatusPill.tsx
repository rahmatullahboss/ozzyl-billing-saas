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
  const [lockedReason, setLockedReason] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const refreshAndAutoSync = useCallback(
    async (verifyOnline: boolean) => {
      try {
        await engine.init();
        const currentPending = await engine.getPendingOutboxCount();
        setPendingCount(currentPending);
        const getLockLabel = (reason?: string) =>
          reason === 'SUBSCRIPTION_EXPIRED' ||
          reason === 'DEVICE_REVOKED' ||
          reason === 'LEASE_EXPIRED' ||
          reason === 'CLOCK_ROLLBACK_DETECTED'
            ? reason
            : null;

        let lease = await engine.checkLeaseHealth();
        setLockedReason(getLockLabel(lease.reason));

        if (verifyOnline && typeof navigator !== 'undefined' && navigator.onLine && lease.registered) {
          setSyncing(true);
          try {
            // If 7-day lease expired while offline, auto-renew first when reconnected (requires active subscription).
            if (lease.reason === 'LEASE_EXPIRED') {
              await engine.registerDevice('Ozzyl POS Terminal');
            }
            if (currentPending > 0) {
              await engine.syncPendingOutbox();
            }
            // Always verify live subscription & device status with the server when online.
            await engine.pullDelta();
          } catch {
            // Pull/push/register failure may have locked local lease on 403 SUBSCRIPTION_EXPIRED
          } finally {
            lease = await engine.checkLeaseHealth();
            setLockedReason(getLockLabel(lease.reason));
            setPendingCount(await engine.getPendingOutboxCount());
            setSyncing(false);
          }
        }
      } catch {
        // Silent background check; detailed errors are surfaced in OfflineSyncPanel
      }
    },
    [engine],
  );

  useEffect(() => {
    void refreshAndAutoSync(true);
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

  const label =
    lockedReason === 'SUBSCRIPTION_EXPIRED'
      ? bn
        ? 'সাবস্ক্রিপশন বন্ধ'
        : 'Subscription Expired'
      : lockedReason === 'DEVICE_REVOKED'
        ? bn
          ? 'ডিভাইস ব্লকড'
          : 'Device Revoked'
        : lockedReason === 'LEASE_EXPIRED'
          ? bn
            ? 'লিজ মেয়াদোত্তীর্ণ'
            : 'Lease Expired'
          : lockedReason === 'CLOCK_ROLLBACK_DETECTED'
            ? bn
              ? 'ঘড়ি ত্রুটি'
              : 'Clock Error'
            : syncing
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

  const bg = lockedReason ? '#fee2e2' : !online ? '#fef3c7' : pendingCount > 0 ? '#e0f2fe' : '#dcfce7';
  const color = lockedReason ? '#991b1b' : !online ? '#92400e' : pendingCount > 0 ? '#075985' : '#166534';
  const dot = lockedReason ? '#dc2626' : !online ? '#d97706' : pendingCount > 0 ? '#0284c7' : '#16a34a';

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
