import type {PoolClient} from 'pg';

/** Certified terminal immediate returns only. Original immutable receipt plus
 * actual stock/valuation evidence, not refund cash movement as a second sale
 * credit. Optional candidate schemas must not break older installations. */
export async function verifiedImmediateRefundInvoices(tx:PoolClient,shop:string,ids:readonly string[]):Promise<Set<string>>{
 if(!ids.length)return new Set();
 const ready=(await tx.query<{ready:boolean}>(`SELECT to_regclass('public.g16_immediate_refund_lines') IS NOT NULL
 AND EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.g16_immediate_refund_lines')
   AND attname='damaged_unit_ids' AND NOT attisdropped) AS ready`)).rows[0]?.ready;
 if(!ready)return new Set();
 const q=await tx.query<{id:string}>(`
 SELECT i.id FROM invoices i JOIN refund_records r ON r.shop_id=i.shop_id AND r.invoice_id=i.id
 WHERE i.shop_id=$1 AND i.id=ANY($2::uuid[]) AND i.status='REFUNDED' AND NOT i.tracked_order
 AND i.total_minor>0 AND i.total_minor=i.paid_minor AND i.issue_branch_id IS NOT NULL
 AND r.amount_minor=i.total_minor AND r.partial_return_id IS NULL AND r.refund_branch_id IS NOT NULL
 AND r.original_cashier_user_id=i.cashier_user_id AND r.recorded_at>=i.created_at
 AND r.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
 AND (SELECT count(*) FROM refund_records x WHERE x.shop_id=i.shop_id AND x.invoice_id=i.id)=1
 AND (SELECT COALESCE(sum(x.amount_minor),0) FROM invoice_payments x WHERE x.shop_id=i.shop_id AND x.invoice_id=i.id)=i.paid_minor
 AND NOT EXISTS(SELECT 1 FROM invoice_order_returns x WHERE x.shop_id=i.shop_id AND x.invoice_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM invoice_order_partial_returns x WHERE x.shop_id=i.shop_id AND x.invoice_id=i.id)
 AND EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id)
 AND NOT EXISTS(
  SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id AND NOT EXISTS(
   SELECT 1 FROM g16_immediate_refund_lines q
   JOIN stock_movements s ON s.shop_id=q.shop_id AND s.id=q.sale_movement_id
   JOIN cogs_stock_events c ON c.shop_id=s.shop_id AND c.stock_movement_id=s.id
   LEFT JOIN stock_movements m ON m.shop_id=q.shop_id AND m.id=q.reversal_movement_id
   LEFT JOIN cogs_stock_events v ON v.shop_id=m.shop_id AND v.stock_movement_id=m.id
   WHERE q.shop_id=l.shop_id AND q.refund_id=r.id AND q.invoice_line_id=l.id
   AND q.actor_user_id=r.actor_user_id AND q.location_id=l.source_location_id
   AND s.invoice_line_id=l.id AND s.product_id=l.product_id AND s.kind='SALE'
   AND s.delta_pieces<0 AND s.location_id=q.location_id AND s.actor_user_id=i.cashier_user_id
   AND s.handover_line_id IS NULL AND s.before_pieces+s.delta_pieces=s.after_pieces
   AND c.kind='SALE' AND c.product_id=s.product_id AND c.invoice_line_id=l.id
   AND c.physical_base=s.delta_pieces AND c.on_hand_before=s.before_pieces AND c.on_hand_after=s.after_pieces
   AND c.unknown_before=0 AND c.unknown_after=0 AND c.unknown_reason IS NULL
   AND c.cost_minor>=0 AND c.asset_before-c.asset_after=c.cost_minor
   AND jsonb_array_length(c.source_evidence) BETWEEN 1 AND 500
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(c.source_evidence) x WHERE NOT COALESCE(
      (x->>'kind'='APPROVED_OPENING' AND EXISTS(SELECT 1 FROM cogs_opening_evidence o WHERE o.shop_id=s.shop_id
        AND o.product_id=s.product_id AND o.id::text=x->>'referenceId' AND o.recorded_at::text=x->>'sourceVersion'))
      OR (x->>'kind'='VERIFIED_RECEIPT' AND EXISTS(SELECT 1 FROM cogs_stock_events p
        JOIN purchase_receipt_lines pr ON pr.shop_id=p.shop_id AND pr.id=p.source_purchase_receipt_line_id AND pr.product_id=p.product_id
        JOIN stock_movements pm ON pm.shop_id=p.shop_id AND pm.id=p.stock_movement_id AND pm.kind='PURCHASE'
          AND pm.purchase_receipt_line_id=pr.id AND pm.product_id=pr.product_id
          AND pm.delta_pieces=pr.received_base_units AND pm.before_pieces=pr.stock_before AND pm.after_pieces=pr.stock_after
        WHERE p.shop_id=s.shop_id AND p.product_id=s.product_id AND p.kind='PURCHASE'
          AND pr.id::text=x->>'referenceId' AND p.valuation_version::text=x->>'sourceVersion')),false))
   AND (
     (q.reversal_movement_id IS NOT NULL AND m.kind='REFUND' AND m.reverses_id=s.id
     AND m.invoice_line_id=l.id AND m.product_id=l.product_id AND m.location_id=q.location_id AND m.actor_user_id=r.actor_user_id
     AND m.delta_pieces>0 AND m.delta_pieces<=-s.delta_pieces
     AND (SELECT count(*) FROM stock_movements x WHERE x.shop_id=s.shop_id AND x.reverses_id=s.id)=1
     AND EXISTS(SELECT 1 FROM location_stock_events x WHERE x.shop_id=m.shop_id AND x.source_kind='RETURN'
       AND x.source_id=m.id AND x.location_id=q.location_id AND x.product_id=l.product_id
       AND x.actor_user_id=r.actor_user_id AND x.delta_physical_base=m.delta_pieces AND x.delta_reserved_base=0)
     AND v.kind='REFUND' AND v.product_id=m.product_id AND v.invoice_line_id=l.id
     AND v.physical_base=m.delta_pieces AND v.on_hand_before=m.before_pieces AND v.on_hand_after=m.after_pieces
     AND v.unknown_before=0 AND v.unknown_after=0 AND v.unknown_reason IS NULL
     AND v.source_evidence=c.source_evidence AND v.asset_after-v.asset_before=v.cost_minor
     AND v.cost_minor=floor((2::numeric*c.cost_minor*m.delta_pieces+(-s.delta_pieces))/(2::numeric*(-s.delta_pieces)))
     AND ((m.delta_pieces=-s.delta_pieces AND q.damaged_unit_ids IS NULL AND q.damaged_serial_keys IS NULL)
      OR (m.delta_pieces=cardinality(q.serial_unit_ids) AND cardinality(q.damaged_unit_ids)>0
       AND m.delta_pieces+cardinality(q.damaged_unit_ids)=-s.delta_pieces
       AND NOT (q.serial_unit_ids&&q.damaged_unit_ids)
       AND cardinality(q.damaged_unit_ids)=cardinality(q.damaged_serial_keys)
       AND cardinality(q.damaged_unit_ids)=(SELECT count(DISTINCT e.unit_id) FROM electronics_serial_events e
          WHERE e.shop_id=q.shop_id AND e.unit_id=ANY(q.damaged_unit_ids) AND e.invoice_line_id=l.id
          AND e.event_type='RETURNED' AND e.actor_user_id=r.actor_user_id AND e.handover_line_id IS NULL))))
     OR (q.reversal_movement_id IS NULL AND q.damaged_unit_ids IS NULL
      AND cardinality(q.serial_unit_ids)=-s.delta_pieces AND cardinality(q.damaged_serial_keys)=cardinality(q.serial_unit_ids)
      AND NOT EXISTS(SELECT 1 FROM stock_movements x WHERE x.shop_id=s.shop_id AND x.reverses_id=s.id)
      AND cardinality(q.serial_unit_ids)=(SELECT count(DISTINCT e.unit_id) FROM electronics_serial_events e
        WHERE e.shop_id=q.shop_id AND e.unit_id=ANY(q.serial_unit_ids) AND e.invoice_line_id=l.id
        AND e.event_type='RETURNED' AND e.actor_user_id=r.actor_user_id AND e.handover_line_id IS NULL))
   )
   AND (SELECT count(*) FROM stock_movements x WHERE x.shop_id=l.shop_id AND x.invoice_line_id=l.id AND x.kind='SALE')=1
   -- A later documented salvage is a physical recovery, never another credit.
   AND NOT EXISTS(SELECT 1 FROM stock_movements x WHERE x.shop_id=l.shop_id AND x.invoice_line_id=l.id
    AND x.kind IN('VOID','RETURN','REFUND') AND x.id IS DISTINCT FROM q.reversal_movement_id
    AND NOT (x.kind='RETURN' AND x.delta_pieces=1 AND x.location_id=q.location_id
      AND x.product_id=l.product_id AND x.before_pieces+1=x.after_pieces
      AND EXISTS(SELECT 1 FROM electronics_serial_events se
        JOIN electronics_serial_events o ON o.shop_id=se.shop_id AND o.id::text=to_jsonb(se)->>'nonstock_origin_event_id'
          AND o.unit_id=se.unit_id AND o.invoice_line_id=l.id AND o.event_type='RETURNED'
        JOIN electronics_serial_units u ON u.shop_id=se.shop_id AND u.id=se.unit_id AND u.product_id=l.product_id
        JOIN cogs_stock_events v2 ON v2.shop_id=x.shop_id AND v2.stock_movement_id=x.id
          AND v2.product_id=x.product_id AND v2.invoice_line_id=l.id AND v2.kind='RETURN'
        WHERE se.shop_id=x.shop_id AND se.id::text=to_jsonb(x)->>'nonstock_salvage_event_id'
          AND se.event_type='NONSTOCK_SALVAGED' AND se.invoice_line_id=l.id
          AND se.actor_user_id=x.actor_user_id AND to_jsonb(se)->>'nonstock_destination_id'=x.location_id::text
          AND o.handover_line_id IS NULL AND o.order_partial_return_id IS NULL AND o.order_return_id IS NULL
          AND o.actor_user_id=r.actor_user_id
          AND se.unit_id=ANY(CASE WHEN q.reversal_movement_id IS NULL THEN q.serial_unit_ids ELSE q.damaged_unit_ids END)
          AND v2.physical_base=1 AND v2.on_hand_before=x.before_pieces AND v2.on_hand_after=x.after_pieces
          AND v2.unknown_before=0 AND v2.unknown_after=0 AND v2.unknown_reason IS NULL
          AND v2.cost_minor>=0 AND v2.asset_after-v2.asset_before=v2.cost_minor
          AND v2.source_evidence @> c.source_evidence AND c.source_evidence @> v2.source_evidence
          AND EXISTS(SELECT 1 FROM location_stock_events le WHERE le.shop_id=x.shop_id
            AND le.source_id=x.id AND le.source_kind='RETURN' AND le.product_id=x.product_id
            AND le.location_id=x.location_id AND le.actor_user_id=x.actor_user_id
            AND le.delta_physical_base=1 AND le.delta_reserved_base=0))))
   AND (SELECT COALESCE(sum(x.delta_pieces),0) FROM stock_movements x
     WHERE x.shop_id=l.shop_id AND x.invoice_line_id=l.id AND x.kind IN('RETURN','REFUND'))<=-s.delta_pieces
   AND (SELECT COALESCE(sum(v3.cost_minor),0) FROM stock_movements x JOIN cogs_stock_events v3
      ON v3.shop_id=x.shop_id AND v3.stock_movement_id=x.id WHERE x.shop_id=l.shop_id AND x.invoice_line_id=l.id
      AND x.kind IN('RETURN','REFUND'))=floor((2::numeric*c.cost_minor*
      (SELECT COALESCE(sum(x.delta_pieces),0) FROM stock_movements x WHERE x.shop_id=l.shop_id
        AND x.invoice_line_id=l.id AND x.kind IN('RETURN','REFUND'))+(-s.delta_pieces))/(2::numeric*(-s.delta_pieces)))
  ))
 AND NOT EXISTS(SELECT 1 FROM g16_immediate_refund_lines q
   WHERE q.shop_id=i.shop_id AND q.refund_id=r.id AND NOT EXISTS(SELECT 1 FROM invoice_lines l
     WHERE l.shop_id=q.shop_id AND l.id=q.invoice_line_id AND l.invoice_id=i.id))
 `,[shop,ids]);
 return new Set(q.rows.map(x=>x.id));
}
