import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  BI_KNOWN_ANCHOR_ENDPOINT_OR_MODULE,
  BI_METRIC_DICTIONARY,
  assertBiMetricDictionaryCoverage,
  assertBiMetricDictionaryUnique,
  getBiMetricDefinition,
  getBiMetricDefinitionByEndpointOrModule,
  listBiMetricDefinitions
} from '../shared/bi-metric-dictionary.js';

test('BI metric dictionary exposes canonical read-only anchors', () => {
  assert.ok(BI_METRIC_DICTIONARY.length >= 9);
  assert.equal(getBiMetricDefinition('sales.issued_posted_total')?.sourceClass, 'operational');
  assert.equal(getBiMetricDefinition('gl.posted_journal_projection')?.sourceClass, 'posted_gl');
  assert.equal(getBiMetricDefinition('cashflow.recorded_collection_refund_net')?.unknownNotZero, true);
});

test('BI metric dictionary ids are unique and owner/shop scoped', () => {
  assert.doesNotThrow(() => assertBiMetricDictionaryUnique());
  for (const metric of listBiMetricDefinitions()) {
    assert.equal(metric.ownerOnly, true);
    assert.equal(metric.shopScoped, true);
    assert.equal(metric.unknownNotZero, true);
    assert.match(metric.endpointOrModule, /\/api\/shops\/|^src\//);
  }
});

test('BI metric dictionary blocks duplicate ids', () => {
  assert.throws(() => assertBiMetricDictionaryUnique(['a', 'a']), /BI_METRIC_DICTIONARY_DUPLICATE:a/);
});

test('BI metric dictionary maps known endpoint/module ids to definitions', () => {
  assert.equal(
    getBiMetricDefinitionByEndpointOrModule('/api/shops/:shopId/reports')?.id,
    'sales.issued_posted_total'
  );
  assert.equal(
    getBiMetricDefinitionByEndpointOrModule('src/report-cashflow.ts')?.id,
    'cashflow.recorded_collection_refund_net'
  );
  assert.equal(
    getBiMetricDefinitionByEndpointOrModule('/api/shops/:shopId/reports/events.csv')?.id,
    'reports.events_csv'
  );
  assert.equal(
    getBiMetricDefinitionByEndpointOrModule('/api/shops/:shopId/retail/analytics/insights')?.id,
    'analytics.retail_margin_verified'
  );
  assert.equal(
    getBiMetricDefinitionByEndpointOrModule('/api/shops/:shopId/retail/product-intelligence')?.id,
    'intelligence.product'
  );
  assert.equal(
    getBiMetricDefinitionByEndpointOrModule('/api/shops/:shopId/customers/intelligence')?.id,
    'intelligence.customer'
  );
  assert.equal(
    getBiMetricDefinitionByEndpointOrModule('src/branch/g16-reports.ts')?.id,
    'g16.branch_finance_summary'
  );
  assert.equal(
    getBiMetricDefinitionByEndpointOrModule('src/retail/gl-journal-report.ts')?.id,
    'gl.posted_journal_projection'
  );
  assert.equal(getBiMetricDefinitionByEndpointOrModule('src/does-not-exist.ts'), undefined);
});

test('BI metric dictionary validates coverage for key existing anchors', () => {
  assert.deepEqual(Object.keys(BI_KNOWN_ANCHOR_ENDPOINT_OR_MODULE).sort(), [
    'ap-aging',
    'ar-aging',
    'customer-intelligence',
    'g16-finance',
    'gl-journal-report',
    'product-intelligence',
    'report-cashflow',
    'report-event-export',
    'reports',
    'retail-analytics',
    'supplier-ledger'
  ]);

  assert.doesNotThrow(() => assertBiMetricDictionaryCoverage());

  // every anchor resolves to a dictionary entry with a matching endpoint/module id
  for (const [anchor, endpointOrModule] of Object.entries(BI_KNOWN_ANCHOR_ENDPOINT_OR_MODULE)) {
    const metric = getBiMetricDefinitionByEndpointOrModule(endpointOrModule);
    assert.ok(metric, `missing metric for anchor ${anchor}`);
    assert.equal(metric.endpointOrModule, endpointOrModule);
  }
});

test('BI metric dictionary coverage fails closed for missing anchor mapping', () => {
  const broken = {
    ...BI_KNOWN_ANCHOR_ENDPOINT_OR_MODULE,
    reports: '/api/shops/:shopId/reports/missing'
  };

  assert.throws(
    () => assertBiMetricDictionaryCoverage(Object.keys(broken) as (keyof typeof BI_KNOWN_ANCHOR_ENDPOINT_OR_MODULE)[], broken),
    /BI_METRIC_DICTIONARY_MISSING_ANCHOR:reports:\/api\/shops\/:shopId\/reports\/missing/
  );

  // Canonical helper still passes (no mutation of source contract).
  assert.doesNotThrow(() => assertBiMetricDictionaryCoverage());
});
