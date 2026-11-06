import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { actorFromRequest, shopActor, type ShopActor } from '../auth.js';
import { AuditAccessRevoked, listAuditFilterOptions, listShopAuditEvents } from './audit-repository.js';

const uuid = z.string().uuid();
const paramsSchema = z.object({ shopId: uuid });
const querySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  actorId: uuid.optional(),
  action: z.string().regex(/^[A-Z][A-Z0-9_]{0,79}$/).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25)
}).strict();

function dateOnly(day: string): Date {
  const probe = new Date(day + 'T12:00:00Z');
  if (Number.isNaN(probe.getTime()) || probe.toISOString().slice(0, 10) !== day) {
    throw new AuditQueryError();
  }
  return new Date(day + 'T00:00:00+06:00');
}
export class AuditQueryError extends Error {}

function parseAuditQuery(raw: unknown) {
  const parsed = querySchema.parse(raw);
  const today = new Date(Date.now() + 6 * 3600_000);
  const to = parsed.to ?? today.toISOString().slice(0, 10);
  const from = parsed.from ?? new Date(dateOnly(to).getTime() - 29 * 86400_000 + 6 * 3600_000).toISOString().slice(0, 10);
  const begin = dateOnly(from);
  const end = dateOnly(to);
  if (begin > end || end.getTime() - begin.getTime() > 366 * 86400_000) throw new AuditQueryError();
  return {
    from: begin,
    until: new Date(end.getTime() + 86400_000),
    actorId: parsed.actorId,
    action: parsed.action,
    page: parsed.page,
    limit: parsed.limit
  };
}

async function ownerForAudit(request: FastifyRequest, shopId: string): Promise<
  { owner: ShopActor } | { status: 401 | 403 }
> {
  const sessionActor = await actorFromRequest(request);
  if (!sessionActor) return { status: 401 };
  const member = await shopActor(request, shopId);
  // Platform admin status alone must never authorize a shop's audit log.
  if (!member || member.role !== 'OWNER') return { status: 403 };
  return { owner: member };
}

export async function registerAuditRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/shops/:shopId/audit-events', async (request, reply) => {
    const { shopId } = paramsSchema.parse(request.params);
    const access = await ownerForAudit(request, shopId);
    reply.header('cache-control', 'private, no-store');
    if ('status' in access) return reply.code(access.status).send({
      code: access.status === 401 ? 'NOT_AUTHENTICATED' : 'FORBIDDEN'
    });
    let query;
    try { query = parseAuditQuery(request.query); }
    catch (error) {
      if (error instanceof AuditQueryError) return reply.code(422).send({ code: 'INVALID_DATE_RANGE' });
      throw error;
    }
    try { return await listShopAuditEvents(shopId, access.owner.id, query); }
    catch (error) {
      if (error instanceof AuditAccessRevoked) return reply.code(403).send({ code: 'FORBIDDEN' });
      throw error;
    }
  });

  app.get('/api/shops/:shopId/audit-events/filters', async (request, reply) => {
    const { shopId } = paramsSchema.parse(request.params);
    const access = await ownerForAudit(request, shopId);
    reply.header('cache-control', 'private, no-store');
    if ('status' in access) return reply.code(access.status).send({
      code: access.status === 401 ? 'NOT_AUTHENTICATED' : 'FORBIDDEN'
    });
    try { return await listAuditFilterOptions(shopId, access.owner.id); }
    catch (error) {
      if (error instanceof AuditAccessRevoked) return reply.code(403).send({ code: 'FORBIDDEN' });
      throw error;
    }
  });
}
