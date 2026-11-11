import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerMarketingConsentRoutes, type MarketingConsentPrincipal} from '../src/marketing-consent-routes.js';
import {MARKETING_NOTICE_VERSION, MarketingConsentError} from '../shared/marketing-consent-contract.js';
import {
  TestOnlyConsentRepository, scopeA, shopA, shopB, ownerA, uuid, fakePhone
} from './ri07-fixture.js';

function path() {
  return `/api/shops/${scopeA.shopId}/customers/${scopeA.customerId}/marketing-consent`;
}
test('RI07 HTTP 401, cross-shop 403, bad opt-in 422, exact-owner success and no contact PII', async () => {
  const app = Fastify();
  const repo = new TestOnlyConsentRepository();
  let principal: MarketingConsentPrincipal | null = null;
  let csrf = true;
  registerMarketingConsentRoutes(app, {
    repository: repo,
    currentPrincipal: async () => principal,
    assertMutationCsrf: async () => {
      if (!csrf) throw new MarketingConsentError(403, 'CSRF_DENIED', 'অনুরোধ অনুমোদিত নয়');
    }
  });
  try {
    const url = path() + '?purpose=PROMOTIONAL_OFFERS';
    const anonymous = await app.inject({method: 'GET', url});
    assert.equal(anonymous.statusCode, 401);
    principal = {kind: 'OWNER', shopId: shopB, userId: ownerA};
    const wrongShop = await app.inject({method: 'GET', url});
    assert.equal(wrongShop.statusCode, 403);

    principal = {kind: 'OWNER', shopId: shopA, userId: ownerA};
    const unseen = await app.inject({method: 'GET', url});
    assert.equal(unseen.statusCode, 200);
    assert.equal(unseen.json().consents.SMS.eligible, false);
    assert.equal(unseen.json().consents.EMAIL.eligible, false);
    const request = {decision: 'OPT_IN', channel: 'SMS', purpose: 'PROMOTIONAL_OFFERS',
      commandId: uuid(600), expectedRevision: null,
      noticeVersion: MARKETING_NOTICE_VERSION, affirmative: true};
    const invalid = await app.inject({method: 'POST', url: path(), payload: {
      ...request, phone: fakePhone
    }});
    assert.equal(invalid.statusCode, 422);
    assert.equal(repo.size(scopeA), 0);
    const noAffirm = await app.inject({method: 'POST', url: path(), payload: {
      ...request, affirmative: false
    }});
    assert.equal(noAffirm.statusCode, 422);
    csrf = false;
    const denied = await app.inject({method: 'POST', url: path(), payload: request});
    assert.equal(denied.statusCode, 403);
    csrf = true;
    const written = await app.inject({method: 'POST', url: path(), payload: request});
    assert.equal(written.statusCode, 200);
    assert.equal(written.json().consent.eligible, true);
    const state = await app.inject({method: 'GET', url});
    assert.equal(state.json().consents.SMS.eligible, true);
    assert.equal(state.json().consents.EMAIL.eligible, false);
    for (const response of [unseen, written, state]) {
      assert.ok(!response.body.includes(fakePhone));
      assert.ok(!response.body.includes('proof-'));
    }
    const stopped = await app.inject({method: 'POST', url: path(), payload: {
      decision: 'REVOKE', channel: 'SMS', purpose: 'PROMOTIONAL_OFFERS', commandId: uuid(601)
    }});
    assert.equal(stopped.statusCode, 200);
    assert.equal(stopped.json().consent.eligible, false);
    assert.equal(repo.size(scopeA), 2);
  } finally { await app.close(); }
});
test('RI07 identity proof is injected, not accepted as unverified HTTP actor', async () => {
  const app = Fastify();
  const repo = new TestOnlyConsentRepository();
  registerMarketingConsentRoutes(app, {
    repository: repo,
    currentPrincipal: async () => ({kind: 'VERIFIED_CUSTOMER',
      shopId: shopA, customerId: uuid(999), verificationRef: 'untrusted'} as const),
    assertMutationCsrf: async () => {}
  });
  try {
    const r = await app.inject({method: 'GET',
      url: path() + '?purpose=PROMOTIONAL_OFFERS'});
    assert.equal(r.statusCode, 403);
    assert.equal(repo.size(scopeA), 0);
  } finally { await app.close(); }
});
