#!/usr/bin/env node
/**
 * Read-only readiness check for Ozzyl web/mobile (Capacitor Android) shared paths.
 * No mutation. Prints PASS/FAIL JSON to stdout.
 *
 * Usage:
 *   node scripts/ops-android-readiness-check.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

function statSafe(targetPath) {
  try {
    const st = fs.statSync(targetPath);
    return {
      exists: true,
      isFile: st.isFile(),
      isDirectory: st.isDirectory(),
    };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, isFile: false, isDirectory: false };
    }
    return { exists: false, isFile: false, isDirectory: false, error: String(err.message || err) };
  }
}

function checkPath(label, relPath, expectedType) {
  const absPath = path.resolve(repoRoot, relPath);
  const st = statSafe(absPath);
  const typeOk =
    expectedType === 'file' ? st.isFile :
    expectedType === 'dir' ? st.isDirectory :
    st.exists;
  const pass = st.exists && typeOk;
  const problems = [];
  if (!st.exists) problems.push('missing');
  else if (!typeOk) problems.push(`expected_${expectedType}`);
  if (st.error) problems.push('stat_error');
  return {
    label,
    path: relPath,
    expectedType,
    exists: st.exists,
    isFile: st.isFile,
    isDirectory: st.isDirectory,
    pass,
    problems,
  };
}

// Read capacitor config to confirm declared webDir (read-only, best-effort).
function readDeclaredWebDir() {
  const configPath = path.resolve(repoRoot, 'capacitor.config.ts');
  try {
    const src = fs.readFileSync(configPath, 'utf8');
    const m = src.match(/webDir\s*:\s*['"]([^'"]+)['"]/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

const declaredWebDir = readDeclaredWebDir();

const checks = [
  checkPath('capacitor_config', 'capacitor.config.ts', 'file'),
  checkPath('web_source_dir', 'web', 'dir'),
  checkPath('android_project_dir', 'android', 'dir'),
  checkPath('android_app_dir', 'android/app', 'dir'),
  checkPath('web_build_dir', 'dist/web', 'dir'),
];

// If capacitor config declares a webDir different from dist/web, also check it.
if (declaredWebDir && declaredWebDir !== 'dist/web') {
  checks.push(checkPath('declared_web_build_dir', declaredWebDir, 'dir'));
}

const failed = checks.filter((c) => !c.pass);
const passed = checks.filter((c) => c.pass);
const result = {
  status: failed.length === 0 ? 'PASS' : 'FAIL',
  scope: 'ops-android-readiness-check',
  readOnly: true,
  repoRoot,
  declaredWebDir,
  summary: {
    total: checks.length,
    passed: passed.length,
    failed: failed.length,
  },
  checks,
};

process.stdout.write(JSON.stringify(result, null, 2) + '\n');
process.exit(failed.length === 0 ? 0 : 1);
