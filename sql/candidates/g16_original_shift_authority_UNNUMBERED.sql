-- QA only. Requires original G16 finance and cash handover #17.
-- ACTIVE drawer state is exclusively written by authenticated canonical commands.
GRANT INSERT ON public.cash_shifts TO ozzyl_g16_shift_handover_writer;
GRANT UPDATE(status,closed_at,closed_by,closing_note,counted_cash_minor,expected_cash_minor,variance_minor,
 collected_cash_minor,cash_refunds_minor,cash_paid_out_minor,cash_topups_minor) ON public.cash_shifts TO ozzyl_g16_shift_handover_writer;
CREATE FUNCTION public.g16_guard_original_shift_authority() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
    AND current_user<>'ozzyl_g16_shift_handover_writer'
 THEN RAISE EXCEPTION 'G16_SHIFT_ORIGINAL_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER g16_original_shift_authority BEFORE INSERT OR UPDATE ON public.cash_shifts
 FOR EACH ROW EXECUTE FUNCTION public.g16_guard_original_shift_authority();
REVOKE ALL ON FUNCTION public.g16_guard_original_shift_authority() FROM PUBLIC,ozzyl_app;
-- Handover helpers are now private to the bound original commands.
REVOKE ALL ON FUNCTION public.g16_offer_cash_shift_handover(uuid,uuid,uuid,text,text,uuid),
 public.g16_accept_cash_shift_handover(uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,ozzyl_app;
CREATE FUNCTION public.g16_open_original_cash_shift(p_shop uuid,p_actor uuid,p_session text,p_role text,
 p_branch uuid,p_float bigint,p_source uuid)
 RETURNS TABLE(id uuid,opened_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE new_id uuid; new_at timestamptz;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_SHIFT_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,p_role,false);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SHIFT_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
 IF p_branch IS NULL OR p_float IS NULL OR p_float NOT BETWEEN 0 AND 9007199254740991
 THEN RAISE EXCEPTION 'G16_SHIFT_OPEN_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,p_branch,p_actor,p_role);
 INSERT INTO public.cash_shifts AS s(shop_id,cashier_user_id,opened_by,opening_float_minor,branch_id)
 VALUES(p_shop,p_actor,p_actor,p_float,p_branch) RETURNING s.id,s.opened_at INTO new_id,new_at;
 IF p_source IS NOT NULL THEN
   PERFORM public.g16_accept_cash_shift_handover(p_shop,p_source,new_id,p_actor,p_session,p_role);
 END IF;
 RETURN QUERY SELECT new_id,new_at;
END $$;
CREATE FUNCTION public.g16_close_original_cash_shift(p_shop uuid,p_shift uuid,p_actor uuid,p_session text,p_role text,
 p_counted bigint,p_note text,p_receiver uuid)
 RETURNS TABLE(closed_at timestamptz,expected_minor bigint,variance_minor bigint,collected_minor bigint,refunds_minor bigint,paid_out_minor bigint,topup_minor bigint,event_count bigint)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s record; ct numeric; rt numeric; pt numeric; tt numeric; expected numeric; n bigint; closed_time timestamptz;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_SHIFT_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,p_role,false);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SHIFT_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
 SELECT * INTO s FROM public.cash_shifts h WHERE h.shop_id=p_shop AND h.id=p_shift FOR UPDATE;
 IF NOT FOUND OR s.status<>'OPEN' OR s.branch_id IS NULL THEN RAISE EXCEPTION 'G16_SHIFT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 IF s.cashier_user_id<>p_actor AND p_role<>'OWNER' THEN RAISE EXCEPTION 'G16_SHIFT_ACTOR_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,s.branch_id,p_actor,p_role);
 IF p_counted IS NULL OR p_counted NOT BETWEEN 0 AND 9007199254740991 OR p_note IS NULL
 OR char_length(btrim(p_note)) NOT BETWEEN 5 AND 300
 OR (s.cashier_user_id<>p_actor AND char_length(btrim(p_note))<8)
 THEN RAISE EXCEPTION 'G16_SHIFT_CLOSE_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.cash_drawer_events e WHERE e.shop_id=p_shop AND e.shift_id=p_shift
 AND (e.branch_id IS DISTINCT FROM s.branch_id OR e.cashier_user_id IS DISTINCT FROM s.cashier_user_id))
 THEN RAISE EXCEPTION 'G16_SHIFT_EVENT_ORIGIN_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT coalesce(sum(amount_minor) FILTER(WHERE event_kind IN('CASH_SALE','CASH_COLLECTION')),0),
 coalesce(sum(amount_minor) FILTER(WHERE event_kind='CASH_REFUND'),0),
 coalesce(sum(amount_minor) FILTER(WHERE event_kind='CASH_PAID_OUT'),0),
 coalesce(sum(amount_minor) FILTER(WHERE event_kind='CASH_TOPUP'),0),count(*)
 INTO ct,rt,pt,tt,n FROM public.cash_drawer_events e WHERE e.shop_id=p_shop AND e.shift_id=p_shift;
 expected:=s.opening_float_minor+ct+tt-rt-pt;
 IF expected NOT BETWEEN 0 AND 9007199254740991 OR greatest(ct,rt,pt,tt)>9007199254740991
 THEN RAISE EXCEPTION 'G16_SHIFT_CLOSE_TOTAL_INVALID' USING ERRCODE='23514'; END IF;
 UPDATE public.cash_shifts h SET status='CLOSED',closed_at=clock_timestamp(),closed_by=p_actor,closing_note=btrim(p_note),
 counted_cash_minor=p_counted,expected_cash_minor=expected::bigint,variance_minor=(p_counted-expected)::bigint,
 collected_cash_minor=ct::bigint,cash_refunds_minor=rt::bigint,cash_paid_out_minor=pt::bigint,cash_topups_minor=tt::bigint
 WHERE h.shop_id=p_shop AND h.id=p_shift AND h.status='OPEN' RETURNING h.closed_at INTO closed_time;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SHIFT_CLOSE_RACE' USING ERRCODE='23514'; END IF;
 IF p_receiver IS NOT NULL THEN
   PERFORM public.g16_offer_cash_shift_handover(p_shop,p_shift,p_actor,p_session,p_role,p_receiver);
 END IF;
 RETURN QUERY SELECT closed_time,expected::bigint,(p_counted-expected)::bigint,ct::bigint,rt::bigint,pt::bigint,tt::bigint,n;
END $$;
REVOKE ALL ON FUNCTION public.g16_open_original_cash_shift(uuid,uuid,text,text,uuid,bigint,uuid),
 public.g16_close_original_cash_shift(uuid,uuid,uuid,text,text,bigint,text,uuid) FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.g16_open_original_cash_shift(uuid,uuid,text,text,uuid,bigint,uuid) OWNER TO ozzyl_g16_shift_handover_writer;
ALTER FUNCTION public.g16_close_original_cash_shift(uuid,uuid,uuid,text,text,bigint,text,uuid) OWNER TO ozzyl_g16_shift_handover_writer;
GRANT EXECUTE ON FUNCTION public.g16_open_original_cash_shift(uuid,uuid,text,text,uuid,bigint,uuid),
 public.g16_close_original_cash_shift(uuid,uuid,uuid,text,text,bigint,text,uuid) TO ozzyl_app;
