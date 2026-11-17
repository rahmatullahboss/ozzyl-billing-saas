-- POS-SMS-04 restricted authority boundary. Source-only until A00 release gates.
-- The migrator creates NOLOGIN permission groups, NEVER passwords or a sender.
-- A separately authorized operator must review/activate dedicated LOGIN roles.
DO $pos_sms_roles$
DECLARE r record; target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['ozzyl_pos_sms_admin','ozzyl_pos_sms_dispatcher'] LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=target) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',target);
    END IF;
    SELECT rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,
           rolreplication,rolbypassrls INTO r FROM pg_roles WHERE rolname=target;
    IF r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolcreatedb
       OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls THEN
      RAISE EXCEPTION 'POS_SMS_ROLE_ATTRIBUTES_UNSAFE: %',target USING ERRCODE='42501';
    END IF;
    IF pg_has_role('ozzyl_app',target,'MEMBER') THEN
      RAISE EXCEPTION 'POS_SMS_ROLE_MEMBERSHIP_UNSAFE: %',target USING ERRCODE='42501';
    END IF;
  END LOOP;
  IF pg_has_role('ozzyl_pos_sms_admin','ozzyl_pos_sms_dispatcher','MEMBER')
    OR pg_has_role('ozzyl_pos_sms_dispatcher','ozzyl_pos_sms_admin','MEMBER') THEN
    RAISE EXCEPTION 'POS_SMS_ROLE_CROSS_MEMBERSHIP_UNSAFE' USING ERRCODE='42501';
  END IF;
END $pos_sms_roles$;

-- shops and memberships are global control-plane tables WITHOUT tenant RLS.
-- NEVER grant raw SELECT on either to dedicated SMS roles. These default
-- definer views expose only current app.shop_id and only the fields needed.
-- security_barrier ensures caller predicates cannot be pushed before scoping.
CREATE VIEW pos_sms_shop_identity WITH (security_barrier=true) AS
  SELECT s.id,s.name FROM public.shops s
  WHERE s.id=NULLIF(current_setting('app.shop_id',true),'')::uuid;
CREATE VIEW pos_sms_owner_membership WITH (security_barrier=true) AS
  SELECT m.shop_id,m.user_id FROM public.memberships m
  WHERE m.shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid
    AND m.role='OWNER' AND m.active=true AND m.invite_revoked_at IS NULL;

REVOKE ALL ON pos_sms_shop_identity,pos_sms_owner_membership FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO ozzyl_pos_sms_admin,ozzyl_pos_sms_dispatcher;
GRANT SELECT ON pos_sms_shop_identity TO ozzyl_app,ozzyl_pos_sms_dispatcher;
GRANT SELECT ON pos_sms_owner_membership TO ozzyl_app,ozzyl_pos_sms_admin;
REVOKE ALL ON pos_sms_settings,pos_sms_suppressions,pos_sms_outbox,
 pos_sms_delivery_receipts,pos_sms_attempts
 FROM ozzyl_pos_sms_admin,ozzyl_pos_sms_dispatcher;

-- Owner preferences/consent only; neither role can self-approve live sending.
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
GRANT INSERT(shop_id,user_id,action,target_id,detail)
 ON audit_events TO ozzyl_pos_sms_admin;

-- The dispatcher can read only shop-scoped evidence, lease/complete queue
-- rows and record provider receipts. It cannot edit message approval/consent.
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
GRANT SELECT ON customers,invoices,invoice_payments,
 invoice_order_returns,invoice_order_partial_returns,refund_records,
 showroom_emi_plans,showroom_emi_revisions,showroom_emi_installments,
 customer_invoice_shares TO ozzyl_pos_sms_dispatcher;
GRANT INSERT(shop_id,invoice_id,token_hash,created_by,created_at,expires_at)
 ON customer_invoice_shares TO ozzyl_pos_sms_dispatcher;

-- Reject broad control-plane access, cross-domain writes and any role
-- that could bypass FORCE RLS. These assertions run in the migration Tx.
DO $pos_sms_acl$
BEGIN
  IF has_table_privilege('ozzyl_pos_sms_admin','public.memberships','SELECT')
    OR has_table_privilege('ozzyl_pos_sms_dispatcher','public.shops','SELECT')
    OR has_table_privilege('ozzyl_pos_sms_admin','public.invoices','UPDATE')
    OR has_table_privilege('ozzyl_pos_sms_dispatcher','public.invoices','UPDATE')
    OR has_table_privilege('ozzyl_pos_sms_admin','public.pos_sms_settings','UPDATE')
    OR has_column_privilege('ozzyl_pos_sms_admin','public.pos_sms_settings','enabled','UPDATE')
    OR has_column_privilege('ozzyl_pos_sms_admin','public.pos_sms_settings','sender_identity','UPDATE')
    OR has_column_privilege('ozzyl_pos_sms_dispatcher','public.pos_sms_settings','enabled','UPDATE')
    OR has_table_privilege('ozzyl_pos_sms_admin','public.pos_sms_delivery_receipts','INSERT')
    OR has_table_privilege('ozzyl_pos_sms_dispatcher','public.pos_sms_suppressions','UPDATE')
    OR EXISTS (
      SELECT 1 FROM pg_class WHERE relname IN
       ('pos_sms_settings','pos_sms_suppressions','pos_sms_outbox',
        'pos_sms_delivery_receipts','pos_sms_attempts',
        'customers','invoices','showroom_emi_plans','customer_invoice_shares')
      AND (NOT relrowsecurity OR NOT relforcerowsecurity)
    ) THEN
    RAISE EXCEPTION 'POS_SMS_ACL_OR_RLS_UNSAFE' USING ERRCODE='42501';
  END IF;
END $pos_sms_acl$;
