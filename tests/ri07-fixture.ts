/** TEST-ONLY serialized adapter. Never exported by runtime and never used as production persistence. */
import {
  type MarketingActor, type MarketingConsentEvent, type MarketingConsentTimeline,
  type MarketingScope, MarketingConsentError, sameMarketingScope
} from '../shared/marketing-consent-contract.js';
import type {
  MarketingConsentAppend, MarketingConsentReceipt,
  MarketingConsentRepository, MarketingConsentTransaction
} from '../src/marketing-consent-core.js';

export const shopA = '00000000-0000-4000-8000-000000000101';
export const shopB = '00000000-0000-4000-8000-000000000102';
export const customerA = '00000000-0000-4000-8000-000000000201';
export const customerB = '00000000-0000-4000-8000-000000000202';
export const ownerA = '00000000-0000-4000-8000-000000000301';
export const ownerB = '00000000-0000-4000-8000-000000000302';
export const actorA: MarketingActor = {kind: 'SHOP_OWNER', id: ownerA};
export const actorB: MarketingActor = {kind: 'SHOP_OWNER', id: ownerB};
export const scopeA: MarketingScope = {
  shopId: shopA, customerId: customerA, channel: 'SMS', purpose: 'PROMOTIONAL_OFFERS'
};
export const fakePhone = '01712345678';
export const uuid = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const key = (s: MarketingScope) => [s.shopId, s.customerId, s.channel, s.purpose].join('/');
export class TestOnlyConsentRepository implements MarketingConsentRepository {
  readonly events = new Map<string, MarketingConsentEvent[]>();
  readonly receipts = new Map<string, MarketingConsentReceipt>();
  readonly active = new Map<string, boolean>();
  private readonly mutexes = new Map<string, Promise<void>>();
  readonly memberships = new Map<string, string>([[shopA, ownerA], [shopB, ownerB]]);
  private eventNumber = 500;
  private readonly names = new Map<string, string>([[customerA, fakePhone], [customerB, fakePhone]]);
  constructor() { void this.names; }
  setCustomerActive(scope: MarketingScope, active: boolean) {
    this.active.set(scope.shopId + '/' + scope.customerId, active);
  }
  size(scope: MarketingScope) { return this.events.get(key(scope))?.length ?? 0; }
  async withScopeTransaction<T>(
    scope: MarketingScope, actor: MarketingActor, _mode: 'READ' | 'SERIALIZED_WRITE',
    work: (tx: MarketingConsentTransaction) => Promise<T>
  ): Promise<T> {
    const k = key(scope);
    const prev = this.mutexes.get(k) ?? Promise.resolve();
    let unlock!: () => void;
    const next = new Promise<void>(resolve => { unlock = resolve; });
    this.mutexes.set(k, prev.then(() => next));
    await prev;
    try {
      const tx: MarketingConsentTransaction = {
        assertActorAuthorized: async (s, a) => {
          if (!sameMarketingScope(s, scope) || !a || a.id !== actor.id)
            throw new MarketingConsentError(403, 'FORBIDDEN', 'Denied');
          if (a.kind === 'SHOP_OWNER' && this.memberships.get(s.shopId) !== a.id)
            throw new MarketingConsentError(403, 'FORBIDDEN', 'Denied');
          if (a.kind === 'VERIFIED_CUSTOMER' &&
              (a.id !== s.customerId || a.verificationRef !== 'proof-' + s.customerId))
            throw new MarketingConsentError(403, 'FORBIDDEN', 'Denied');
        },
        loadCompleteTimeline: async s => ({
          scope: s,
          customerActive: this.active.get(s.shopId + '/' + s.customerId) ?? true,
          complete: true,
          events: [...(this.events.get(key(s)) ?? [])]
        } satisfies MarketingConsentTimeline),
        findCommand: async (s, id) => this.receipts.get(key(s) + '/' + id) ?? null,
        appendEventAndReceipt: async (input: MarketingConsentAppend) => {
          const eventKey = key(input.scope);
          const stream = this.events.get(eventKey) ?? [];
          const event: MarketingConsentEvent = {
            ...input.scope, eventId: uuid(++this.eventNumber), commandId: input.commandId,
            decision: input.decision, actor: input.actor, source: input.source,
            noticeText: input.noticeText, noticeVersion: input.noticeVersion,
            revision: String(stream.length + 1), recordedAt: new Date().toISOString()
          };
          stream.push(event);
          this.events.set(eventKey, stream);
          this.receipts.set(eventKey + '/' + input.commandId, {
            commandId: input.commandId,
            eventId: event.eventId,
            requestFingerprint: input.requestFingerprint
          });
          return event;
        }
      };
      return await work(tx);
    } finally {
      unlock();
    }
  }
}
