import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {ShopActor} from './auth.js';
import type {PoolClient} from 'pg';
import {HttpError} from './http-error.js';
import {restaurantSettingPublish, restaurantShopParams} from './restaurant-setting-schema.js';
import {readRestaurantSetting, restaurantDeploymentReady, writeRestaurantSetting} from './restaurant-setting-repository.js';

type Deps = {
  requireShop: (request: FastifyRequest, shopId: string, ownerOnly: boolean) => Promise<ShopActor>;
  requireActive: (actor: ShopActor) => void;
  sessionTokenHash: (cookie: string) => string;
  cookieName: string;
  authControlClient: () => Promise<PoolClient & {release: () => void}>;
};

export function registerRestaurantSettingRoutes(app: FastifyInstance, deps: Deps): void {
  app.get('/api/shops/:shopId/restaurant-setting', async (request, reply) => {
    const {shopId} = restaurantShopParams.parse((request as any).params);
    const actor = await deps.requireShop(request, shopId, false);
    const cookie=(request as FastifyRequest).cookies?.[deps.cookieName];
    if(!cookie)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const tokenHash = deps.sessionTokenHash(cookie);
    const client = await deps.authControlClient();
    try {
      return reply.header('cache-control', 'no-store').send(
        await readRestaurantSetting(client, {shopId, actorId: actor.id, tokenHash})
      );
    } catch (error) {
      if ((error as {code?: string})?.code === '42501')
        throw new HttpError(403, 'RESTAURANT_ACCESS_DENIED', 'Restaurant সেটিংস দেখার অনুমতি নেই');
      throw error;
    } finally {
      client.release();
    }
  });

  app.post('/api/shops/:shopId/restaurant-setting', {
    config: {rateLimit: {max: 12, timeWindow: '1 hour'}}
  }, async (request, reply) => {
    const {shopId} = restaurantShopParams.parse((request as any).params);
    const actor = await deps.requireShop(request, shopId, true);
    deps.requireActive(actor);
    if (!restaurantDeploymentReady())
      throw new HttpError(503, 'RESTAURANT_NOT_AVAILABLE', 'Restaurant মডিউল এখন চালু নেই');
    const input = restaurantSettingPublish.parse((request as any).body);
    const cookie=(request as FastifyRequest).cookies?.[deps.cookieName];
    if(!cookie)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const tokenHash = deps.sessionTokenHash(cookie);
    const client = await deps.authControlClient();
    try {
      return reply.header('cache-control', 'no-store').send(
        await writeRestaurantSetting(client, {shopId, actorId: actor.id, tokenHash}, input)
      );
    } catch (error) {
      const code = (error as {code?: string})?.code;
      if (code === '42501')
        throw new HttpError(403, 'RESTAURANT_OWNER_REQUIRED', 'শুধু যাচাইকৃত Owner Restaurant সেটিংস পরিবর্তন করতে পারেন');
      if (code === '23505' || code === '40001')
        throw new HttpError(409, 'RESTAURANT_SETTING_CONFLICT', 'একই Request বদলেছে অথবা সেটিংস পরিবর্তিত হয়েছে');
      if (code === '22023')
        throw new HttpError(422, 'RESTAURANT_SETTING_INVALID', 'Restaurant সেটিংস অবৈধ');
      throw error;
    } finally {
      client.release();
    }
  });
}
