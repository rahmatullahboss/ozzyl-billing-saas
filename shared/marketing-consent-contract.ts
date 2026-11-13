/**
 * RI-07 code-only contract. This is NOT a live consent store or sender.
 * Unknown/missing history and legacy customer phones are never permission.
 */
export const MARKETING_CHANNELS = ['SMS', 'EMAIL', 'WHATSAPP'] as const;
export type MarketingChannel = typeof MARKETING_CHANNELS[number];
export const MARKETING_PURPOSES = ['PROMOTIONAL_OFFERS', 'LOYALTY_OFFERS'] as const;
export type MarketingPurpose = typeof MARKETING_PURPOSES[number];
export type MarketingDecision = 'OPT_IN' | 'REVOKE' | 'UNSUBSCRIBE';
export type MarketingSource = 'OWNER_RECORDED_AFFIRMATION' | 'VERIFIED_CUSTOMER_ACTION';
export type MarketingActor = Readonly<{
  kind: 'SHOP_OWNER' | 'VERIFIED_CUSTOMER';
  id: string;
  /** Opaque, server-verified evidence ID; never a phone, email, OTP or token. */
  verificationRef?: string;
}>;

export type MarketingScope = Readonly<{
  shopId: string;
  customerId: string;
  channel: MarketingChannel;
  purpose: MarketingPurpose;
}>;

export const MARKETING_NOTICE_VERSION = 'ozzyl-consent-bn-v1' as const;
export const MARKETING_PURPOSE_LABEL: Readonly<Record<MarketingPurpose, string>> = {
  PROMOTIONAL_OFFERS: 'প্রচারমূলক পণ্য ও মূল্যছাড়ের অফার',
  LOYALTY_OFFERS: 'নিয়মিত ক্রেতাদের বিশেষ অফার'
};
export const MARKETING_CHANNEL_LABEL: Readonly<Record<MarketingChannel, string>> = {
  SMS: 'এসএমএস',
  EMAIL: 'ইমেইল',
  WHATSAPP: 'হোয়াটসঅ্যাপ বিজনেস'
};

/** Fixed server-owned notice; never accept user-supplied consent text. */
export function marketingNotice(channel: MarketingChannel, purpose: MarketingPurpose) {
  if (!MARKETING_CHANNELS.includes(channel) || !MARKETING_PURPOSES.includes(purpose)) {
    throw new Error('INVALID_CONSENT_SCOPE');
  }
  return {
    version: MARKETING_NOTICE_VERSION,
    text: `আমি এই দোকান থেকে ${MARKETING_CHANNEL_LABEL[channel]}-এ ${MARKETING_PURPOSE_LABEL[purpose]} সংক্রান্ত বার্তা পেতে স্পষ্ট সম্মতি দিচ্ছি। আমি যেকোনো সময় এই সম্মতি প্রত্যাহার করতে পারি।`
  } as const;
}

/** Immutable, tenant-scoped, DB-ordered audit event. DB assigns eventId, revision and recordedAt. */
export type MarketingConsentEvent = Readonly<MarketingScope & {
  eventId: string;
  commandId: string;
  decision: MarketingDecision;
  /** Positive, strictly incrementing per scope; never a JS float. */
  revision: string;
  recordedAt: string;
  source: MarketingSource;
  actor: MarketingActor;
  noticeVersion: string;
  noticeText: string;
}>;

/** Complete ordered event stream (not a mutable enabled flag). */
export type MarketingConsentTimeline = Readonly<{
  scope: MarketingScope;
  customerActive: boolean;
  complete: boolean;
  events: readonly MarketingConsentEvent[];
}>;

/** PII-minimized response: deliberately excludes name, email, phone and verificationRef. */
export type MarketingConsentView = Readonly<{
  channel: MarketingChannel;
  purpose: MarketingPurpose;
  eligible: boolean;
  status: 'OPTED_IN' | 'REVOKED' | 'UNKNOWN' | 'ARCHIVED' | 'INTEGRITY_BLOCKED';
  revision: string | null;
  lastChangedAt: string | null;
  lastSource: MarketingSource | null;
  lastDecision: MarketingDecision | null;
  lastActorKind: MarketingActor['kind'] | null;
  noticeVersion: string;
  noticeText: string;
}>;

export type MarketingConsentCommand = Readonly<{
  scope: MarketingScope;
  commandId: string;
  decision: MarketingDecision;
  /**
   * Must be literally true for OPT_IN. Never infer from a default checkbox,
   * customer contact fields, invoice history or CSV import.
   */
  affirmative?: boolean;
  /** Required even for first opt-in (null). CAS prevents stale opt-in after revoke. */
  expectedRevision?: string | null;
  noticeVersion?: string;
}>;

export class MarketingConsentError extends Error {
  constructor(public readonly statusCode: number, public readonly code: string, message: string) {
    super(message);
    this.name = 'MarketingConsentError';
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function assertMarketingScope(scope: MarketingScope): void {
  if (!UUID.test(scope.shopId) || !UUID.test(scope.customerId) ||
      !MARKETING_CHANNELS.includes(scope.channel) || !MARKETING_PURPOSES.includes(scope.purpose)) {
    throw new MarketingConsentError(422, 'CONSENT_SCOPE_INVALID', 'সম্মতির গ্রাহক, দোকান বা উদ্দেশ্য সঠিক নয়');
  }
}

export function sameMarketingScope(a: MarketingScope, b: MarketingScope): boolean {
  return a.shopId === b.shopId && a.customerId === b.customerId &&
    a.channel === b.channel && a.purpose === b.purpose;
}
