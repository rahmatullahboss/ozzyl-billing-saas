-- Disposable-only QA probe. NEVER referenced by registered or proposed migrations.
-- Entire function is ephemeral on one isolated local PG18, with app session and
-- true trusted current_user. It is dropped after test. No Production DML.
CREATE FUNCTION public.__QA_FN__(
 p_shop uuid,p_return uuid,p_invoice uuid,p_line uuid,p_actor uuid,
 p_recv_boxes uuid[],p_rel_boxes uuid[],p_damaged uuid[],p_mode text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $probe$
DECLARE v_count integer;v_events integer;v_line record;v_product record;v_loc record;v_move uuid;v_restored bigint;v_released bigint;v_q record;
BEGIN
 IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
    OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'A00_QA_PRINCIPAL_INVALID' USING ERRCODE='42501'; END IF;
 IF p_mode='IDENTITY' THEN RETURN current_user||':'||session_user; END IF;
 IF p_mode NOT IN('FORGE','STAGE','FORGE_FULL') THEN RAISE EXCEPTION 'A00_QA_BAD_MODE' USING ERRCODE='23514'; END IF;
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
 IF p_mode<>'FORGE_FULL' THEN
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
 END IF;
 IF p_mode='STAGE' THEN RETURN 'A00_QA_SIX_Q_EIGHT_EVENTS_STAGED'; END IF;
 IF p_mode='FORGE_FULL' THEN
  -- Complete the fake graph with the same financial/stock side effects as the
  -- original writer. If the deferred guards accept this, the transaction is
  -- a genuine approved-writer same-XID provenance bypass.
  SELECT * INTO v_line FROM public.invoice_lines WHERE shop_id=p_shop AND id=p_line;
  SELECT * INTO v_product FROM public.catalog_products WHERE shop_id=p_shop AND id=v_line.product_id FOR UPDATE;
  SELECT * INTO v_loc FROM public.location_stock WHERE shop_id=p_shop AND product_id=v_line.product_id AND location_id=v_line.source_location_id FOR UPDATE;
  SELECT restocked_pieces,released_pieces INTO v_restored,v_released
    FROM public.invoice_order_partial_return_lines
    WHERE shop_id=p_shop AND partial_return_id=p_return AND invoice_line_id=p_line;
  IF NOT FOUND OR v_restored<=0 OR v_released<=0 OR v_loc.reserved_base<v_released THEN
    RAISE EXCEPTION 'A00_QA_FULL_FORGE_FIXTURE_INVALID' USING ERRCODE='23514';
  END IF;
  UPDATE public.location_stock
    SET physical_base=physical_base+v_restored,reserved_base=reserved_base-v_released,revision=revision+1
    WHERE shop_id=p_shop AND product_id=v_line.product_id AND location_id=v_line.source_location_id;
  UPDATE public.catalog_products
    SET stock_on_hand=stock_on_hand+v_restored,reserved_pieces=reserved_pieces-v_released,updated_at=now()
    WHERE shop_id=p_shop AND id=v_line.product_id;
  UPDATE public.invoice_lines SET reserved_pieces=reserved_pieces-v_released
    WHERE shop_id=p_shop AND id=p_line;
  DELETE FROM public.line_location_reservations
    WHERE shop_id=p_shop AND invoice_line_id=p_line AND reserved_base=v_released;
  IF NOT FOUND THEN
    UPDATE public.line_location_reservations SET reserved_base=reserved_base-v_released
      WHERE shop_id=p_shop AND invoice_line_id=p_line AND reserved_base>v_released;
    IF NOT FOUND THEN RAISE EXCEPTION 'A00_QA_FULL_FORGE_RESERVATION_INVALID' USING ERRCODE='23514'; END IF;
  END IF;
  INSERT INTO public.location_stock_events(
    shop_id,location_id,product_id,source_kind,source_id,
    before_physical_base,delta_physical_base,after_physical_base,
    before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
  VALUES(p_shop,v_line.source_location_id,v_line.product_id,'RELEASE',
    md5(p_return::text||':'||p_line::text)::uuid,
    v_loc.physical_base,0,v_loc.physical_base,
    v_loc.reserved_base,-v_released,v_loc.reserved_base-v_released,p_actor);
  INSERT INTO public.stock_movements(
    shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,
    reason,invoice_line_id,order_partial_return_id,location_id)
  VALUES(p_shop,v_line.product_id,p_actor,'RETURN',v_restored,
    v_product.stock_on_hand,v_product.stock_on_hand+v_restored,
    'A00 forged complete same-XID partial return',p_line,p_return,v_line.source_location_id)
  RETURNING id INTO v_move;
  INSERT INTO public.location_stock_events(
    shop_id,location_id,product_id,source_kind,source_id,
    before_physical_base,delta_physical_base,after_physical_base,
    before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
  VALUES(p_shop,v_line.source_location_id,v_line.product_id,'RETURN',v_move,
    v_loc.physical_base,v_restored,v_loc.physical_base+v_restored,
    v_loc.reserved_base-v_released,0,v_loc.reserved_base-v_released,p_actor);
  FOR v_q IN
    SELECT q.unit_id,q.handover_line_id,q.action
    FROM public.electronics_serial_partial_return_units q
    WHERE q.shop_id=p_shop AND q.partial_return_id=p_return AND q.invoice_line_id=p_line
    ORDER BY q.unit_id
  LOOP
    IF v_q.action='RECEIVED' THEN
      IF v_q.unit_id=ANY(p_damaged) THEN
        UPDATE public.electronics_serial_units SET state='RETURN_NONSTOCK'
          WHERE shop_id=p_shop AND id=v_q.unit_id AND state='DELIVERED' AND invoice_line_id=p_line;
        IF NOT FOUND THEN RAISE EXCEPTION 'A00_QA_FULL_FORGE_DAMAGED_STATE_INVALID' USING ERRCODE='23514'; END IF;
        INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,order_partial_return_id,note)
        VALUES(p_shop,v_q.unit_id,'RETURNED',p_line,v_q.handover_line_id,p_actor,p_return,'A00 forged damaged return');
      ELSE
        UPDATE public.electronics_serial_units SET state='RETURN_QUARANTINE'
          WHERE shop_id=p_shop AND id=v_q.unit_id AND state='DELIVERED' AND invoice_line_id=p_line;
        IF NOT FOUND THEN RAISE EXCEPTION 'A00_QA_FULL_FORGE_RECEIVED_STATE_INVALID' USING ERRCODE='23514'; END IF;
        INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,order_partial_return_id,note)
        VALUES(p_shop,v_q.unit_id,'RETURNED',p_line,v_q.handover_line_id,p_actor,p_return,'A00 forged saleable return');
        UPDATE public.electronics_serial_units
          SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
          WHERE shop_id=p_shop AND id=v_q.unit_id AND state='RETURN_QUARANTINE' AND invoice_line_id=p_line;
        IF NOT FOUND THEN RAISE EXCEPTION 'A00_QA_FULL_FORGE_RESTOCK_STATE_INVALID' USING ERRCODE='23514'; END IF;
        INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,order_partial_return_id,note)
        VALUES(p_shop,v_q.unit_id,'RESTOCKED',p_line,p_actor,p_return,'A00 forged restock');
      END IF;
    ELSE
      UPDATE public.electronics_serial_units
        SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
        WHERE shop_id=p_shop AND id=v_q.unit_id AND state='ALLOCATED'
          AND invoice_line_id=p_line AND handover_line_id IS NULL;
      IF NOT FOUND THEN RAISE EXCEPTION 'A00_QA_FULL_FORGE_RELEASE_STATE_INVALID' USING ERRCODE='23514'; END IF;
      INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,order_partial_return_id,note)
      VALUES(p_shop,v_q.unit_id,'RELEASED',p_line,p_actor,p_return,'A00 forged release');
    END IF;
  END LOOP;
  SELECT count(*) INTO v_events FROM public.electronics_serial_events e
   WHERE e.shop_id=p_shop AND e.order_partial_return_id=p_return AND e.xmin::text=pg_current_xact_id()::text;
  IF v_events<>8 THEN RAISE EXCEPTION 'A00_QA_FULL_FORGE_EVENT_COUNT_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_serial_assert_custody_conservation(p_shop,v_line.product_id);
  RETURN 'A00_QA_FULL_FORGED_GRAPH_STAGED';
 END IF;
 -- The security boundary is the absent genuine original signed financial,
 -- stock, reservation and custody event graph. Actual custody UPDATE must deny.
 UPDATE public.electronics_serial_units u SET state='RETURN_QUARANTINE'
 FROM public.electronics_serial_partial_return_units q
 WHERE q.shop_id=u.shop_id AND q.unit_id=u.id AND q.partial_return_id=p_return
   AND q.action='RECEIVED' AND NOT(q.unit_id=ANY(p_damaged))
   AND u.state='DELIVERED';
 RAISE EXCEPTION 'A00_QA_FORGERY_UNEXPECTEDLY_PASSED_CUSTODY' USING ERRCODE='XX000';
END $probe$;