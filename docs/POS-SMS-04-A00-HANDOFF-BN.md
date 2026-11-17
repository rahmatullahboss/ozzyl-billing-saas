# POS-SMS-04 — A00 Integration & Activation Handoff

Date: 2026-11-16 | GitHub Issue #48 | Repository: rahmatullahboss/ozzyl-billing-saas
Task branch: task/pos-sms-04-transactional-20261116
Base origin/main: 31d8e757a5f545039977db9cd517b646f4298dfc

## Outcome

**Isolated candidate implemented; integration and production activation HOLD.**
No production message sending, cron registration, live DB migration, main merge, or independent deployment. A00 is the sole final integration owner.

Existing G11 marketing campaign worker, signed WhatsApp delivery, consent, schedule, G11 inbound SMS HMAC webhook and provider boundary were audited. G11 promotional opt-ins and campaign delivery jobs must NOT be reused as transactional SMS authorization. Only the generic verified-signature and leased-dispatch patterns may be reused after matching the actual provider's documented protocol.

Neighbour branches inspected:
- POS-EMI-01: task/pos-emi-01-backend-20261115 (inspected HEAD cfbbcfde), showroom-emi-repository.ts and unnumbered EMI migration.
- POS-INVOICE-03: task/pos-invoice-03-secure-digital-20261115 (inspected HEAD 983f4c71), customer-invoice-routes.ts/token and hash-only public invoice capability.
- G11 campaign: g11-durable-worker.ts, g11-signed-delivery.ts, g11-sms-webhook-routes.ts. Existing SMS webhook accepts inbound marketing SMS; it does NOT document outbound transactional SMS delivery receipts.

## Candidate files

- shared/pos-transactional-sms.ts — seven events; Bengali and English defaults; Asia/Dhaka date math; exact poisha, shop/source/event dedupe, safe phone format, due eligibility.
- src/pos-transactional-sms.ts — transactional outbox enqueue hooks, bounded scheduled due scan, lease/fencing, per-shop rate/cost hold, sandbox-only provider dispatch, signed-receipt persistence service, replay checks, owner resend and history.
- src/pos-transactional-sms-routes.ts — owner-scoped settings, explicit customer consent record, usage, failed/unknown queue, invoice and EMI histories, manual resend. Intentionally NOT registered with live Fastify.
- sql/candidates/pos_sms_04_forward_only_UNNUMBERED.sql — settings, customer opt-in/suppression, PostgreSQL outbox, attempts, signed delivery evidence, RLS and composite FKs.
- tests/pos-transactional-sms.test.ts, tests/pos-transactional-sms-worker.test.ts and tests/pos-transactional-sms-scheduler.test.ts — pure, fake-provider and repeated-scheduler safety tests.

## Event transaction integration contract

1. Sale: the canonical authorized checkout transaction calls enqueueSaleConfirmation(tx,shopId,invoiceId) after POSTED invoice write and before COMMIT. Rollback must roll back the queue. No SMS for draft, rejected checkout, cancelled or anonymous/unlinked customer.
2. Collection: the existing invoice_payments writer calls enqueuePaymentReceipt(tx,shopId,invoiceId,paymentId) inside the same transaction. Exclude internal/exchange credits after canonical evidence review; duplicate source events dedupe.
3. Completion: after verified zero outstanding and active, non-voided EMI reconciliation, enqueueEmiCompletion(tx,shopId,invoiceId,planId,revision,true). No second payment/financial writer.
4. Due scheduler: reuse the existing safe scheduled infrastructure. For each approved shop, call schedulePosEmiReminders(tx,shopId,readEmiPlan,now) once daily in Asia/Dhaka, and permit repeated execution. Supports due, optional 3-day/1-day early, optional next-day overdue. Dedupes by shop, invoice, event, plan revision, installment and due date. At send time recheck canonical remaining due, plan revision, returns/refunds, invoice status, phone hash, consent and suppression. Old plan revisions suppress.
5. Sender: use runPosSmsSandboxOnce ONLY for disposable test environment. It requires NODE_ENV=test and POS_SMS_SANDBOX=YES. Lease and provider outcome finalization are separate DB transactions; no network during DB transaction. Accepted API response -> AWAITING_RECEIPT, NOT delivered. Transport ambiguity/expired lease -> UNKNOWN_ACCEPTANCE and NO automatic resend. Max 5 confirmed retryable failures with bounded backoff.
6. Provider receipt: A00 must write verified provider-specific HTTP callback signature, raw-body verification, timestamp/replay and unique account binding BEFORE calling recordPosSmsVerifiedDelivery. Signed SENT is not delivered. Signed DELIVERED + matched provider message/account qualifies as delivered. Duplicate event-id and tampered payload detected. Never trust a raw request field named verified.
7. Owner routes: register registerPosTransactionalSmsRoutes only after existing session/CSRF/active shop membership/subscription safety hooks and creation of a dedicated scoped SMS writer. Do not bypass OWNER; API settings deliberately cannot turn live sending ON.

## Configuration contract

