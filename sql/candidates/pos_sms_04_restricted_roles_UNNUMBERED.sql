-- POS-SMS-04 candidate only. A00 retains SQL numbering & role review.
-- Operator must supply separate LOGIN credentials after reviewing privilege
-- matrix; these roles are NOLOGIN placeholders, never active by this script.
DO $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_pos_sms_dispatcher') THEN
  CREATE ROLE ozzyl_pos_sms_dispatcher NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_pos_sms_admin') THEN
  CREATE ROLE ozzyl_pos_sms_admin NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
 END IF;
END $$;
-- Verify target roles are not superuser/bypass/creator at migration time.
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN
  ('ozzyl_pos_sms_dispatcher','ozzyl_pos_sms_admin')
  AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
 THEN RAISE EXCEPTION 'POS SMS privileged role rejected'; END IF;
END $$;
REVOKE ALL ON pos_sms_settings,pos_sms_suppressions,pos_sms_outbox,
 pos_sms_delivery_receipts,pos_sms_attempts
 FROM ozzyl_pos_sms_admin,ozzyl_pos_sms_dispatcher;
GRANT USAGE ON SCHEMA public TO ozzyl_pos_sms_admin,ozzyl_pos_sms_dispatcher;
-- Dedicated admin may only edit safe preference columns, never self-approve
-- provider/sender identity, set enabled=true or forged delivery.
GRANT SELECT,INSERT ON pos_sms_suppressions TO ozzyl_pos_sms_admin;
GRANT UPDATE(suppressed,consent_granted,consent_evidence_ref,
 consent_recorded_at,reason,updated_at,updated_by)
 ON pos_sms_suppressions TO ozzyl_pos_sms_admin;
GRANT SELECT ON pos_sms_settings TO ozzyl_pos_sms_admin;
GRANT INSERT(shop_id,language,early_3_days,early_1_day,
 overdue_enabled,max_per_hour,max_per_day,monthly_cost_cap_minor,
 template_overrides) ON pos_sms_settings TO ozzyl_pos_sms_admin;
GRANT UPDATE(language,early_3_days,early_1_day,overdue_enabled,
 max_per_hour,max_per_day,monthly_cost_cap_minor,template_overrides,
 updated_at) ON pos_sms_settings TO ozzyl_pos_sms_admin;
GRANT SELECT ON pos_sms_outbox TO ozzyl_pos_sms_admin;
GRANT INSERT(shop_id,invoice_id,customer_id,emi_plan_id,
 schedule_revision,installment_no,due_on,event_type,source_key,
 dedupe_key,phone_sha256,language,amount_minor,invoice_no)
 ON pos_sms_outbox TO ozzyl_pos_sms_admin;
GRANT INSERT(shop_id,user_id,action,target_id,detail) ON audit_events
 TO ozzyl_pos_sms_admin;
GRANT SELECT ON shops,customers,memberships TO ozzyl_pos_sms_admin;
-- The dispatch role can lease/complete QUEUED rows, read canonical
-- invoice/EMI evidence, create hashed share tokens and persist SIGNED
-- provider callbacks. It cannot change consent or a store's approval.
GRANT SELECT ON pos_sms_settings,pos_sms_suppressions,pos_sms_outbox,
 pos_sms_delivery_receipts,pos_sms_attempts
 TO ozzyl_pos_sms_dispatcher;
GRANT UPDATE(state,lease_token,lease_until,attempts,updated_at,
 last_error_code,next_attempt_at,provider_account_ref,
 provider_message_ref,accepted_at,delivered_at,completed_at,
 actual_cost_minor) ON pos_sms_outbox TO ozzyl_pos_sms_dispatcher;
GRANT INSERT(shop_id,job_id,attempt,result,code)
 ON pos_sms_attempts TO ozzyl_pos_sms_dispatcher;
GRANT INSERT(shop_id,job_id,provider_account_ref,provider_event_id,
 payload_digest,provider_status,signature_verified,cost_minor)
 ON pos_sms_delivery_receipts TO ozzyl_pos_sms_dispatcher;
GRANT SELECT ON shops,customers,invoices,invoice_payments,
 invoice_order_returns,invoice_order_partial_returns,refund_records,
 showroom_emi_plans,showroom_emi_revisions,showroom_emi_installments,
 customer_invoice_shares
 TO ozzyl_pos_sms_dispatcher;
GRANT INSERT(shop_id,invoice_id,token_hash,created_by,created_at,expires_at)
 ON customer_invoice_shares TO ozzyl_pos_sms_dispatcher;
-- Do not grant either role mutation of posted invoices, payments, refunds,
-- stock, membership, message settings approval flags, or G11 campaigns.
-- A00 must verify actual FORCE RLS on all new tables and all referenced
-- canonical tables, effective role permissions, and tenant negative tests.
