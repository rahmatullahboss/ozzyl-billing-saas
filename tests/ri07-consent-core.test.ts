import test from 'node:test';
import assert from 'node:assert/strict';
import {
  type MarketingConsentCommand, type MarketingScope, marketingNotice,
  MARKETING_NOTICE_VERSION, MarketingConsentError
} from '../shared/marketing-consent-contract.js';
import {evaluateMarketingConsent, isMarketingConsentEligible} from '../shared/marketing-consent-policy.js';
import {commandMarketingConsent, readMarketingConsent} from '../src/marketing-consent-core.js';
import {
  TestOnlyConsentRepository, scopeA, shopB, customerB, actorA, actorB,
  customerA, fakePhone, uuid
} from './ri07-fixture.js';

function opt(scope: MarketingScope, seq: number, revision: string | null = null): MarketingConsentCommand {
  return {scope, commandId: uuid(seq), decision: 'OPT_IN',
    affirmative: true, expectedRevision: revision, noticeVersion: MARKETING_NOTICE_VERSION};
}
function revoke(scope: MarketingScope, seq: number): MarketingConsentCommand {
  return {scope, commandId: uuid(seq), decision: 'REVOKE'};
}
async function rejectsCode(work: Promise<unknown>, code: string) {
  await assert.rejects(work, (error: unknown) =>
    error instanceof MarketingConsentError && error.code === code);
}

test('RI07 new customer defaults OFF, even when imported customer phone exists', async () => {
  const repo = new TestOnlyConsentRepository();
  const view = await readMarketingConsent(repo, scopeA, actorA);
  assert.equal(view.eligible, false);
  assert.equal(view.status, 'UNKNOWN');
  assert.equal(view.revision, null);
  assert.equal(fakePhone.length, 11);
  assert.equal(JSON.stringify(view).includes(fakePhone), false);
  assert.equal(repo.size(scopeA), 0);
});

test('RI07 opt-in must be affirmative and use exact notice/version and expected revision', async () => {
  const repo = new TestOnlyConsentRepository();
  await rejectsCode(commandMarketingConsent(repo, {
    ...opt(scopeA, 1), affirmative: false
  }, actorA), 'EXPLICIT_OPT_IN_REQUIRED');
  await rejectsCode(commandMarketingConsent(repo, {
    ...opt(scopeA, 1), noticeVersion: 'untrusted-version'
  }, actorA), 'EXPLICIT_OPT_IN_REQUIRED');
  await rejectsCode(commandMarketingConsent(repo, {
    scope: scopeA, commandId: uuid(3), decision: 'OPT_IN', affirmative: true,
    noticeVersion: MARKETING_NOTICE_VERSION
  }, actorA), 'EXPLICIT_OPT_IN_REQUIRED');
  assert.equal(repo.size(scopeA), 0);
});

test('RI07 purpose and channel are distinct exact scopes', async () => {
  const repo = new TestOnlyConsentRepository();
  const sms = await commandMarketingConsent(repo, opt(scopeA, 11), actorA);
  assert.equal(sms.eligible, true);
  const email = {...scopeA, channel: 'EMAIL' as const};
  const loyalty = {...scopeA, purpose: 'LOYALTY_OFFERS' as const};
  assert.equal((await readMarketingConsent(repo, email, actorA)).eligible, false);
  assert.equal((await readMarketingConsent(repo, loyalty, actorA)).eligible, false);
  assert.equal(isMarketingConsentEligible({
    scope: scopeA, customerActive: true, complete: true,
    events: [...repo.events.get([scopeA.shopId, scopeA.customerId,
      scopeA.channel, scopeA.purpose].join('/'))!]
  }, email), false);
  assert.equal(marketingNotice('SMS', 'PROMOTIONAL_OFFERS').text
    .includes('প্রচারমূলক'), true);
});

test('RI07 revocation immediately wins; old idempotency replay and stale fresh opt-in remain OFF', async () => {
  const repo = new TestOnlyConsentRepository();
  const first = opt(scopeA, 20);
  const on = await commandMarketingConsent(repo, first, actorA);
  assert.equal(on.eligible, true);
  const off = await commandMarketingConsent(repo, revoke(scopeA, 21), actorA);
  assert.equal(off.status, 'REVOKED');
  assert.equal(off.revision, '2');
  assert.equal((await commandMarketingConsent(repo, first, actorA)).eligible, false);
  await rejectsCode(commandMarketingConsent(repo, opt(scopeA, 22, '1'), actorA),
    'CONSENT_STALE_REVISION');
  assert.equal(repo.size(scopeA), 2);
  assert.equal((await readMarketingConsent(repo, scopeA, actorA)).eligible, false);
  // A fresh affirmative action after a *new* current-revision read may opt in again.
  assert.equal((await commandMarketingConsent(repo, opt(scopeA, 23, '2'), actorA)).eligible, true);
});

test('RI07 archived customers are always ineligible even with an old affirmative event', async () => {
  const repo = new TestOnlyConsentRepository();
  await commandMarketingConsent(repo, opt(scopeA, 30), actorA);
  repo.setCustomerActive(scopeA, false);
  assert.equal((await readMarketingConsent(repo, scopeA, actorA)).status, 'ARCHIVED');
  await rejectsCode(commandMarketingConsent(repo, opt(scopeA, 31, '1'), actorA),
    'CONSENT_CUSTOMER_ARCHIVED');
});