- Runtime QA: NODE_ENV=test + POS_SMS_SANDBOX=YES; otherwise sandbox runner disabled. No live transport implementation included.
- POS_SMS_PHONE_HMAC_KEY: dedicated >=32-byte backend secret; store HMAC snapshot only; rotate with a documented queued-recipient migration. Never log secrets, link tokens or PII.
- pos_sms_settings.enabled: FALSE by default. Activation not exposed to owner settings API.
- sender_identity, approved_provider, approved_provider_account, provider_approved_at, sender_approved_at, shop_authorized_at: require independently verified sender registration, provider contract, unique shop binding and shop authorization. No UI-entered claim alone is approval.
- language: bn/en; overrides keys language:event; approved placeholders [Shop Name], [Invoice No], [Amount], [Date], [Secure Link].
- early_3_days, early_1_day, overdue_enabled: OFF by default.
- max_per_hour, max_per_day: configurable shop-specific caps, global database advisory lock per shop.
- monthly_cost_cap_minor: 0 means blocked. Accepted messages with unknown billable cost halt further dispatch pending reconciliation; unknown costs MUST NOT be misreported as zero. An approved Unicode segment-price reservation model is still needed for practical production.
- pos_sms_suppressions: per-shop explicit transactional consent, evidence reference, timestamp, opt-out reason. Missing/withdrawn evidence means suppress. Do not reuse promotional G11 consent.
- issueInvoiceLink(tx,shopId,invoiceId): A00-provided POS-INVOICE-03 adapter must generate fresh HTTPS link inside scoped transaction, store only token hash in its approved share table, return URL only in memory. MUST NOT revoke prior sent links, and must enforce expiration/revocation. The queue stores NO bearer URL.
- Provider-specific API key, sender ID, delivery-status webhook secret, tariff/segmentation, DLT/registration where applicable, STOP workflow, sender rate policy and certified account bindings are NOT configured.

## Migration/permissions and integration blockers

- [ ] Source-review POS-EMI-01 and POS-INVOICE-03; merge in proper dependency order. A00 reserves an unused forward-only SQL migration number and registers checksum in migration manifest. The candidate SQL references showroom_emi_plans and must follow EMI migration. No existing numbered SQL rewrite.
- [ ] Prove the candidate DDL and migrations on a fresh disposable PostgreSQL 18 schema, replay and apply through the actual migrator. FORCE RLS and two-shop isolation. Normal ozzyl_app must only SELECT and INSERT initial outbox columns; it must not UPDATE delivery status or INSERT receipts. Operator provisions separate narrow scoped dispatcher/owner writer role with no global financial permissions.
- [ ] Implement canonical post-invoice, canonical collected-payment, settled-EMI transaction hooks. Keep exactly one invoice, stock, payment and refund engine. Test refunds, partial returns, reschedule and cancellation before all reminders.
- [ ] Verify invoice.customer_id linkage, persistent verified recipient number, separate consent/legal disclosure and on-phone-change suppression. A00 should certify customer verification and shop subscription authorization.
- [ ] Adapt existing digital invoice token issuance WITHOUT revoking previous valid links, and define TTL/reissue for links after expiration. Do not persist SMS plaintext/bearer URL in logs, jobs, audit or analytics.
- [ ] Register owner Fastify routes with existing auth/CSRF and add shared React/Capacitor owner settings, message history, failed queue and resend controls without a second Android app or billing page.
- [ ] Build provider-specific signed webhook and actual approved gateway adapter ONLY after external provider account, sender identity, delivery callback contract, consent and shop opt-in. Add provider price / Unicode segmentation reservation and cost-ledger reconciliation. Do not infer Delivered from HTTP 200.
- [ ] Execute actual PG18 concurrency, RLS, signed callback replay, shop isolation, repeated scheduler, changed phone, unsubscribe, date boundary, restart, cost caps and official checkout/EMI tests on exact integrated SHA. Add focused Fastify browser and Capacitor smoke.
- [ ] A00 alone approves merge and possible deployment. Live SMS remains OFF until verified authorization; this task requests NO independent deployment or live SMS sending.

## QA evidence

Code copied from the GitHub task branch to a separate, non-agent local QA scratch directory, using local installed repository dependencies. No GitHub Actions, CI or production data.
- Pure policy test: 9/9 PASS (Asia/Dhaka date boundaries, phone, bilingual templates, minor units, dedupe, cancelled/paid/return/phone suppression).
- Fake worker/provider tests: 7/7 PASS (acceptance versus delivery, repeated dispatch, duplicate/tampered callbacks, phone/consent suppression, retryable/definitive failures, unknown-acceptance and sandbox-disable).
- Repeated Dhaka due-scheduler fake PostgreSQL test: 1/1 PASS (two executions create one deduped outbox entry).
- Focused isolated TypeScript typecheck for shared/source/routes/tests: PASS.
- PostgreSQL migration, real two-shop RLS, actual main invoice/EMI wiring, customer-link integration, end-to-end Fastify/React/Android: NOT RUN — blocked on A00 source integration and disposable PG fixture approval.
- Real SMS, customer data, production deployment: NOT PERFORMED.

**Scope warning:** This is a source candidate with tested policy and fake-provider behavior. It is NOT production-ready, NOT integrated into main and NOT an enabled SMS service.
