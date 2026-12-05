/**
 * Read-only exact original COGS source predicate shared by invoice-margin and
 * immediate-refund verification. All identifier inputs are fixed source-owned
 * aliases, never HTTP/user values. A broken original PO/GRN/acquisition-cost
 * chain must not be promoted from unknown to a verified financial number.
 *
 * SQL 055 provenance versions refer to the original PURCHASE valuation event,
 * never the receipt's movement UUID or the current mutable product WAC.
 */

/** Inventory coverage is verified only if at least one original source exists
 * AND no recorded PURCHASE asset source has lost its exact original PO, GRN,
 * stock movement, batch quantity or acquisition-cost lineage.
 * A mix of valid and invalid receipts cannot be counted as fully verified. */
export function originalCogsProductHasSourceSql(productAlias:'p'):string{
 const p=productAlias;
 const valid=(e:string)=>`EXISTS(SELECT 1 FROM purchase_receipt_lines pr
    JOIN purchase_order_lines pol ON pol.shop_id=pr.shop_id
      AND pol.id=pr.purchase_order_line_id
      AND pol.purchase_order_id=pr.order_id AND pol.product_id=pr.product_id
      AND pr.received_pack_quantity*pol.base_units_per_pack=pr.received_base_units
      AND pr.received_cost_minor=ROUND(pr.received_pack_quantity*pol.unit_cost_minor)
    JOIN stock_movements pm ON pm.shop_id=pr.shop_id
      AND pm.purchase_receipt_line_id=pr.id AND pm.kind='PURCHASE'
      AND pm.product_id=pr.product_id AND pm.delta_pieces=pr.received_base_units
      AND pm.before_pieces=pr.stock_before AND pm.after_pieces=pr.stock_after
      AND pm.id=${e}.stock_movement_id
    WHERE pr.shop_id=${e}.shop_id AND pr.product_id=${e}.product_id
      AND pr.id=${e}.source_purchase_receipt_line_id
       AND ${e}.physical_base=pm.delta_pieces
       AND ${e}.on_hand_before=pm.before_pieces
       AND ${e}.on_hand_after=pm.after_pieces
       AND ${e}.valuation_version>=2
       AND ${e}.cost_minor IS NULL
       AND ${e}.unknown_reason='NON_SALE_PURCHASE_ASSET'
       AND ${e}.asset_after-${e}.asset_before=pr.received_cost_minor)`;
 return `(
  (EXISTS(SELECT 1 FROM cogs_opening_evidence o WHERE o.shop_id=${p}.shop_id
    AND o.product_id=${p}.id)
   OR EXISTS(SELECT 1 FROM cogs_stock_events e
     WHERE e.shop_id=${p}.shop_id AND e.product_id=${p}.id AND e.kind='PURCHASE'
     AND ${valid('e')}))
  AND NOT EXISTS(SELECT 1 FROM cogs_stock_events bad
    WHERE bad.shop_id=${p}.shop_id AND bad.product_id=${p}.id
      AND bad.kind='PURCHASE' AND NOT ${valid('bad')})
 )`;
}

export function originalCogsSourceProofSql(
  stockAlias:'m'|'s'|'r',costAlias:'e'|'c'|'se'|'re'):string{
 const m=stockAlias,c=costAlias;
 return `COALESCE(
  jsonb_typeof(${c}.source_evidence)='array'
  AND jsonb_array_length(CASE WHEN jsonb_typeof(${c}.source_evidence)='array' THEN ${c}.source_evidence ELSE '[]'::jsonb END) BETWEEN 1 AND 500
  AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${c}.source_evidence)='array' THEN ${c}.source_evidence ELSE '[]'::jsonb END) src
   WHERE NOT COALESCE(
    (src->>'kind'='APPROVED_OPENING' AND EXISTS(
      SELECT 1 FROM cogs_opening_evidence o
      WHERE o.shop_id=${m}.shop_id AND o.product_id=${m}.product_id
       AND o.id::text=src->>'referenceId'
       AND o.recorded_at::text=src->>'sourceVersion'))
    OR (src->>'kind'='VERIFIED_RECEIPT' AND EXISTS(
      SELECT 1 FROM cogs_stock_events p
      JOIN purchase_receipt_lines pr ON pr.shop_id=p.shop_id
       AND pr.id=p.source_purchase_receipt_line_id AND pr.product_id=p.product_id
      JOIN purchase_order_lines pol ON pol.shop_id=pr.shop_id
       AND pol.id=pr.purchase_order_line_id AND pol.purchase_order_id=pr.order_id
       AND pol.product_id=pr.product_id
       AND pr.received_pack_quantity*pol.base_units_per_pack=pr.received_base_units
       AND pr.received_cost_minor=ROUND(pr.received_pack_quantity*pol.unit_cost_minor)
      JOIN stock_movements pm ON pm.shop_id=p.shop_id
       AND pm.id=p.stock_movement_id AND pm.kind='PURCHASE'
       AND pm.product_id=pr.product_id AND pm.purchase_receipt_line_id=pr.id
       AND pm.delta_pieces=pr.received_base_units
       AND pm.before_pieces=pr.stock_before AND pm.after_pieces=pr.stock_after
      WHERE p.shop_id=${m}.shop_id AND p.product_id=${m}.product_id AND p.kind='PURCHASE'
       AND pr.id::text=src->>'referenceId'
       AND p.valuation_version::text=src->>'sourceVersion'
        AND p.physical_base=pm.delta_pieces
        AND p.on_hand_before=pm.before_pieces
        AND p.on_hand_after=pm.after_pieces
        AND p.valuation_version>=2
        AND p.cost_minor IS NULL
        AND p.unknown_reason='NON_SALE_PURCHASE_ASSET'
        AND p.asset_after-p.asset_before=pr.received_cost_minor)),false)),false)`;
}
