import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z, ZodError } from 'zod';
import type { ShopActor } from '../auth.js';
import {
  offlinePullQuery,
  offlinePushBatchInput,
  registerOfflineDeviceInput,
  resolveConflictInput,
} from './offline-sync-schema.js';
import {
  OfflineSyncError,
  getOfflineCommandStatus,
  listOfflineConflicts,
  listOfflineDevices,
  pullOfflineDelta,
  pushOfflineCommandBatch,
  registerOfflineDevice,
  revokeOfflineDevice,
  resolveOfflineConflict,
} from './offline-sync-repository.js';

export interface OfflineSyncRouteDeps {
  requireShop: (request: FastifyRequest, shopId: string, ownerOnly?: boolean) => Promise<ShopActor>;
  requireActive: (actor: ShopActor) => void;
}

const shopParams = z.strictObject({ shopId: z.string().uuid() });
const deviceParams = z.strictObject({ shopId: z.string().uuid(), deviceId: z.string().uuid() });
const commandParams = z.strictObject({
  shopId: z.string().uuid(),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
});
const conflictParams = z.strictObject({ shopId: z.string().uuid(), conflictId: z.string().uuid() });

async function guarded(reply: FastifyReply, run: () => Promise<unknown>) {
  try {
    const data = await run();
    return reply.header('cache-control', 'no-store').send(data);
  } catch (error) {
    if (error instanceof OfflineSyncError) {
      return reply.code(error.statusCode).send({ code: error.code, message: error.message });
    }
    if (error instanceof ZodError) {
      return reply.code(422).send({
        code: 'OFFLINE_SYNC_VALIDATION_ERROR',
        message: 'অফলাইন সিঙ্ক অনুরোধের তথ্য সঠিক নয়',
        issues: error.issues.map(i => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    throw error;
  }
}

export function registerOfflineSyncRoutes(app: FastifyInstance, deps: OfflineSyncRouteDeps): void {
  const rateLimit = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } } as const;

  app.post('/api/shops/:shopId/offline-sync/devices/register', rateLimit, (request, reply) =>
    guarded(reply, async () => {
      const { shopId } = shopParams.parse(request.params);
      const actor = await deps.requireShop(request, shopId, false);
      deps.requireActive(actor);
      const input = registerOfflineDeviceInput.parse(request.body);
      return registerOfflineDevice(actor, input);
    }),
  );

  app.get('/api/shops/:shopId/offline-sync/devices', (request, reply) =>
    guarded(reply, async () => {
      const { shopId } = shopParams.parse(request.params);
      await deps.requireShop(request, shopId, true);
      return listOfflineDevices(shopId);
    }),
  );

  app.post('/api/shops/:shopId/offline-sync/devices/:deviceId/revoke', rateLimit, (request, reply) =>
    guarded(reply, async () => {
      const { shopId, deviceId } = deviceParams.parse(request.params);
      const actor = await deps.requireShop(request, shopId, true);
      deps.requireActive(actor);
      return revokeOfflineDevice(actor, deviceId);
    }),
  );

  app.get('/api/shops/:shopId/offline-sync/pull', rateLimit, (request, reply) =>
    guarded(reply, async () => {
      const { shopId } = shopParams.parse(request.params);
      const actor = await deps.requireShop(request, shopId, false);
      deps.requireActive(actor);
      const query = offlinePullQuery.parse(request.query);
      return pullOfflineDelta(actor, query);
    }),
  );

  app.post('/api/shops/:shopId/offline-sync/push', rateLimit, (request, reply) =>
    guarded(reply, async () => {
      const { shopId } = shopParams.parse(request.params);
      const actor = await deps.requireShop(request, shopId, false);
      deps.requireActive(actor);
      const input = offlinePushBatchInput.parse(request.body);
      return pushOfflineCommandBatch(actor, input);
    }),
  );

  app.get('/api/shops/:shopId/offline-sync/commands/:idempotencyKey', (request, reply) =>
    guarded(reply, async () => {
      const { shopId, idempotencyKey } = commandParams.parse(request.params);
      await deps.requireShop(request, shopId, false);
      return getOfflineCommandStatus(shopId, idempotencyKey);
    }),
  );

  app.get('/api/shops/:shopId/offline-sync/conflicts', (request, reply) =>
    guarded(reply, async () => {
      const { shopId } = shopParams.parse(request.params);
      await deps.requireShop(request, shopId, true);
      const onlyOpen = (request.query as { includeResolved?: string })?.includeResolved !== 'true';
      return listOfflineConflicts(shopId, onlyOpen);
    }),
  );

  app.post('/api/shops/:shopId/offline-sync/conflicts/:conflictId/resolve', rateLimit, (request, reply) =>
    guarded(reply, async () => {
      const { shopId, conflictId } = conflictParams.parse(request.params);
      const actor = await deps.requireShop(request, shopId, true);
      deps.requireActive(actor);
      const input = resolveConflictInput.parse(request.body);
      return resolveOfflineConflict(actor, conflictId, input);
    }),
  );
}
