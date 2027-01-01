import React, { useCallback, useEffect, useState } from 'react';
import {
  desktopBridge,
  isTauriDesktopRuntime,
  type DesktopUpdateStatus,
} from './tauri-bridge.js';

export interface DesktopUpdateButtonProps {
  lang?: 'bn' | 'en';
}

export function DesktopUpdateButton({ lang = 'bn' }: DesktopUpdateButtonProps) {
  const bn = lang === 'bn';
  const [isDesktop] = useState(() => isTauriDesktopRuntime());
  const [currentVersion, setCurrentVersion] = useState<string>('');
  const [update, setUpdate] = useState<DesktopUpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const checkNow = useCallback(async () => {
    if (!isDesktop) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }
    setChecking(true);
    setErrorMsg(null);
    try {
      const res = await desktopBridge.checkForUpdate();
      setCurrentVersion(res.currentVersion);
      setUpdate(res);
    } catch {
      // Silent on background/offline check; user can retry when online
    } finally {
      setChecking(false);
    }
  }, [isDesktop]);

  useEffect(() => {
    if (!isDesktop) return;
    void desktopBridge
      .getAppVersion()
      .then(v => setCurrentVersion(v))
      .catch(() => undefined);
    void checkNow();

    // Periodic check every 30 minutes while online
    const timer = window.setInterval(() => {
      void checkNow();
    }, 30 * 60 * 1000);
    const onOnline = () => void checkNow();
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [isDesktop, checkNow]);

  const handleInstall = useCallback(async () => {
    if (!isDesktop || installing) return;
    setInstalling(true);
    setErrorMsg(null);
    try {
      await desktopBridge.installUpdate();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed');
      setInstalling(false);
    }
  }, [isDesktop, installing]);

  if (!isDesktop) return null;

  const hasUpdate = Boolean(update?.available && update.version);

  if (installing) {
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '4px 10px',
          borderRadius: '999px',
          background: '#dbeafe',
          color: '#1e40af',
          fontSize: '0.78rem',
          fontWeight: 600,
          whiteSpace: 'nowrap',
        }}
      >
        {bn ? 'আপডেট ইনস্টল হচ্ছে…' : 'Installing update…'}
      </span>
    );
  }

  if (hasUpdate) {
    return (
      <button
        type="button"
        onClick={() => void handleInstall()}
        title={
          errorMsg ??
          (bn
            ? `নতুন ভার্সন v${update?.version} পাওয়া গেছে — ক্লিক করে এখনই আপডেট করুন (ডেটা অটো-ব্যাকআপ হবে)`
            : `Version v${update?.version} available — click to install with automatic local DB backup`)
        }
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '4px 11px',
          borderRadius: '999px',
          border: '1px solid #059669',
          background: '#059669',
          color: '#ffffff',
          fontSize: '0.78rem',
          fontWeight: 700,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        <span>↓</span>
        <span>
          {bn
            ? `আপডেট করুন (v${update?.version})`
            : `Update Now (v${update?.version})`}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void checkNow()}
      disabled={checking}
      title={
        errorMsg ??
        (bn
          ? 'সফটওয়্যারের নতুন আপডেট আছে কিনা চেক করুন'
          : 'Check for Ozzyl POS desktop updates')
      }
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '5px',
        padding: '4px 10px',
        borderRadius: '999px',
        border: '1px solid #cbd5e1',
        background: '#f8fafc',
        color: '#334155',
        fontSize: '0.76rem',
        fontWeight: 600,
        cursor: checking ? 'wait' : 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      <span>
        {checking
          ? bn
            ? 'চেক হচ্ছে…'
            : 'Checking…'
          : bn
            ? `${currentVersion ? `v${currentVersion} · ` : ''}আপডেট চেক`
            : `${currentVersion ? `v${currentVersion} · ` : ''}Check Updates`}
      </span>
    </button>
  );
}
