-- A00 G11-M corrective ADDITIVE candidate ONLY, after proposed M3/M4/M5 and
-- immutable registered 100_pos_sms_restricted_roles.sql. NOT ADMITTED.
-- Do not edit historical 100 or numbered 240/241/242, and NEVER execute live
-- until separately reviewed + numbered, verified on installed exact lineage.
-- Marketing has no need to read unrestricted shops or memberships.
DO $g11_view_scope$
DECLARE v text;
BEGIN
  SELECT array_to_string(reloptions,',') INTO v
  FROM pg_class WHERE oid='public.pos_sms_owner_membership'::regclass
    AND relkind='v';
  IF v IS NULL OR position('security_barrier=true' in v)=0 THEN
    RAISE EXCEPTION 'G11_OWNER_VIEW_NOT_SECURITY_BARRIER' USING ERRCODE='42501';
  END IF;
  IF pg_has_role('ozzyl_app','ozzyl_marketing_writer','MEMBER') THEN
    RAISE EXCEPTION 'G11_MARKETING_APP_ROLE_ESCALATION' USING ERRCODE='42501';
  END IF;
END $g11_view_scope$;

-- Registered 100 created this SECURITY BARRIER owner-only view, scoped to
-- current app.shop_id. It excludes inactive/revoked/nonowner memberships.
GRANT SELECT ON public.pos_sms_owner_membership TO ozzyl_marketing_writer;

-- Preserve original draft-only invariants, use only the scoped current shop.
-- The trigger must still work as INVOKER with no raw control-plane access.
CREATE OR REPLACE FUNCTION public.g11_campaign_insert_owner()
RETURNS trigger LANGUAGE plpgsql AS $g11_owner$
BEGIN
  IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
    OR NOT EXISTS(SELECT 1 FROM public.pos_sms_owner_membership
      WHERE shop_id=NEW.shop_id AND user_id=NEW.created_by)
    OR NEW.state<>'DRAFT' OR NOT NEW.kill_switch
    OR NEW.activation_approved_at IS NOT NULL OR NEW.provider_approved_at IS NOT NULL
    OR NEW.reserved_minor<>0 OR NEW.spent_minor<>0 THEN
    RAISE EXCEPTION 'G11_CAMPAIGN_OWNER_DRAFT_ONLY' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $g11_owner$;

REVOKE SELECT ON public.shops,public.memberships FROM ozzyl_marketing_writer;

DO $g11_acl$
BEGIN
  IF has_table_privilege('ozzyl_marketing_writer','public.shops','SELECT')
    OR has_table_privilege('ozzyl_marketing_writer','public.memberships','SELECT')
    OR NOT has_table_privilege('ozzyl_marketing_writer','public.pos_sms_owner_membership','SELECT')
    OR pg_has_role('ozzyl_app','ozzyl_marketing_writer','MEMBER')
    OR has_any_column_privilege('ozzyl_marketing_writer','public.shops','UPDATE')
    OR has_any_column_privilege('ozzyl_marketing_writer','public.memberships','UPDATE')
  THEN RAISE EXCEPTION 'G11_MARKETING_OWNER_SCOPE_ACL_UNSAFE' USING ERRCODE='42501';
  END IF;
END $g11_acl$;
