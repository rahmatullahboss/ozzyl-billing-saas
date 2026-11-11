import type {FastifyInstance, FastifyRequest} from 'fastify';
import {z, ZodError} from 'zod';
import {
  MARKETING_CHANNELS, MARKETING_PURPOSES, MARKETING_NOTICE_VERSION,
  MarketingConsentError, type MarketingActor, type MarketingScope
} from '../shared/marketing-consent-contract.js';
import {
  commandMarketingConsent, readMarketingConsent,
  type MarketingConsentRepository
} from './marketing-consent-core.js';

const uuid = z.uuid();
const params = z.strictObject({shopId: uuid, customerId: uuid});
const channel = z.enum(MARKETING_CHANNELS);
const purpose = z.enum(MARKETING_PURPOSES);
const query = z.strictObject({purpose});
const consentBody = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.literal('OPT_IN'), channel, purpose, commandId: uuid,
    affirmative: z.literal(true), expectedRevision: z.string().regex(/^[1-9][0-9]*$/).nullable(),
    noticeVersion: z.literal(MARKETING_NOTICE_VERSION)
  }),
  z.strictObject({decision: z.literal('REVOKE'), channel, purpose, commandId: uuid}),
  z.strictObject({decision: z.literal('UNSUBSCRIBE'), channel, purpose, commandId: uuid})
]);

/** Trusted server-side auth output, never deserialized from request body. */
export type MarketingConsentPrincipal =
  | Readonly<{kind: 'OWNER'; shopId: string; userId: string; sessionTokenHash?:string}>
  | Readonly<{kind: 'VERIFIED_CUSTOMER'; shopId: string; customerId: string; verificationRef: string}>;

export type MarketingConsentRouteDeps = Readonly<{
  currentPrincipal: (request: FastifyRequest) => Promise<MarketingConsentPrincipal | null>;
  /** Inject existing session/CSRF protection; never permit unauthenticated writes. */
  assertMutationCsrf: (request: FastifyRequest) => Promise<void>;
  repository: MarketingConsentRepository;
}>;

function authorizedActor(
  principal: MarketingConsentPrincipal | null, scope: MarketingScope
): MarketingActor {
  if (!principal) throw new MarketingConsentError(401, 'NOT_AUTHENTICATED', 'লগইন বা পরিচয় যাচাই প্রয়োজন');
  if (principal.shopId !== scope.shopId)
    throw new MarketingConsentError(403, 'FORBIDDEN', 'এই দোকানের অনুমতি নেই');
  if (principal.kind === 'OWNER')
    return {kind: 'SHOP_OWNER', id: principal.userId};
  if (principal.kind === 'VERIFIED_CUSTOMER' &&
      principal.customerId === scope.customerId && principal.verificationRef.trim())
    return {kind: 'VERIFIED_CUSTOMER', id: principal.customerId,
      verificationRef: principal.verificationRef};
  throw new MarketingConsentError(403, 'FORBIDDEN', 'এই গ্রাহকের অনুমতি নেই');
}

function safeError(reply: {code: (status: number) => {send: (value: unknown) => unknown}}, error: unknown) {
  if (error instanceof MarketingConsentError)
    return reply.code(error.statusCode).send({code: error.code, message: error.message});
  if (error instanceof ZodError)
    return reply.code(422).send({code: 'CONSENT_VALIDATION_ERROR',
      message: 'সম্মতির প্রয়োজনীয় তথ্য সঠিক নয়'});
  throw error;
}

/**
 * Not registered from app.ts in RI-07. A00 supplies auth/CSRF and a real
 * tenant-scoped PostgreSQL repository after the migration slot is allocated.
 * These routes return only statuses/provenance, never customer contact fields.
 */
export function registerMarketingConsentRoutes(
  app: FastifyInstance, deps: MarketingConsentRouteDeps
): void {
  app.get('/api/shops/:shopId/customers/:customerId/marketing-consent',
    async (request, reply) => {
      try {
        const p = params.parse(request.params);
        const q = query.parse(request.query);
        const smsScope: MarketingScope = {...p, channel: 'SMS', purpose: q.purpose};
        const actor = authorizedActor(await deps.currentPrincipal(request), smsScope);
        const sms = await readMarketingConsent(deps.repository, smsScope, actor);
        const email = await readMarketingConsent(deps.repository,
          {...smsScope, channel: 'EMAIL'}, actor);
        return {purpose: q.purpose, consents: {SMS: sms, EMAIL: email}};
      } catch (error) { return safeError(reply, error); }
    });
  app.post('/api/shops/:shopId/customers/:customerId/marketing-consent',
    {config:{rateLimit:{max:20,timeWindow:'1 hour'}}},
    async (request, reply) => {
      try {
        const p = params.parse(request.params);
        const body = consentBody.parse(request.body);
        const scope: MarketingScope = {...p, channel: body.channel, purpose: body.purpose};
        const principal=await deps.currentPrincipal(request);
        const actor = authorizedActor(principal, scope);
        await deps.assertMutationCsrf(request);
        const proof=principal?.kind==='OWNER'&&principal.sessionTokenHash
          ?{sessionTokenHash:principal.sessionTokenHash}:undefined;
        const consent = await commandMarketingConsent(deps.repository,
          {...body, scope}, actor,proof);
        return {consent};
      } catch (error) { return safeError(reply, error); }
    });
}
