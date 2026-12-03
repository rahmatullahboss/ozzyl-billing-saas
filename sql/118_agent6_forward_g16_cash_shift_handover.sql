-- G16 Finance candidate: original drawer continuity evidence. Not numbered/admitted.
-- A00/MIG-P0 must reserve a forward-only migration number after combined review.
-- The existing cash_shifts remains the sole physical drawer authority.
-- Dedicated NOLOGIN writer; no generic application-role metadata DML.
DO $role$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_shift_handover_writer') THEN
  CREATE ROLE ozzyl_g16_shift_handover_writer NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
 END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_shift_handover_writer' AND (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member WHERE r.rolname='ozzyl_g16_shift_handover_writer')
 THEN RAISE EXCEPTION 'G16_SHIFT_HANDOVER_WRITER_ROLE_UNSAFE'; END IF;
END $role$;
GRANT USAGE ON SCHEMA public TO ozzyl_g16_shift_handover_writer;
GRANT EXECUTE ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean),public.g16_lock_active_branch(uuid,uuid,uuid,text) TO ozzyl_g16_shift_handover_writer;
GRANT SELECT ON public.g16_shop_authority,public.cash_shifts,public.cash_drawer_events TO ozzyl_g16_shift_handover_writer;
GRANT SELECT(shop_id,user_id,role,active,invite_revoked_at) ON public.memberships TO ozzyl_g16_shift_handover_writer;
-- Lock-only privileges on the two authority rows. Functions never UPDATE them.
GRANT UPDATE(epoch) ON public.g16_shop_authority TO ozzyl_g16_shift_handover_writer;
GRANT UPDATE(active) ON public.memberships TO ozzyl_g16_shift_handover_writer;
CREATE TABLE public.g16_cash_shift_handover_offers (
  shop_id uuid NOT NULL REFERENCES public.shops(id),
  source_shift_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  offered_by uuid NOT NULL REFERENCES public.users(id),
  receiver_user_id uuid NOT NULL REFERENCES public.users(id),
  counted_minor bigint NOT NULL CHECK(counted_minor BETWEEN 0 AND 9007199254740991),
  offered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,source_shift_id),
  FOREIGN KEY(shop_id,source_shift_id) REFERENCES public.cash_shifts(shop_id,id),
  FOREIGN KEY(shop_id,branch_id) REFERENCES public.branches(shop_id,id)
);
CREATE TABLE public.g16_cash_shift_handover_receipts (
  shop_id uuid NOT NULL,
  source_shift_id uuid NOT NULL,
  destination_shift_id uuid NOT NULL,
  accepted_by uuid NOT NULL REFERENCES public.users(id),
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,source_shift_id),
  UNIQUE(shop_id,destination_shift_id),
  CHECK(source_shift_id<>destination_shift_id),
  FOREIGN KEY(shop_id,source_shift_id) REFERENCES public.g16_cash_shift_handover_offers(shop_id,source_shift_id),
  FOREIGN KEY(shop_id,destination_shift_id,accepted_by) REFERENCES public.cash_shifts(shop_id,id,cashier_user_id)
);
ALTER TABLE public.g16_cash_shift_handover_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_cash_shift_handover_offers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.g16_cash_shift_handover_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_cash_shift_handover_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY g16_drawer_offer_shop ON public.g16_cash_shift_handover_offers
  USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY g16_drawer_receipt_shop ON public.g16_cash_shift_handover_receipts
  USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.g16_cash_shift_handover_offers,public.g16_cash_shift_handover_receipts FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.g16_cash_shift_handover_offers,public.g16_cash_shift_handover_receipts TO ozzyl_app;
GRANT SELECT,INSERT ON public.g16_cash_shift_handover_offers,public.g16_cash_shift_handover_receipts TO ozzyl_g16_shift_handover_writer;
CREATE FUNCTION public.g16_cash_shift_handover_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  RAISE EXCEPTION 'G16_SHIFT_HANDOVER_IMMUTABLE' USING ERRCODE='23514';
END $$;
CREATE TRIGGER g16_cash_shift_offer_immutable BEFORE UPDATE OR DELETE ON public.g16_cash_shift_handover_offers
  FOR EACH ROW EXECUTE FUNCTION public.g16_cash_shift_handover_immutable();
CREATE TRIGGER g16_cash_shift_receipt_immutable BEFORE UPDATE OR DELETE ON public.g16_cash_shift_handover_receipts
  FOR EACH ROW EXECUTE FUNCTION public.g16_cash_shift_handover_immutable();
CREATE FUNCTION public.g16_offer_cash_shift_handover(p_shop uuid,p_source uuid,p_actor uuid,p_session text,p_role text,p_receiver uuid)
  RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_source record; v_receiver_role text;
