import type {PoolClient} from 'pg';
import {restaurantSetting, type RestaurantSetting} from './restaurant-setting-schema.js';

export type RestaurantAuth = {actorId: string; tokenHash: string; shopId: string};
type Stored = {enabled: boolean; version: number};

function readResult(row: Record<string, unknown> | undefined): Stored {
  if (!row) throw Error('RESTAURANT_SETTING_NO_ROW');
  const version = Number(row.version);
  if (!Number.isSafeInteger(version) || version < 0 || typeof row.enabled !== 'boolean')
    throw Error('RESTAURANT_SETTING_UNTRUSTED_ROW');
  return {enabled: row.enabled, version};
}

export const restaurantDeploymentReady = () => process.env.OZZYL_RESTAURANT_ENABLED === 'true';

export async function readRestaurantSetting(tx: PoolClient, auth: RestaurantAuth): Promise<RestaurantSetting> {
  const r = await tx.query(
    'SELECT enabled,version::text FROM public.read_shop_restaurant_setting($1::uuid,$2::text,$3::uuid)',
    [auth.actorId, auth.tokenHash, auth.shopId]
  );
  if (r.rows.length !== 1) throw Error('RESTAURANT_SETTING_UNTRUSTED_COUNT');
  const current = readResult(r.rows[0]);
  return restaurantSetting.parse({
    ...current,
    deploymentReady: restaurantDeploymentReady(),
    restaurantPostingEnabled: false,
    kitchenRoutingEnabled: false
  });
}

export async function writeRestaurantSetting(
  tx: PoolClient,
  auth: RestaurantAuth,
  request: {enabled: boolean; requestKey: string; expectedVersion: number}
): Promise<RestaurantSetting> {
  if (!restaurantDeploymentReady()) throw Error('RESTAURANT_RELEASE_NOT_AUTHORIZED');
  const r = await tx.query(
    'SELECT enabled,version::text FROM public.publish_shop_restaurant_setting($1::uuid,$2::text,$3::uuid,$4::text,$5::bigint,$6::boolean)',
    [auth.actorId, auth.tokenHash, auth.shopId, request.requestKey, request.expectedVersion, request.enabled]
  );
  if (r.rows.length !== 1) throw Error('RESTAURANT_SETTING_UNTRUSTED_COUNT');
  const stored = readResult(r.rows[0]);
  return restaurantSetting.parse({
    ...stored,
    deploymentReady: true,
    restaurantPostingEnabled: false,
    kitchenRoutingEnabled: false
  });
}
