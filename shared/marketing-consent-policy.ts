import {
  type MarketingConsentTimeline, type MarketingConsentView,
  type MarketingConsentEvent, type MarketingScope, assertMarketingScope,
  marketingNotice, sameMarketingScope
} from './marketing-consent-contract.js';

function validProvenance(event: MarketingConsentEvent, scope: MarketingScope): boolean {
  if (!sameMarketingScope(event, scope)) return false;
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(event.eventId) ||
      !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(event.commandId)) return false;
  if (!event.actor?.id || event.actor.id.trim() !== event.actor.id ||
      !Number.isFinite(Date.parse(event.recordedAt))) return false;
  if (event.actor.kind === 'SHOP_OWNER') {
    if (event.source !== 'OWNER_RECORDED_AFFIRMATION' || event.actor.verificationRef) return false;
  } else if (event.actor.kind === 'VERIFIED_CUSTOMER') {
    if (event.source !== 'VERIFIED_CUSTOMER_ACTION' ||
        !event.actor.verificationRef?.trim() || event.actor.id !== scope.customerId) return false;
  } else return false;
  if (event.decision !== 'OPT_IN' && event.decision !== 'REVOKE' && event.decision !== 'UNSUBSCRIBE') return false;
  if (event.decision === 'UNSUBSCRIBE' && event.actor.kind !== 'VERIFIED_CUSTOMER') return false;
  const notice = marketingNotice(scope.channel, scope.purpose);
  return event.noticeVersion === notice.version && event.noticeText === notice.text;
}

/**
 * Fail-closed authoritative eligibility evaluator. The repository must return
 * a complete ordered stream under tenant RLS; sorted/cropped events are NOT a
 * valid input. Strict per-scope DB revisions make last-event ordering explicit.
 * Unknown, duplicate, corrupt, partial or archived evidence is never consent.
 */
export function evaluateMarketingConsent(timeline: MarketingConsentTimeline): MarketingConsentView {
  assertMarketingScope(timeline.scope);
  const notice = marketingNotice(timeline.scope.channel, timeline.scope.purpose);
  const base = {
    channel: timeline.scope.channel, purpose: timeline.scope.purpose,
    revision: null, lastChangedAt: null, lastSource: null, lastDecision: null, lastActorKind: null,
    noticeVersion: notice.version, noticeText: notice.text
  } as const;
  if (!timeline.customerActive) return {...base, eligible: false, status: 'ARCHIVED'};
  if (!timeline.complete || !Array.isArray(timeline.events)) {
    return {...base, eligible: false, status: 'INTEGRITY_BLOCKED'};
  }
  if (!timeline.events.length) return {...base, eligible: false, status: 'UNKNOWN'};

  let lastTime = -Infinity;
  let previousRevision = 0n;
  const eventIds = new Set<string>();
  const commandIds = new Set<string>();
  for (const event of timeline.events) {
    if (!/^[1-9][0-9]*$/.test(event.revision) ||
        BigInt(event.revision) !== previousRevision + 1n ||
        !validProvenance(event, timeline.scope) ||
        eventIds.has(event.eventId) || commandIds.has(event.commandId)) {
      return {...base, eligible: false, status: 'INTEGRITY_BLOCKED'};
    }
    const timestamp = Date.parse(event.recordedAt);
    if (timestamp < lastTime) return {...base, eligible: false, status: 'INTEGRITY_BLOCKED'};
    lastTime = timestamp;
    eventIds.add(event.eventId);
    commandIds.add(event.commandId);
    previousRevision += 1n;
  }
  const last = timeline.events[timeline.events.length-1];
  return {
    ...base,
    eligible: last.decision === 'OPT_IN',
    status: last.decision === 'OPT_IN' ? 'OPTED_IN' : 'REVOKED',
    revision: last.revision, lastChangedAt: last.recordedAt,
    lastSource: last.source, lastDecision: last.decision, lastActorKind: last.actor.kind
  };
}

/** Only this predicate may authorize a prospective message; no sender is included in RI-07. */
export function isMarketingConsentEligible(
  timeline: MarketingConsentTimeline, requested: MarketingScope
): boolean {
  if (!sameMarketingScope(timeline.scope, requested)) return false;
  return evaluateMarketingConsent(timeline).eligible === true;
}
