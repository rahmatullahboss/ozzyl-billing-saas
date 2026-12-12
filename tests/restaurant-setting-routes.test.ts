import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import type {ShopActor} from '../src/auth.js';
import {registerRestaurantSettingRoutes} from '../src/restaurant-setting-routes.ts';

const shopId = '44444444-4444-4444-8444-444444444444';
const actor:ShopActor = {id:'11111111-1111-4111-8111-111111111111',name:'QA Owner',email:'owner@example.invalid',shopId,shopName:'QA Restaurant',role:'OWNER',active:true,activeUntil:new Date('2099-01-01T00:00:00Z'),subscriptionMode:'ONGOING',subscriptionDisabledAt:null};

function build() {
  const app = Fastify();
  const released: any[] = [];
  const client: any = {
    release() { released.push(true); },
    async query(sql: string) {
      if (String(sql).includes('read_shop_restaurant_setting')) return {rows: [{enabled: false, version: '0'}]};
      if (String(sql).includes('publish_shop_restaurant_setting')) return {rows: [{enabled: true, version: '1'}]};
      throw new Error('UNEXPECTED_SQL');
    }
  };
  registerRestaurantSettingRoutes(app as any, {
    requireShop: async () => actor,
    requireActive() {},
    sessionTokenHash: () => 'a'.repeat(64),
    cookieName: 'ozzyl_session',
    authControlClient: async () => client
  });
  return {app, released};
}

test('restaurant setting GET returns read model', async () => {
  const {app, released} = build();
  const res = await app.inject({method: 'GET', url: `/api/shops/${shopId}/restaurant-setting`});
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().enabled, false);
  assert.deepEqual(released, [true]);
  await app.close();
});

test('restaurant setting POST denied when deployment not ready', async () => {
  const prev = process.env.OZZYL_RESTAURANT_ENABLED;
  delete process.env.OZZYL_RESTAURANT_ENABLED;
  const {app} = build();
  const res = await app.inject({method: 'POST', url: `/api/shops/${shopId}/restaurant-setting`, payload: {requestKey: 'rest_toggle_owner_001', expectedVersion: 0, enabled: true}});
  assert.equal(res.statusCode, 503);
  if (prev === undefined) delete process.env.OZZYL_RESTAURANT_ENABLED; else process.env.OZZYL_RESTAURANT_ENABLED = prev;
  await app.close();
});

test('restaurant setting POST publishes when enabled', async () => {
  const prev = process.env.OZZYL_RESTAURANT_ENABLED;
  process.env.OZZYL_RESTAURANT_ENABLED = 'true';
  const {app, released} = build();
  const res = await app.inject({method: 'POST', url: `/api/shops/${shopId}/restaurant-setting`, payload: {requestKey: 'rest_toggle_owner_001', expectedVersion: 0, enabled: true}});
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().enabled, true);
  assert.deepEqual(released, [true]);
  if (prev === undefined) delete process.env.OZZYL_RESTAURANT_ENABLED; else process.env.OZZYL_RESTAURANT_ENABLED = prev;
  await app.close();
});
