import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  crmLeadSchema,
  crmLeadStatusValues,
  parseCrmLead,
  safeParseCrmLead,
} from '../src/crm/lead-schema.js';

const shopId = '11111111-1111-4111-8111-111111111111';
const leadId = '22222222-2222-4222-8222-222222222222';
const customerId = '33333333-3333-4333-8333-333333333333';

const base = {
  leadId,
  shopId,
  name: 'Rahim Uddin',
  phone: '01724567893',
  source: 'walk_in',
  status: 'new' as const,
};

test('CRM lead: accepts valid minimal payload and normalizes phone/name', () => {
  const parsed = parseCrmLead({ ...base, name: '  Rahim Uddin  ', phone: ' 01724-567893 ' });
  assert.equal(parsed.name, 'Rahim Uddin');
  assert.equal(parsed.phone, '+8801724567893');
  assert.equal(parsed.status, 'new');
  assert.equal(parsed.customerId, undefined);
  assert.equal(parsed.nextFollowUpAt, undefined);
  assert.equal(parsed.note, undefined);
});

test('CRM lead: accepts full payload with optional fields', () => {
  const parsed = crmLeadSchema.parse({
    ...base,
    customerId,
    status: 'contacted',
    nextFollowUpAt: '2026-12-15T09:30:00+06:00',
    note: ' Wants wholesale price list ',
  });
  assert.equal(parsed.customerId, customerId);
  assert.equal(parsed.nextFollowUpAt, '2026-12-15T09:30:00+06:00');
  assert.equal(parsed.note, 'Wants wholesale price list');
});

test('CRM lead: status enum is strict', () => {
  assert.deepEqual([...crmLeadStatusValues], ['new', 'contacted', 'qualified', 'won', 'lost']);
  for (const status of crmLeadStatusValues) {
    assert.equal(safeParseCrmLead({ ...base, status }).success, true, status);
  }
  for (const bad of ['NEW', 'pending', '', 'lost ', 'unknown']) {
    assert.equal(safeParseCrmLead({ ...base, status: bad }).success, false, String(bad));
  }
});

test('CRM lead: required IDs and phone are strictly validated', () => {
  assert.equal(safeParseCrmLead({ ...base, leadId: 'not-a-uuid' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, shopId: '' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, customerId: 'bad' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, phone: '01234567890' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, phone: '+8801012345678' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, phone: '12345' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, name: '' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, name: '   ' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, source: '' }).success, false);
});

test('CRM lead: nextFollowUpAt must be ISO datetime when provided', () => {
  assert.equal(safeParseCrmLead({ ...base, nextFollowUpAt: '2026-12-15T09:30:00Z' }).success, true);
  assert.equal(safeParseCrmLead({ ...base, nextFollowUpAt: '2026-12-15T09:30:00.123Z' }).success, true);
  assert.equal(safeParseCrmLead({ ...base, nextFollowUpAt: '2026-12-15T09:30:00+06:00' }).success, true);
  for (const bad of ['2026-12-15', '2026-12-15 09:30:00', 'tomorrow', '2026-12-15T09:30:00', '1700000000', '']) {
    assert.equal(safeParseCrmLead({ ...base, nextFollowUpAt: bad }).success, false, String(bad));
  }
});

test('CRM lead: rejects unknown keys and invalid note', () => {
  assert.equal(safeParseCrmLead({ ...base, extra: 'nope' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, note: '' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, note: '   ' }).success, false);
  assert.equal(safeParseCrmLead({ ...base, note: 'x'.repeat(1001) }).success, false);
  assert.equal(safeParseCrmLead({ ...base, note: 'ok' }).success, true);
});

test('CRM lead: source is bounded and trimmed', () => {
  assert.equal(safeParseCrmLead({ ...base, source: '  facebook  ' }).data?.source, 'facebook');
  assert.equal(safeParseCrmLead({ ...base, source: 'x'.repeat(61) }).success, false);
  assert.equal(safeParseCrmLead({ ...base, source: 'x'.repeat(60) }).success, true);
});
