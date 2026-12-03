-- QA-only composition of #101 original moved/damaged supplier return and #102 located hold.
-- Preserve immutable local hold and both original supplier-return quantity lanes.
CREATE OR REPLACE VIEW public.g16_pharmacy_lot_location WITH (security_invoker=true,security_barrier=true) AS
 SELECT b.shop_id,b.product_id,b.id AS batch_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN CASE WHEN b.saleable_pieces+b.quarantined_pieces=0 THEN grn.location_id ELSE pos.location_id END END AS source_location_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN CASE WHEN b.saleable_pieces+b.quarantined_pieces=0 THEN loc.name ELSE current_loc.name END END AS location_name,
  (grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL))) AS location_proven,
  b.saleable_pieces,b.quarantined_pieces,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN pos.line_id END AS transit_line_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN pos.phase END AS transit_phase,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) AND pos.line_id IS NOT NULL THEN pos.total ELSE 0::numeric END AS transit_pieces,
  grn.location_id AS original_grn_location_id
 FROM public.pharmacy_batches b
 LEFT JOIN LATERAL (
  SELECT count(*) n,(array_agg(m.location_id))[1] location_id,(array_agg(m.id))[1] movement_id
  FROM public.stock_movements m
  JOIN public.purchase_receipt_lines r ON r.shop_id=m.shop_id AND r.id=m.purchase_receipt_line_id AND r.product_id=m.product_id
  JOIN public.purchase_receipts pr ON pr.shop_id=r.shop_id AND pr.id=r.receipt_id
  JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.product_id=m.product_id AND e.location_id=m.location_id
    AND e.source_id=r.id AND e.source_kind='GRN' AND e.actor_user_id=m.actor_user_id
    AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0
  WHERE m.shop_id=b.shop_id AND m.product_id=b.product_id AND m.purchase_receipt_line_id=b.purchase_receipt_line_id
    AND m.kind='PURCHASE' AND m.delta_pieces=r.received_base_units AND pr.received_by=m.actor_user_id
    AND m.before_pieces=r.stock_before AND m.after_pieces=r.stock_after
 ) grn ON true
 LEFT JOIN public.inventory_locations loc ON loc.shop_id=b.shop_id AND loc.id=grn.location_id
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(r.pieces),0) AS pieces FROM public.g16_pharmacy_transfer_lot_receipts r
   WHERE r.shop_id=b.shop_id AND r.product_id=b.product_id AND r.batch_id=b.id AND r.lane='QUARANTINE'
 ) qhold
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(x.pieces),0) AS pieces FROM public.pharmacy_lot_custody_actions x
   WHERE x.shop_id=b.shop_id AND x.product_id=b.product_id AND x.batch_id=b.id AND x.kind IN('RECALL','EXPIRE_HOLD','QUARANTINE') AND x.location_id IS NOT NULL
 ) localhold
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(a.saleable_delta),0)-qhold.pieces-localhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.g16_pharmacy_transfer_lot_receipts x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.lane='LOSS'),0)-COALESCE((SELECT sum(sr.from_saleable) FROM public.pharmacy_supplier_lot_return_evidence sr WHERE sr.shop_id=b.shop_id AND sr.batch_id=b.id),0)=b.saleable_pieces
   AND COALESCE(sum(a.quarantine_delta),0)+qhold.pieces+localhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.pharmacy_lot_custody_actions x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.kind='DISPOSE'),0)-COALESCE((SELECT sum(sr.from_quarantine) FROM public.pharmacy_supplier_lot_return_evidence sr WHERE sr.shop_id=b.shop_id AND sr.batch_id=b.id),0)=b.quarantined_pieces
   AND count(*) FILTER(WHERE a.kind='RECEIVE')=1
   AND COALESCE(bool_and(
    CASE WHEN a.kind='RECEIVE' THEN a.stock_movement_id=grn.movement_id AND a.pieces=m.delta_pieces
      WHEN a.kind='SALE' THEN m.kind='SALE' AND m.location_id IS NOT NULL AND m.product_id=b.product_id
       AND m.handover_line_id IS NULL AND m.delta_pieces<0 AND a.pieces<=-m.delta_pieces
       AND EXISTS(SELECT 1 FROM public.location_stock_events e
        WHERE e.shop_id=m.shop_id AND e.product_id=m.product_id AND e.location_id=m.location_id
         AND e.source_kind='SALE' AND e.source_id=m.invoice_line_id AND e.actor_user_id=m.actor_user_id
         AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0)
      ELSE false END),false) AS valid
  FROM public.pharmacy_batch_events a JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
  WHERE a.shop_id=b.shop_id AND a.product_id=b.product_id AND a.batch_id=b.id
 ) h
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(q.qty),0) total,count(*) FILTER(WHERE q.qty<0) bad,count(*) FILTER(WHERE q.qty>0) positive,
   (array_agg(q.location_id) FILTER(WHERE q.qty>0))[1] location_id,
   (array_agg(q.line_id) FILTER(WHERE q.qty>0))[1] line_id,
   (array_agg(q.phase) FILTER(WHERE q.qty>0))[1] phase
  FROM (
   SELECT d.location_id,d.line_id,d.phase,sum(d.qty) qty FROM (
    SELECT grn.location_id,NULL::uuid line_id,NULL::text phase,e.pieces qty
     FROM public.pharmacy_batch_events e WHERE e.shop_id=b.shop_id AND e.batch_id=b.id AND e.kind='RECEIVE'
    UNION ALL
    SELECT m.location_id,NULL::uuid,NULL::text,-e.pieces
     FROM public.pharmacy_batch_events e JOIN public.stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
     WHERE e.shop_id=b.shop_id AND e.batch_id=b.id AND e.kind='SALE'
    UNION ALL
    SELECT r.location_id,NULL::uuid,NULL::text,CASE WHEN r.lane='DISPATCH' THEN -r.pieces ELSE r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane NOT IN('RETURN_START','LOSS')
    UNION ALL
    SELECT m.location_id,NULL::uuid,NULL::text,-sr.returned_pieces FROM public.pharmacy_supplier_lot_return_evidence sr
      JOIN public.stock_movements m ON m.shop_id=sr.shop_id AND m.id=sr.stock_movement_id
      WHERE sr.shop_id=b.shop_id AND sr.batch_id=b.id
     UNION ALL
     SELECT a.location_id,NULL::uuid,NULL::text,a.physical_delta
      FROM public.pharmacy_lot_custody_actions a WHERE a.shop_id=b.shop_id AND a.batch_id=b.id AND a.kind='DISPOSE'
     UNION ALL
     SELECT NULL::uuid,r.transfer_line_id,'FORWARD',CASE WHEN r.lane='DISPATCH' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('DISPATCH','ACCEPT','RETURN_START','QUARANTINE','LOSS')
    UNION ALL
    SELECT NULL::uuid,r.transfer_line_id,'REVERSE',CASE WHEN r.lane='RETURN_START' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('RETURN_START','RETURN_RECEIVE')
   ) d GROUP BY d.location_id,d.line_id,d.phase
  ) q
 ) pos
 LEFT JOIN public.inventory_locations current_loc ON current_loc.shop_id=b.shop_id AND current_loc.id=pos.location_id
 WHERE b.shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid;
