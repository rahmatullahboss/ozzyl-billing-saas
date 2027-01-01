/**
 * Runtime bridge for the Tauri v2 Windows Desktop shell (`desktop/src-tauri/`).
 * Uses `window.__TAURI_INTERNALS__.invoke` dynamically so standard Web and
 * Capacitor Android builds carry zero Tauri runtime dependencies.
 */

export type OfflineClientPlatform = 'WINDOWS_TAURI' | 'ANDROID_CAPACITOR' | 'WEB_PWA';

interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
    Capacitor?: { isNativePlatform?: () => boolean };
  }
}

export function isTauriDesktopRuntime(): boolean {
  return typeof window !== 'undefined' && typeof window.__TAURI_INTERNALS__?.invoke === 'function';
}

export function detectOfflinePlatform(): OfflineClientPlatform {
  if (isTauriDesktopRuntime()) return 'WINDOWS_TAURI';
  if (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()) {
    return 'ANDROID_CAPACITOR';
  }
  return 'WEB_PWA';
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriDesktopRuntime()) {
    throw new Error(`TAURI_RUNTIME_UNAVAILABLE:${cmd}`);
  }
  return window.__TAURI_INTERNALS__!.invoke<T>(cmd, args);
}

export interface DesktopPrinterInfo {
  name: string;
  isDefault: boolean;
  portName?: string;
}

export interface EscPosPrintRequest {
  printerName?: string;
  networkHost?: string;
  networkPort?: number;
  rawBase64: string;
  openCashDrawer?: boolean;
}

export interface DesktopApiRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  data?: string;
}

export interface DesktopApiResponse {
  status: number;
  data: string;
  headers: Record<string, string>;
}

export interface DesktopUpdateStatus {
  available: boolean;
  currentVersion: string;
  version?: string | null;
  notes?: string | null;
  pubDate?: string | null;
}

export interface DesktopUpdateProgress {
  downloadedBytes: number;
  totalBytes?: number | null;
  percent?: number | null;
}

export interface DesktopUpdateInstallResult {
  installed: boolean;
  version: string;
  backupPath?: string | null;
}

export const desktopBridge = {
  apiRequest: (req: DesktopApiRequest) =>
    tauriInvoke<DesktopApiResponse>('off01_api_request', { request: req }),
  getAppVersion: () => tauriInvoke<string>('off01_get_app_version'),
  checkForUpdate: () => tauriInvoke<DesktopUpdateStatus>('off01_check_update'),
  installUpdate: () => tauriInvoke<DesktopUpdateInstallResult>('off01_install_update'),
  getDeviceFingerprint: () => tauriInvoke<string>('off01_get_device_fingerprint'),
  sqliteExec: (sql: string, params: unknown[] = []) =>
    tauriInvoke<{ rowsAffected: number }>('off01_sqlite_exec', { sql, params }),
  sqliteQuery: <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    tauriInvoke<T[]>('off01_sqlite_query', { sql, params }),
  backupLocalDb: () => tauriInvoke<{ backupPath: string; bytes: number }>('off01_backup_local_db'),
  listPrinters: () => tauriInvoke<DesktopPrinterInfo[]>('off01_list_printers'),
  printEscPosRaw: (req: EscPosPrintRequest) =>
    tauriInvoke<{ ok: boolean; bytesWritten: number }>('off01_print_escpos_raw', { request: req }),
  openCashDrawer: (printerName?: string) =>
    tauriInvoke<{ ok: boolean }>('off01_open_cash_drawer', { printerName: printerName ?? null }),
};
