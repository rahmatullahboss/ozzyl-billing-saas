import {createHash} from 'node:crypto';
import {
  type MarketingScope, type MarketingActor, type MarketingConsentCommand,
  type MarketingConsentTimeline, type MarketingConsentView, type MarketingConsentEvent,
  type MarketingDecision, type MarketingSource, MarketingConsentError,
  MARKETING_NOTICE_VERSION, assertMarketingScope, marketingNotice
} from '../shared/marketing-consent-contract.js';
import {evaluateMarketingConsent} from '../shared/marketing-consent-policy.js';

export type MarketingConsentAppend = Readonly<{
  scope: MarketingScope;
  commandId: string;
  requestFingerprint: string;
  decision: MarketingDecision;
  actor: MarketingActor;
  source: MarketingSource;
  noticeVersion: string;
  noticeText: string;
  /** SQL layer assigns strictly monotonic 1-based revision and recordedAt. */
}>;
export type MarketingConsentReceipt = Readonly<{
  commandId: string;
  requestFingerprint: string;
  eventId: string;
}>;

/**
 * A00 must implement this interface using a single shop-scoped DB transaction.
 * Writes: active membership/customer verification recheck, lock scoped customer
 * and scope counter, read receipt+full timeline, append event+receipt atomically.
 * Per-scope lock order must be stable across retries. All reads require tenant
 * filter and FORCE RLS; no production/in-memory implementation exists here.
 */
