import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {
  analyzeOverlaps,inspectGitRefs,classify,CRITICAL_PATHS,PINNED_BASE
} from '../scripts/a00-crossmodule-overlap-gate.mjs';

test('shared critical writer touched by both agents remains release-HOLD',()=>{
  const s=analyzeOverlaps(PINNED_BASE,
    ['src/app.ts','web/main.tsx','docs/one.md'],
    ['web/main.tsx','src/app.ts','docs/two.md']);
  assert.equal(s.status,'HOLD_SHARED_CANONICAL_WRITERS');
  assert.equal(s.counts.shared,2);
  assert.equal(s.counts.critical,2);
  assert.equal(s.certified,false);
  assert.equal(s.mutation,'NONE');
});

test('independent and noncritical touches do not claim production GO',()=>{
  const s=analyzeOverlaps(PINNED_BASE,['src/foo.ts'],['docs/bar.md']);
  assert.equal(s.counts.critical,0);
  assert.equal(s.status,'SHARED_FILES_REQUIRE_INDEPENDENT_REVIEW');
  assert.equal(s.certified,false);
});

test('risk classification distinguishes canonical writers from browser and migrations',()=>{
  assert.equal(classify('src/order-delivery-routes.ts'),'CANONICAL_FINANCE_STOCK');
  assert.equal(classify('src/migration-manifest.ts'),'SCHEMA_AND_CHECKSUM');
  assert.equal(classify('web/BillingWorkspace.tsx'),'CLIENT_UI_ANDROID');
  assert.equal(classify('tests/a00-055-release-readiness.test.mjs'),'QA_RUNNER');
  assert.ok(CRITICAL_PATHS.has('src/order-delivery-repository.ts'));
});

test('actual Git refs reveal shared canonical API/UI risk before combining source',()=>{
  const result=inspectGitRefs();
  assert.equal(result.refs.base,PINNED_BASE);
  assert.ok(result.counts.nonElectronics>200);
  assert.ok(result.counts.electronics>100);
  assert.ok(result.counts.shared>=20);
  assert.ok(result.counts.critical>=10);
  assert.ok(result.critical.includes('src/migration-manifest.ts'));
  assert.ok(result.critical.includes('src/app.ts'));
  assert.ok(result.critical.includes('web/BillingWorkspace.tsx'));
  assert.ok(result.critical.includes('src/order-delivery-repository.ts'));
});

test('strict overlap gate fails closed; does not silently pass unsafe source combination',()=>{
  const r=spawnSync(process.execPath,[
    join(process.cwd(),'scripts/a00-crossmodule-overlap-gate.mjs'),'--strict'
  ],{encoding:'utf8',timeout:10000});
  assert.equal(r.status,2,'conflicting canonical owners are a release blocker');
  const report=JSON.parse(r.stdout);
  assert.equal(report.status,'HOLD_SHARED_CANONICAL_WRITERS');
  assert.equal(report.certified,false);
});
