/**
 * G11-M2: privacy-minimized campaign DRAFT audience/cost preview only.
 * This pure function MUST be invoked only with complete authoritative RI-03
 * and RI-07 snapshots resolved by an OWNER-authorized shop-scoped server service.
 * It is not an endpoint, recipient exporter, approval, outbox or sender.
 */
import type {CustomerIntelligenceResponse} from './customer-intelligence-contract.js';
import type {
  MarketingChannel, MarketingPurpose, MarketingConsentView
} from './marketing-consent-contract.js';

export type CampaignRecipientEvidence = Readonly<{
  /** Obtained from the tenant-scoped server repository, never the request body. */
  shopId: string;
  customerId: string;
  customerActive: boolean;
  /** Verified channel address and identity binding, not merely a stored phone. */
  channelAddressVerified: boolean;
  /** Latest complete event history must be checked again inside a future send transaction. */
  consent: MarketingConsentView;
}>;

export type CampaignPreviewInput = Readonly<{
  shopId: string;
  ownerAuthorized: boolean;
  channel: MarketingChannel;
  purpose: MarketingPurpose;
  /** One complete RI-03 result, including its coverage evidence. */
  intelligence: CustomerIntelligenceResponse;
  /** Exactly one trusted consent/identity lookup per candidate, no extras. */
  recipients: readonly CampaignRecipientEvidence[];
  /** Quote per recipient in exact integer poisha; not an actual provider charge. */
  estimatedUnitCostMinor: string;
  budgetMinor: string;
  killSwitchEngaged: boolean;
}>;

export type CampaignDraftPreview = Readonly<{
  previewOnly: true;
  sendingEnabled: false;
  activationAllowed: false;
  source: 'RI03_AND_RI07' | 'RI03_ONLY_NO_VERIFIED_CONSENT';
  selectedCount: string;
  eligibleCount: string;
  suppressedCount: string;
  estimatedCostMinor: string;
  budgetMinor: string;
  budgetExceeded: boolean;
  killSwitchEngaged: boolean;
  /** No actual provider messages/costs/conversions are known from a preview. */
  deliveredCount: null;
  actualProviderCostMinor: null;
  attributedConversionCount: null;
}>;

const MAX_MONEY = 9_007_199_254_740_991n;
const DECIMAL = /^(?:0|[1-9][0-9]*)$/;
function minor(value: string, name: string): bigint {
  if (typeof value !== 'string' || !DECIMAL.test(value))
    throw new RangeError(name + ' must be a nonnegative integer poisha string');
  const n = BigInt(value);
  if (n > MAX_MONEY) throw new RangeError(name + ' exceeds exact-money bound');
  return n;
}

/** Does not return customer ID, phone, name, email or campaign send capability. */
export function previewG11CampaignDraft(input: CampaignPreviewInput): CampaignDraftPreview {
  if (input.ownerAuthorized !== true) throw new Error('G11_OWNER_REQUIRED');
  if (!input.shopId || !['SMS', 'EMAIL'].includes(input.channel) ||
      !['PROMOTIONAL_OFFERS', 'LOYALTY_OFFERS'].includes(input.purpose))
    throw new Error('G11_SCOPE_INVALID');
  const selected = input.intelligence;
  if (!selected.coverage.complete || selected.page !== 1 ||
      !DECIMAL.test(selected.total) || BigInt(selected.total) !== BigInt(selected.customers.length) ||
      selected.limit < selected.customers.length ||
      selected.customers.length > 10000)
    throw new Error('G11_AUDIENCE_NOT_COMPLETE');
  const unit = minor(input.estimatedUnitCostMinor, 'estimatedUnitCostMinor');
  const budget = minor(input.budgetMinor, 'budgetMinor');
  const ids = new Set<string>();
  for (const person of selected.customers) {
    if (!person.id || ids.has(person.id)) throw new Error('G11_AUDIENCE_DUPLICATE');
    ids.add(person.id);
  }
  const evidence = new Map<string, CampaignRecipientEvidence>();
  for (const person of input.recipients) {
    if (!ids.has(person.customerId) || evidence.has(person.customerId))
      throw new Error('G11_AUDIENCE_EVIDENCE_INVALID');
    evidence.set(person.customerId, person);
  }
  if (evidence.size !== ids.size) throw new Error('G11_AUDIENCE_EVIDENCE_INCOMPLETE');

  let eligibleCount = 0n;
  for (const row of selected.customers) {
    const proof = evidence.get(row.id)!;
    const consent = proof.consent;
    // Owner-recorded checkboxes are historical audit evidence, NOT an
    // independently verified customer identity/proof for a future sender.
    if (proof.shopId === input.shopId && row.active && proof.customerActive &&
        proof.channelAddressVerified && consent.channel === input.channel &&
        consent.purpose === input.purpose && consent.eligible === true &&
        consent.status === 'OPTED_IN' && consent.lastDecision === 'OPT_IN' &&
        consent.lastActorKind === 'VERIFIED_CUSTOMER' &&
        consent.lastSource === 'VERIFIED_CUSTOMER_ACTION') eligibleCount++;
  }
  const estimated = eligibleCount * unit;
  if (estimated > MAX_MONEY) throw new RangeError('campaign estimate exceeds exact-money bound');
  return {
    previewOnly: true, sendingEnabled: false, activationAllowed: false,
    source: 'RI03_AND_RI07',
    selectedCount: selected.total,
    eligibleCount: eligibleCount.toString(),
    suppressedCount: (BigInt(selected.total) - eligibleCount).toString(),
    estimatedCostMinor: estimated.toString(), budgetMinor: budget.toString(),
    budgetExceeded: estimated > budget,
    killSwitchEngaged: input.killSwitchEngaged === true,
    deliveredCount: null, actualProviderCostMinor: null,
    attributedConversionCount: null
  };
}
