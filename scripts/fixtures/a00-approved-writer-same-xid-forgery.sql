-- Disposable-only QA probe. NEVER referenced by registered or proposed migrations.
-- Entire function is ephemeral on one isolated local PG18, with app session and
-- true trusted current_user. It is dropped after test. No Production DML.
CREATE FUNCTION public.__QA_FN__(
 p_shop uuid,p_return uuid,p_invoice uuid,p_line uuid,p_actor uuid,
 p_recv_boxes uuid[],p_rel_boxes uuid[],p_damaged uuid[],p_mode text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $probe$
DECLARE v_count integer;v_events integer;
BEGIN
 IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
    OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'A00_QA_PRINCIPAL_INVALID' USING ERRCODE='42501'; END IF;
 IF p_mode='IDENTITY' THEN RETURN current_user||':'||session_user; END IF;
 IF p_mode NOT IN('FORGE','STAGE') THEN RAISE EXCEPTION 'A00_QA_BAD_MODE' USING ERRCODE='23514'; END IF;
 IF (SELECT count(*) FROM public.electronics_serial_units u
     JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=u.shop_id AND u.id=ANY(g.unit_ids)
     WHERE u.shop_id=p_shop AND g.invoice_line_id=p_line AND g.container_id=ANY(p_recv_boxes)
       AND u.state='DELIVERED')<>4
    OR (SELECT count(*) FROM public.electronics_serial_units u
     JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=u.shop_id AND u.id=ANY(g.unit_ids)
     WHERE u.shop_id=p_shop AND g.invoice_line_id=p_line AND g.container_id=ANY(p_rel_boxes)
       AND u.state='ALLOCATED')<>2
 THEN RAISE EXCEPTION 'A00_QA_WRONG_ORIGINAL_MEMBER_FIXTURE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.invoice_order_partial_return_lines(
   shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,
   unhanded_quantity,received_quantity,released_pieces,restocked_pieces,
   credit_minor,inspected,restockable,damaged_unit_ids)
 VALUES(p_shop,p_return,p_invoice,p_line,3,1,2,2,2,600,true,true,p_damaged);
 INSERT INTO public.electronics_serial_partial_return_units(
   shop_id,partial_return_id,invoice_line_id,unit_id,container_id,
   handover_line_id,action,actor_user_id)
 SELECT u.shop_id,p_return,p_line,u.id,g.container_id,u.handover_line_id,'RECEIVED',p_actor
 FROM public.electronics_serial_units u
 JOIN public.electronics_serial_pack_invoice_groups g
 ON g.shop_id=u.shop_id AND u.id=ANY(g.unit_ids) AND g.invoice_line_id=p_line
 WHERE u.shop_id=p_shop AND g.container_id=ANY(p_recv_boxes) AND u.state='DELIVERED';
 INSERT INTO public.electronics_serial_partial_return_units(
   shop_id,partial_return_id,invoice_line_id,unit_id,container_id,
   handover_line_id,action,actor_user_id)
 SELECT u.shop_id,p_return,p_line,u.id,g.container_id,NULL,'RELEASED',p_actor
 FROM public.electronics_serial_units u
 JOIN public.electronics_serial_pack_invoice_groups g
 ON g.shop_id=u.shop_id AND u.id=ANY(g.unit_ids) AND g.invoice_line_id=p_line
 WHERE u.shop_id=p_shop AND g.container_id=ANY(p_rel_boxes) AND u.state='ALLOCATED';
 SELECT count(*) INTO v_count FROM public.electronics_serial_partial_return_units q
 WHERE q.shop_id=p_shop AND q.partial_return_id=p_return
   AND q.xmin::text=pg_current_xact_id()::text;
 IF v_count<>6 THEN RAISE EXCEPTION 'A00_QA_FORGED_Q_ROWS_NOT_COMPLETE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.electronics_serial_events(
   shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,
   order_partial_return_id,note)
 SELECT q.shop_id,q.unit_id,'RETURNED',p_line,q.handover_line_id,p_actor,p_return,
   'A00 forged same-XID RETURNED'
 FROM public.electronics_serial_partial_return_units q
 WHERE q.shop_id=p_shop AND q.partial_return_id=p_return AND q.action='RECEIVED';
 INSERT INTO public.electronics_serial_events(
   shop_id,unit_id,event_type,invoice_line_id,actor_user_id,
   order_partial_return_id,note)
 SELECT q.shop_id,q.unit_id,'RESTOCKED',p_line,p_actor,p_return,
   'A00 forged same-XID RESTOCKED'
 FROM public.electronics_serial_partial_return_units q
 WHERE q.shop_id=p_shop AND q.partial_return_id=p_return AND q.action='RECEIVED'
   AND NOT(q.unit_id=ANY(p_damaged));
 INSERT INTO public.electronics_serial_events(
   shop_id,unit_id,event_type,invoice_line_id,actor_user_id,
   order_partial_return_id,note)
 SELECT q.shop_id,q.unit_id,'RELEASED',p_line,p_actor,p_return,
   'A00 forged same-XID RELEASED'
 FROM public.electronics_serial_partial_return_units q
 WHERE q.shop_id=p_shop AND q.partial_return_id=p_return AND q.action='RELEASED';
 SELECT count(*) INTO v_events FROM public.electronics_serial_events e
 WHERE e.shop_id=p_shop AND e.order_partial_return_id=p_return
   AND e.xmin::text=pg_current_xact_id()::text;
 IF v_events<>8 THEN RAISE EXCEPTION 'A00_QA_FORGED_EVENT_ROWS_NOT_COMPLETE' USING ERRCODE='23514'; END IF;
 IF p_mode='STAGE' THEN RETURN 'A00_QA_SIX_Q_EIGHT_EVENTS_STAGED'; END IF;
 -- The security boundary is the absent genuine original signed financial,
 -- stock, reservation and custody event graph. Actual custody UPDATE must deny.
 UPDATE public.electronics_serial_units u SET state='RETURN_QUARANTINE'
 FROM public.electronics_serial_partial_return_units q
 WHERE q.shop_id=u.shop_id AND q.unit_id=u.id AND q.partial_return_id=p_return
   AND q.action='RECEIVED' AND NOT(q.unit_id=ANY(p_damaged))
   AND u.state='DELIVERED';
 RAISE EXCEPTION 'A00_QA_FORGERY_UNEXPECTEDLY_PASSED_CUSTODY' USING ERRCODE='XX000';
END $probe$;