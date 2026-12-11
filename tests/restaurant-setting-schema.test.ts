import {test} from 'node:test';
import assert from 'node:assert/strict';
import {restaurantSetting, restaurantSettingPublish, restaurantShopParams} from '../src/restaurant-setting-schema.ts';

test('restaurant setting schemas accept valid payloads', () => {
  assert.deepEqual(restaurantShopParams.parse({shopId: '44444444-4444-4444-8444-444444444444'}).shopId,
    '44444444-4444-4444-8444-444444444444');
  assert.deepEqual(restaurantSettingPublish.parse({requestKey: 'rest_toggle_owner_001', expectedVersion: 0, enabled: true}).enabled, true);
  assert.deepEqual(restaurantSetting.parse({
    enabled: false, version: 0, deploymentReady: false, restaurantPostingEnabled: false, kitchenRoutingEnabled: false
  }).version, 0);
});

test('restaurant setting schemas reject unsafe payloads', () => {
  assert.throws(() => restaurantSettingPublish.parse({requestKey: 'short', expectedVersion: 0, enabled: true}));
  assert.throws(() => restaurantSettingPublish.parse({requestKey: 'rest_toggle_owner_001', expectedVersion: -1, enabled: true}));
  assert.throws(() => restaurantSetting.parse({enabled: false, version: 0, deploymentReady: false, restaurantPostingEnabled: true, kitchenRoutingEnabled: false}));
});
