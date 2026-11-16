# G11 — Official marketing provider onboarding (A00 / 2026-11-16)

**Status: design and operator checklist only. Outbound messaging OFF.** Neither a preexisting signed webhook, merchant phone number, nor a historical Resend transactional email configuration authorizes marketing delivery. No secret, credential, sender ID or signed payload is assumed.

## 1. WhatsApp Business Platform / Meta (separate approval)

1. The operator must identify the authorized Business Portfolio, WhatsApp Business Account (WABA), unique phone-number ID, token-owning app and legal merchant owner. Resolve and verify exact per-shop ID binding from official evidence. Do **not** accept an Owner-supplied JSON phone ID as certification.
2. Obtain app permissions and review for the intended channel and purpose (including `whatsapp_business_messaging` and `whatsapp_business_management` where applicable). Provision a restricted system-user/business-integration token in an external secret store, with documented rotation/revocation; never commit it.
3. Confirm each template's `APPROVED` status, exact name, locale, *marketing* category and recipient opt-in purpose. A template submission response with `PENDING` is not approval. Source: https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/
4. Complete the official HTTPS webhook subscription and verify raw-body signatures/secret; inspect replay, delivery-state mapping, STOP handling, provider account isolation, app webhooks entitlement and callback timestamp. Sources: https://developers.facebook.com/docs/graph-api/webhooks/ and https://developers.facebook.com/documentation/business-messaging/whatsapp/overview
5. Review the **currently supported Meta Graph version** before release (the isolated source adapter currently pins `v26.0`; do not silently update to a different version without contract QA). The provider message acknowledgement is **not** a delivered receipt. Transport timeout/408/unknown 5xx must stay `UNKNOWN_ACCEPTANCE`; provider charges require independently verifiable billing statements.
6. Sandbox contract, signed inbound, real account ownership/permissions, STOP ordering, price reconciliation, real-delivery privacy review and separate operator sign-off are gates. No live send simply because an environment flag could be enabled.

## 2. SMS (a separately named official vendor is required)

**Not certified; outbound remains OFF.** A00 must first select a named legally authorized SMS aggregator/operator and obtain its versioned official documentation and contractual sender-ID approval for the intended country. In an operator-approved sandbox, verify authentication, outbound response semantics, actual idempotency capability, delivery receipt schema, sender binding, STOP replies, signed/otherwise independently authenticated inbound requests, clock/replay limits, retries, templates/consent, rate limits, costs and billing reconciliation.

The existing generic timestamp/HMAC receiver is **not** evidence that any SMS vendor implements that signing contract. Never invent an HMAC header or a sender ID. If the chosen vendor cannot prove a request was rejected before acceptance, `UNKNOWN_ACCEPTANCE` is terminal pending human/provider reconciliation; never automatically retry it.

## 3. Marketing Email (separate from account/transactional emails)

**Not certified; EMAIL is preview-only.** A00 must select and authorize a legitimate marketing email provider. If Resend is selected, separately approve the marketing use case, verified sending domain/DNS, required authentication, lists/audiences, and vendor-specific verified webhooks. Reference: https://resend.com/features/webhooks

Add verified per-customer email identity, explicit RI07 `EMAIL` scope/purpose opt-in, unsubscribe link with authenticated/one-time semantics, bounced/complained/unsubscribed suppression, permanent proof and replay handling, data retention and permitted marketing contact policy. Existing customer PHONE is not an email, and past platform-signup transactional email credentials are not marketing consent. Do not treat `email.delivered` as a conversion or proof of provider charges.

## Common safety / A00 release checklist

- Number and register **M3 → M4 → M5** forward-only after reviewing canonical migration ledger and active deployment. Never mutate numbered historical migrations or apply candidates to production without explicit authorization.
- Confirm dedicated marketing writer is not `ozzyl_app`, owner DB role or finance writer; prove FORCE RLS, shop isolation, immutable consent/STOP/event evidence, database-clock rate/budget fence, and a single `send_started_at` per lease.
- Restore rehearsal, 20+ concurrent workers, cancellation/STOP races, expired/unknown leases, signed webhook replay, owner-only reports, Web real auth, **actual Capacitor Android** acceptance, and backup/recovery sign-off remain A00/operator gates.
- Marketing conversions stay **null** until a database-enforced immutable mapping from campaign/creative (or verified redemption) to the original posted invoice and any refund/void is available. Do not derive conversions from delivery, visits, new purchases, phone matches, or temporal proximity.
- Marketing **actual provider cost stays null** until independent provider billing reconciliation with complete job/event coverage; `0` is not a truthful substitute for missing evidence.
- Keep channel-specific templates, opt-in, operator approval, budget and `G11_REAL_MARKETING_SEND` OFF. No real WhatsApp/SMS/Email messages are authorized by this branch.

## Exact source references

- Meta WhatsApp documentation: https://developers.facebook.com/documentation/business-messaging/whatsapp/overview
- Meta template status/category: https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/
- Meta HTTPS webhook framework: https://developers.facebook.com/docs/graph-api/webhooks/
- Resend event notifications: https://resend.com/features/webhooks

**No provider credentials, external messages, production DDL or activation evidence are included.**
