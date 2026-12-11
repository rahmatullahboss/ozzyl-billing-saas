# OPS-01 / A12 — Android readiness check (read-only)

- Date: 2026-12-11
- Agent: A12 (Retail Ops/Android readiness)
- Base: `origin/main` @ `3c10b793` (worktree branch created from origin/main)
- Branch: `a12-ops-android-readiness-20261211`
- Scope: bounded ops/readiness slice only (no business writer changes, no prod deploy, no destructive commands)

## What was added

New read-only script: `scripts/ops-android-readiness-check.mjs`

Purpose:
- verifies expected mobile/web shared paths exist for the Capacitor Android + web shared codebase
- checks: `capacitor.config.ts` (file), `web` source dir, `android` project dir, `android/app` dir, `dist/web` web build dir (also reads declared `webDir` from capacitor config, read-only)
- prints PASS/FAIL JSON to stdout
- no mutation (read-only fs.statSync/readFileSync only)
- exit code 0 on PASS, 1 on FAIL (script ran successfully in both cases; JSON status is the readiness signal)

## Targeted local QA (read-only)

Commands run:

```bash
node --check scripts/ops-android-readiness-check.mjs
node scripts/ops-android-readiness-check.mjs
```

Syntax check result: `SYNTAX_OK` (exit 0)

Readiness check output (captured):

```json
{
  "status": "FAIL",
  "scope": "ops-android-readiness-check",
  "readOnly": true,
  "repoRoot": "/tmp/opencode/a12-ops-20261211",
  "declaredWebDir": "dist/web",
  "summary": {
    "total": 5,
    "passed": 4,
    "failed": 1
  },
  "checks": [
    {
      "label": "capacitor_config",
      "path": "capacitor.config.ts",
      "expectedType": "file",
      "exists": true,
      "isFile": true,
      "isDirectory": false,
      "pass": true,
      "problems": []
    },
    {
      "label": "web_source_dir",
      "path": "web",
      "expectedType": "dir",
      "exists": true,
      "isFile": false,
      "isDirectory": true,
      "pass": true,
      "problems": []
    },
    {
      "label": "android_project_dir",
      "path": "android",
      "expectedType": "dir",
      "exists": true,
      "isFile": false,
      "isDirectory": true,
      "pass": true,
      "problems": []
    },
    {
      "label": "android_app_dir",
      "path": "android/app",
      "expectedType": "dir",
      "exists": true,
      "isFile": false,
      "isDirectory": true,
      "pass": true,
      "problems": []
    },
    {
      "label": "web_build_dir",
      "path": "dist/web",
      "expectedType": "dir",
      "exists": false,
      "isFile": false,
      "isDirectory": false,
      "pass": false,
      "problems": [
        "missing"
      ]
    }
  ]
}
```

Command exit code: `1` (FAIL because `dist/web` build dir is missing in this clean worktree; no build was run).

## Interpretation (factual)

- PASS: capacitor config, web source dir, android project dir, android/app dir exist as expected.
- FAIL: `dist/web` (declared Capacitor `webDir`) is missing. This is expected in a clean worktree without a web build artifact; the check correctly reports the missing build output.
- The script itself executed and produced valid PASS/FAIL JSON (readiness signal is truthful).

## Self-check / reproduction

```bash
node --check scripts/ops-android-readiness-check.mjs   # syntax
node scripts/ops-android-readiness-check.mjs            # read-only readiness JSON
```

## Files changed

- `scripts/ops-android-readiness-check.mjs` (new)
- `docs/erp-evidence/OPS-01/A12-android-readiness-check-20261211.md` (new, this evidence)

## Constraints respected

- No business writer changes
- No prod deploy
- No destructive commands
- No `/data/pos/ozzyl-billing-stock-main-final`
- No hosted CI
- No fake evidence (FAIL reported where path is missing)

## Blockers / next

- `dist/web` is absent in a clean worktree; a real readiness PASS requires a successful web build (`npm run build` / mobile sync flow) producing `dist/web`. Not run here (would be a build/mutation of artifacts; outside this minimal read-only check slice).
- For full Android release readiness, follow `docs/mobile/WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md` (mobile:android:release:preflight/qa flows are separate, environment-dependent).