export interface MarketingConsentTransaction {
  assertActorAuthorized(scope: MarketingScope, actor: MarketingActor): Promise<void>;
  loadCompleteTimeline(scope: MarketingScope): Promise<MarketingConsentTimeline>;
  findCommand(scope: MarketingScope, commandId: string): Promise<MarketingConsentReceipt | null>;
  appendEventAndReceipt(input: MarketingConsentAppend): Promise<MarketingConsentEvent>;
}
export type MarketingSessionProof = Readonly<{sessionTokenHash:string}>;
export interface MarketingConsentRepository {
  withScopeTransaction<T>(
    scope: MarketingScope, actor: MarketingActor,
    mode: 'READ' | 'SERIALIZED_WRITE',
    work: (tx: MarketingConsentTransaction) => Promise<T>,
    proof?: MarketingSessionProof
  ): Promise<T>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function assertActor(actor: MarketingActor, scope: MarketingScope): void {
  if (!UUID.test(actor.id) ||
      (actor.kind !== 'SHOP_OWNER' && actor.kind !== 'VERIFIED_CUSTOMER') ||
      (actor.kind === 'VERIFIED_CUSTOMER' &&
        (actor.id !== scope.customerId || !actor.verificationRef?.trim())) ||
      (actor.kind === 'SHOP_OWNER' && Boolean(actor.verificationRef))) {
    throw new MarketingConsentError(403, 'CONSENT_ACTOR_DENIED', 'সম্মতি পরিবর্তনের অনুমতি নেই');
  }
}
function fingerprint(command: MarketingConsentCommand, actor: MarketingActor): string {
  return createHash('sha256').update(JSON.stringify({
    scope: command.scope, commandId: command.commandId, decision: command.decision,
    affirmative: command.affirmative === true,
    expectedRevision: command.expectedRevision ?? null,
    noticeVersion: command.noticeVersion ?? null,
    actorKind: actor.kind, actorId: actor.id, verificationRef: actor.verificationRef ?? null
  })).digest('hex');
}
function verifiedTimeline(timeline: MarketingConsentTimeline): MarketingConsentView {
  const state = evaluateMarketingConsent(timeline);
  if (state.status === 'INTEGRITY_BLOCKED') {
    throw new MarketingConsentError(409, 'CONSENT_EVIDENCE_INCOMPLETE',
      'সম্মতির নির্ভরযোগ্য রেকর্ড যাচাই করা যায়নি');
  }
  return state;
}
export async function readMarketingConsent(
  repository: MarketingConsentRepository, scope: MarketingScope, actor: MarketingActor
): Promise<MarketingConsentView> {
  assertMarketingScope(scope);
  assertActor(actor, scope);
  return repository.withScopeTransaction(scope, actor, 'READ', async tx => {
    await tx.assertActorAuthorized(scope, actor);
    return evaluateMarketingConsent(await tx.loadCompleteTimeline(scope));
  });
}

/**
 * Only an affirmative action can append OPT_IN. Revision CAS is mandatory,
 * including null for first-ever opt-in. A revoked timeline makes old opt-in
 * requests stale even when retried with a fresh commandId. REVOKE always takes
 * a serialized lock and does not need a stale-prone expectedRevision.
 */
export async function commandMarketingConsent(
  repository: MarketingConsentRepository, command: MarketingConsentCommand,
  actor: MarketingActor, proof?:MarketingSessionProof
): Promise<MarketingConsentView> {
  assertMarketingScope(command.scope);
  assertActor(actor, command.scope);
  if (!UUID.test(command.commandId)) {
    throw new MarketingConsentError(422, 'CONSENT_COMMAND_ID_INVALID', 'রিকোয়েস্ট আইডি সঠিক নয়');
  }
  if (command.decision !== 'OPT_IN' && command.decision !== 'REVOKE' &&
      command.decision !== 'UNSUBSCRIBE') {
    throw new MarketingConsentError(422, 'CONSENT_DECISION_INVALID', 'সম্মতির নির্দেশ সঠিক নয়');
  }
  if (command.decision === 'UNSUBSCRIBE' && actor.kind !== 'VERIFIED_CUSTOMER') {
    throw new MarketingConsentError(403, 'UNSUBSCRIBE_REQUIRES_VERIFIED_CUSTOMER',
      'গ্রাহকের যাচাইকৃত unsubscribe প্রয়োজন');
  }
  const notice = marketingNotice(command.scope.channel, command.scope.purpose);
  if (command.decision === 'OPT_IN') {
    if (command.affirmative !== true || command.noticeVersion !== MARKETING_NOTICE_VERSION ||
        !Object.prototype.hasOwnProperty.call(command, 'expectedRevision') ||
        (command.expectedRevision !== null &&
         (typeof command.expectedRevision !== 'string' ||
          !/^[1-9][0-9]*$/.test(command.expectedRevision)))) {
      throw new MarketingConsentError(422, 'EXPLICIT_OPT_IN_REQUIRED',
        'স্পষ্ট সম্মতি, বর্তমান রিভিশন ও নোটিশ ভার্সন প্রয়োজন');
    }
  }
  const requestFingerprint = fingerprint(command, actor);
  return repository.withScopeTransaction(command.scope, actor, 'SERIALIZED_WRITE', async tx => {
    await tx.assertActorAuthorized(command.scope, actor);
    // Receipt lookup is within the same serialized transaction and unique
    // (shop_id, customer_id, channel, purpose, command_id) constraint.
    const prior = await tx.findCommand(command.scope, command.commandId);
    if (prior) {
      if (prior.requestFingerprint !== requestFingerprint)
        throw new MarketingConsentError(409, 'CONSENT_IDEMPOTENCY_CONFLICT', 'একই রিকোয়েস্টে ভিন্ন নির্দেশ');
      // A receipt without matching immutable event is not trustworthy.
      const replayTimeline = await tx.loadCompleteTimeline(command.scope);
      if (!replayTimeline.events.some(event =>
        event.commandId === prior.commandId && event.eventId === prior.eventId)) {
        throw new MarketingConsentError(409, 'CONSENT_RECEIPT_INTEGRITY',
          'রিকোয়েস্ট ও সম্মতির ইভেন্ট মিলেনি');
      }
      // Replayed action NEVER writes again or returns an obsolete eligibility.
      return verifiedTimeline(replayTimeline);
    }
    const timeline = await tx.loadCompleteTimeline(command.scope);
    const current = verifiedTimeline(timeline);
    if (command.decision === 'OPT_IN') {
      if (!timeline.customerActive)
        throw new MarketingConsentError(409, 'CONSENT_CUSTOMER_ARCHIVED', 'নিষ্ক্রিয় গ্রাহককে প্রচার পাঠানো যাবে না');
      if (command.expectedRevision !== current.revision)
        throw new MarketingConsentError(409, 'CONSENT_STALE_REVISION',
          'সম্মতির অবস্থা পরিবর্তিত হয়েছে; নতুন করে রিফ্রেশ করুন');
      if (current.eligible)
        throw new MarketingConsentError(409, 'CONSENT_ALREADY_ACTIVE',
          'বর্তমানে সম্মতি সক্রিয় রয়েছে; নতুন action ছাড়া পুনরায় opt-in নয়');
    }
    const event = await tx.appendEventAndReceipt({
      scope: command.scope, commandId: command.commandId, requestFingerprint,
      decision: command.decision, actor,
      source: actor.kind === 'SHOP_OWNER' ? 'OWNER_RECORDED_AFFIRMATION' : 'VERIFIED_CUSTOMER_ACTION',
      noticeVersion: notice.version, noticeText: notice.text
    });
    const afterAppend = await tx.loadCompleteTimeline(command.scope);
    const lastEvent = afterAppend.events[afterAppend.events.length - 1];
    if (!lastEvent || lastEvent.eventId !== event.eventId ||
        lastEvent.commandId !== command.commandId) {
      throw new MarketingConsentError(409, 'CONSENT_WRITE_INTEGRITY',
        'ইভেন্টের পরিচয় ও রিকোয়েস্ট মিলেনি');
    }
    const next = verifiedTimeline(afterAppend);
    if (next.revision !== event.revision ||
        (command.decision !== 'OPT_IN' && next.eligible) ||
        (command.decision === 'OPT_IN' && !next.eligible)) {
      throw new MarketingConsentError(409, 'CONSENT_WRITE_INTEGRITY', 'সম্মতির ইভেন্ট ও অবস্থা মিলেনি');
    }
    return next;
  },proof);
}
