# 05 — Smallest SaaS control-plane that works
V1 merchants need a store login, invited cashier access and a server-enforced trial/active/suspended state. **No automated payment gateway**. Super Admin controls shop metadata, trial and renewal without seeing individual shop finances.

## Data
shop, owner membership, cashier memberships; plan(code, version), subscription(shop_id, status, trial_ends_at, paid_through, version), admin_change_audit(actor_id, reason, old/new, at). Optional manual payment claim field only after payment collection policy defined.

## Flow
Owner registers (verified email) -> store provisioned in one transaction -> owner assigned -> subscription starts trial -> owner invites cashier -> bill operations allowed while entitlement active. Platform admin may grant/extend a dated plan based on independently verified subscription payment, with reason/audit.
Expire: newly posted invoices denied at API, but owner can log in, view prior invoices, export and pay/renew. Do not delete merchant data instantly.
Super-admin platform page: list all shops, owner, created date, subscription plan/status, expiration, count of staff, last activity, manual renewal action/audit. No platform-admin right to read revenue or bill items without exceptional separately authorized support process.

## v1 limits
One shop/owner, configurable cashier count. No plan marketplace, custom billing portal, PSP callback, complex coupons, franchise hierarchy, automatic proration or complicated subscription finance ledger.
A payment screenshot never auto-activates a subscription. Manual renewal is admin action with audit, not client control.

## Subscription bypass prevention
- Client cannot disable entitlement by removing UI component; POST /bills checks effective status in backend every write.
- Owner cannot change paid_through or PLAN via tenant settings.
- Workers/cron merely reflect time; API compares server clock to effective expiry even when scheduled job fails.
- Staff access blocked when shop suspended while owner still has read/export privileges.
- Demo app can use synthetic data; never hardcode a shared master password for the public demo.

## Later additions
Payment gateway, webhook verification, automated renewals, coupons, usage and subscription analytics after core billing pilot. Use independent webhook idempotency and event ordering.

Source: https://docs.stripe.com/billing/subscriptions/webhooks (webhook pattern only; not selected BD PSP).