test('RI07 cross-shop same phone never shares consent or grant', async () => {
  const repo = new TestOnlyConsentRepository();
  await commandMarketingConsent(repo, opt(scopeA, 40), actorA);
  const other: MarketingScope = {...scopeA, shopId: shopB, customerId: customerB};
  assert.equal((await readMarketingConsent(repo, other, actorB)).eligible, false);
  await rejectsCode(readMarketingConsent(repo, other, actorA), 'FORBIDDEN');
  assert.equal(JSON.stringify(await readMarketingConsent(repo, scopeA, actorA))
    .includes(fakePhone), false);
  assert.notEqual(customerA, customerB);
});

test('RI07 records immutable actor, notice and source; direct actor needs verified evidence', async () => {
  const repo = new TestOnlyConsentRepository();
  await commandMarketingConsent(repo, opt(scopeA, 51), actorA);
  const events = [...repo.events.values()][0];
  assert.equal(events[0].actor.id, actorA.id);
  assert.equal(events[0].actor.kind, 'SHOP_OWNER');
  assert.equal(events[0].source, 'OWNER_RECORDED_AFFIRMATION');
  assert.equal(events[0].noticeText, marketingNotice('SMS', 'PROMOTIONAL_OFFERS').text);
  await commandMarketingConsent(repo, revoke(scopeA, 52),
    {kind: 'VERIFIED_CUSTOMER', id: customerA, verificationRef: 'proof-' + customerA});
  const last = [...repo.events.values()][0][1];
  assert.equal(last.actor.kind, 'VERIFIED_CUSTOMER');
  assert.equal(last.source, 'VERIFIED_CUSTOMER_ACTION');
  await rejectsCode(commandMarketingConsent(repo, revoke(scopeA, 53),
    {kind: 'VERIFIED_CUSTOMER', id: customerA, verificationRef: ''}), 'CONSENT_ACTOR_DENIED');
});

test('RI07 verified customer unsubscribe wins over old grant and cannot be forged by Owner', async () => {
  const repo = new TestOnlyConsentRepository();
  await commandMarketingConsent(repo, opt(scopeA, 55), actorA);
  const unsubscribe: MarketingConsentCommand = {
    scope: scopeA, commandId: uuid(56), decision: 'UNSUBSCRIBE'
  };
  await rejectsCode(commandMarketingConsent(repo, unsubscribe, actorA),
    'UNSUBSCRIBE_REQUIRES_VERIFIED_CUSTOMER');
  const direct = {kind: 'VERIFIED_CUSTOMER' as const, id: customerA,
    verificationRef: 'proof-' + customerA};
  const gone = await commandMarketingConsent(repo, unsubscribe, direct);
  assert.equal(gone.eligible, false);
  assert.equal(gone.lastDecision, 'UNSUBSCRIBE');
  assert.equal((await commandMarketingConsent(repo, opt(scopeA, 55), actorA)).eligible, false);
  assert.equal(repo.size(scopeA), 2);
});

test('RI07 concurrent/replayed identical opt-in and revocation are deterministic idempotent', async () => {
  const repo = new TestOnlyConsentRepository();
  const grant = opt(scopeA, 61);
  const both = await Promise.all([
    commandMarketingConsent(repo, grant, actorA),
    commandMarketingConsent(repo, grant, actorA)
  ]);
  assert.equal(both[0].eligible, true);
  assert.equal(both[1].eligible, true);
  assert.equal(repo.size(scopeA), 1);
  const stop = revoke(scopeA, 62);
  const revoked = await Promise.all([
    commandMarketingConsent(repo, stop, actorA),
    commandMarketingConsent(repo, stop, actorA)
  ]);
  assert.ok(revoked.every(v => v.eligible === false));
  assert.equal(repo.size(scopeA), 2);
  await rejectsCode(commandMarketingConsent(repo, {...grant, decision: 'REVOKE'}, actorA),
    'CONSENT_IDEMPOTENCY_CONFLICT');
});

test('RI07 parallel fresh opt-in CAS cannot append competing conflicting grants', async () => {
  const repo = new TestOnlyConsentRepository();
  const results = await Promise.allSettled([
    commandMarketingConsent(repo, opt(scopeA, 71), actorA),
    commandMarketingConsent(repo, opt(scopeA, 72), actorA)
  ]);
  assert.equal(results.filter(v => v.status === 'fulfilled').length, 1);
  assert.equal(repo.size(scopeA), 1);
});

test('RI07 incomplete, corrupt, out-of-order or cross-scope histories fail closed', async () => {
  const repo = new TestOnlyConsentRepository();
  await commandMarketingConsent(repo, opt(scopeA, 81), actorA);
  const base = [...repo.events.values()][0][0];
  const timeline = {scope: scopeA, customerActive: true, complete: true, events: [base]};
  assert.equal(evaluateMarketingConsent(timeline).eligible, true);
  assert.equal(evaluateMarketingConsent({...timeline, complete: false}).eligible, false);
  assert.equal(evaluateMarketingConsent({...timeline,
    events: [{...base, revision: '2'}]}).status, 'INTEGRITY_BLOCKED');
  assert.equal(evaluateMarketingConsent({...timeline,
    events: [{...base, shopId: shopB}]}).eligible, false);
  assert.equal(evaluateMarketingConsent({...timeline,
    events: [base, {...base, eventId: uuid(199), revision: '2'}]}).eligible, false);
});

test('RI07 response excludes email, phone, customer name, proof tokens and any outbound gateway', async () => {
  const repo = new TestOnlyConsentRepository();
  const direct = {kind: 'VERIFIED_CUSTOMER' as const, id: customerA,
    verificationRef: 'proof-' + customerA};
  const view = await commandMarketingConsent(repo, opt(scopeA, 91), direct);
  const response = JSON.stringify({consent: view});
  assert.equal(view.eligible, true);
  for (const forbidden of [fakePhone, 'proof-', 'emailAddress', 'recipient', 'address']) {
    assert.equal(response.includes(forbidden), false, forbidden);
  }
});