BEGIN
  IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid THEN
    RAISE EXCEPTION 'G16_SHIFT_HANDOVER_CONTEXT_DENIED' USING ERRCODE='42501';
  END IF;
  PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,p_role,false);
  PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_SHIFT_HANDOVER_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
  SELECT id,branch_id,status,closed_by,counted_cash_minor,closed_at,cashier_user_id,xmin::text AS original_xid
    INTO v_source FROM public.cash_shifts WHERE shop_id=p_shop AND id=p_source;
  IF NOT FOUND OR v_source.original_xid IS DISTINCT FROM pg_current_xact_id()::text OR v_source.status<>'CLOSED' OR v_source.closed_by IS DISTINCT FROM p_actor
    OR v_source.branch_id IS NULL OR v_source.counted_cash_minor IS NULL
    OR (v_source.cashier_user_id<>p_actor AND p_role<>'OWNER') THEN
    RAISE EXCEPTION 'G16_SHIFT_HANDOVER_SOURCE_INVALID' USING ERRCODE='23514';
  END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_source.branch_id,p_actor,p_role);
  SELECT role INTO v_receiver_role FROM public.memberships
    WHERE shop_id=p_shop AND user_id=p_receiver AND active=true AND invite_revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_SHIFT_HANDOVER_RECEIVER_DENIED' USING ERRCODE='42501'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_source.branch_id,p_receiver,v_receiver_role);
  INSERT INTO public.g16_cash_shift_handover_offers(shop_id,source_shift_id,branch_id,offered_by,receiver_user_id,counted_minor)
    VALUES(p_shop,p_source,v_source.branch_id,p_actor,p_receiver,v_source.counted_cash_minor);
  RETURN p_source;
END $$;
CREATE FUNCTION public.g16_accept_cash_shift_handover(p_shop uuid,p_source uuid,p_destination uuid,p_actor uuid,p_session text,p_role text)
  RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_offer record; v_destination record;
BEGIN
  IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid THEN
    RAISE EXCEPTION 'G16_SHIFT_HANDOVER_CONTEXT_DENIED' USING ERRCODE='42501';
  END IF;
  PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,p_role,false);
  PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_SHIFT_HANDOVER_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
  SELECT * INTO v_offer FROM public.g16_cash_shift_handover_offers WHERE shop_id=p_shop AND source_shift_id=p_source;
  IF NOT FOUND OR v_offer.receiver_user_id IS DISTINCT FROM p_actor THEN
    RAISE EXCEPTION 'G16_SHIFT_HANDOVER_RECEIVER_DENIED' USING ERRCODE='42501';
  END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_offer.branch_id,p_actor,p_role);
  SELECT id,branch_id,status,opened_by,cashier_user_id,opening_float_minor,opened_at,xmin::text AS original_xid
    INTO v_destination FROM public.cash_shifts WHERE shop_id=p_shop AND id=p_destination;
  IF NOT FOUND OR v_destination.original_xid IS DISTINCT FROM pg_current_xact_id()::text OR v_destination.status<>'OPEN'
    OR v_destination.opened_by IS DISTINCT FROM p_actor OR v_destination.cashier_user_id IS DISTINCT FROM p_actor
    OR v_destination.branch_id IS DISTINCT FROM v_offer.branch_id
    OR v_destination.opening_float_minor IS DISTINCT FROM v_offer.counted_minor
    OR v_destination.opened_at<v_offer.offered_at
    OR EXISTS(SELECT 1 FROM public.cash_drawer_events WHERE shop_id=p_shop AND shift_id=p_destination) THEN
    RAISE EXCEPTION 'G16_SHIFT_HANDOVER_DESTINATION_INVALID' USING ERRCODE='23514';
  END IF;
  INSERT INTO public.g16_cash_shift_handover_receipts(shop_id,source_shift_id,destination_shift_id,accepted_by)
    VALUES(p_shop,p_source,p_destination,p_actor);
  RETURN p_source;
END $$;
REVOKE ALL ON FUNCTION public.g16_offer_cash_shift_handover(uuid,uuid,uuid,text,text,uuid) FROM PUBLIC,ozzyl_app;
REVOKE ALL ON FUNCTION public.g16_accept_cash_shift_handover(uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.g16_offer_cash_shift_handover(uuid,uuid,uuid,text,text,uuid) OWNER TO ozzyl_g16_shift_handover_writer;
ALTER FUNCTION public.g16_accept_cash_shift_handover(uuid,uuid,uuid,uuid,text,text) OWNER TO ozzyl_g16_shift_handover_writer;
REVOKE ALL ON FUNCTION public.g16_cash_shift_handover_immutable() FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_offer_cash_shift_handover(uuid,uuid,uuid,text,text,uuid) TO ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_accept_cash_shift_handover(uuid,uuid,uuid,uuid,text,text) TO ozzyl_app;
