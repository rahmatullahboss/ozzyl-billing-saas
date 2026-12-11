import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  BI_METRIC_DICTIONARY,
  assertBiMetricDictionaryUnique,
  getBiMetricDefinition,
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
