import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { desktopBridge, isTauriDesktopRuntime } from '../web/offline/tauri-bridge.js';

test('Desktop Auto-Updater config: tauri.conf.json, Cargo.toml, package.json, and capabilities are aligned and signed', () => {
  const tauriConf = JSON.parse(
    readFileSync(new URL('../desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
  ) as {
    version: string;
    bundle: { createUpdaterArtifacts?: boolean; targets: string[] };
    plugins?: {
      updater?: {
        active?: boolean;
        pubkey?: string;
        endpoints?: string[];
      };
    };
  };
  const desktopPkg = JSON.parse(
    readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8'),
  ) as { version: string };
  const cargoToml = readFileSync(
    new URL('../desktop/src-tauri/Cargo.toml', import.meta.url),
    'utf8',
  );
  const caps = JSON.parse(
    readFileSync(new URL('../desktop/src-tauri/capabilities/default.json', import.meta.url), 'utf8'),
  ) as { permissions: string[] };

  // Version parity across all 3 desktop manifests
  assert.equal(tauriConf.version, desktopPkg.version);
  assert.match(cargoToml, new RegExp(`version\\s*=\\s*"${tauriConf.version.replace(/\./g, '\\.')}"`));

  // Updater plugin & tray-icon enabled
  assert.equal(tauriConf.bundle.createUpdaterArtifacts, true);
  assert.equal(tauriConf.plugins?.updater?.active, true);
  assert.ok(
    tauriConf.plugins?.updater?.pubkey && tauriConf.plugins.updater.pubkey.length > 40,
    'Ed25519 minisign public key must be configured',
  );
  assert.deepEqual(tauriConf.plugins?.updater?.endpoints, [
    'https://github.com/rahmatullahboss/ozzyl-billing-saas/releases/latest/download/latest.json',
  ]);
  assert.match(cargoToml, /features\s*=\s*\["tray-icon"\]/);
  assert.match(cargoToml, /tauri-plugin-updater\s*=\s*"2"/);
  assert.match(cargoToml, /tauri-plugin-process\s*=\s*"2"/);

  // Least-privilege capabilities include updater + process + event
  assert.ok(caps.permissions.includes('updater:default'));
  assert.ok(caps.permissions.includes('process:default'));
  assert.ok(caps.permissions.includes('core:event:default'));
});

test('Desktop Auto-Updater bridge: checks version, detects update, backs up SQLite, and installs via Tauri IPC', async () => {
  // Outside Tauri desktop runtime -> safely unavailable
  assert.equal(isTauriDesktopRuntime(), false);
  await assert.rejects(() => desktopBridge.checkForUpdate(), /TAURI_RUNTIME_UNAVAILABLE/);

  // Simulate Tauri v2 desktop runtime IPC
  const invoked: string[] = [];
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  (globalThis as unknown as { window: unknown }).window = {
    __TAURI_INTERNALS__: {
      invoke: async (cmd: string) => {
        invoked.push(cmd);
        if (cmd === 'off01_get_app_version') return '0.2.0';
        if (cmd === 'off01_check_update') {
          return {
            available: true,
            currentVersion: '0.2.0',
            version: '0.3.0',
            notes: 'Security & speed update',
            pubDate: '2027-01-10T10:00:00Z',
          };
        }
        if (cmd === 'off01_install_update') {
          return {
            installed: true,
            version: '0.3.0',
            backupPath: 'C:\\Users\\Shop\\AppData\\Local\\com.ozzyl.billing.pos\\backups\\ozzyl_pos_offline.db',
          };
        }
        throw new Error(`Unexpected command: ${cmd}`);
      },
    },
  };

  try {
    assert.equal(isTauriDesktopRuntime(), true);
    const ver = await desktopBridge.getAppVersion();
    assert.equal(ver, '0.2.0');

    const status = await desktopBridge.checkForUpdate();
    assert.equal(status.available, true);
    assert.equal(status.version, '0.3.0');

    const installed = await desktopBridge.installUpdate();
    assert.equal(installed.installed, true);
    assert.equal(installed.version, '0.3.0');
    assert.ok(installed.backupPath?.includes('ozzyl_pos_offline.db'));
    assert.deepEqual(invoked, [
      'off01_get_app_version',
      'off01_check_update',
      'off01_install_update',
    ]);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window: unknown }).window = prevWindow;
    }
  }
});
