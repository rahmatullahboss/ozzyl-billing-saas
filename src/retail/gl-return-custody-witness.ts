/** GL05S: source-owned, read-only original Return custody witnesses.
 * These SQL predicates never infer original COGS from today's price/WAC.
 * Used only inside Owner's tenant-scoped REPEATABLE READ source review.
 * A witness does not certify a posting, serial identity reconciliation,
 * warranty restoration, or a complete Inventory Asset balance.
 */
const serialScope=(alias:string)=>`
 ${alias}.shop_id=r.shop_id AND ${alias}.invoice_line_id=r.invoice_line_id
 AND ${alias}.order_return_id IS NOT DISTINCT FROM r.order_return_id
 AND ${alias}.order_partial_return_id IS NOT DISTINCT FROM r.order_partial_return_id`;
const serialCount=(kind:'RETURNED'|'RESTOCKED')=>`(
 SELECT count(*) FROM public.electronics_serial_events ev
 JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id
 WHERE ${serialScope('ev')} AND ev.event_type='${kind}'
   AND u.product_id=r.product_id
)`;
const serialPaired=`(
 SELECT count(*) FROM public.electronics_serial_events returned
 JOIN public.electronics_serial_units u ON u.shop_id=returned.shop_id
   AND u.id=returned.unit_id
 WHERE ${serialScope('returned')}
   AND returned.event_type='RETURNED' AND u.product_id=r.product_id
   AND EXISTS(SELECT 1 FROM public.electronics_serial_events restocked
    WHERE ${serialScope('restocked')} AND restocked.unit_id=returned.unit_id
      AND restocked.event_type='RESTOCKED')
)`;
export const returnCustodyWitnessSql=`jsonb_build_object(
 'locationRequired',EXISTS(SELECT 1 FROM public.g16_shop_authority a
  WHERE a.shop_id=r.shop_id AND a.mode='ACTIVE'),
 'locationProven',COALESCE(
  r.location_id IS NOT NULL AND original.location_id=r.location_id
  AND EXISTS(SELECT 1 FROM public.location_stock_events loc
    WHERE loc.shop_id=r.shop_id AND loc.product_id=r.product_id
      AND loc.source_kind='RETURN' AND loc.source_id=r.id
      AND loc.location_id=r.location_id AND loc.actor_user_id=r.actor_user_id
      AND loc.delta_physical_base=r.delta_pieces
      AND loc.after_physical_base=loc.before_physical_base+loc.delta_physical_base
      AND loc.delta_reserved_base=0
      AND loc.after_reserved_base=loc.before_reserved_base),false),
 'batchRequired',EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
  WHERE pc.shop_id=r.shop_id AND pc.product_id=r.product_id),
 'batchProven',COALESCE(
  r.pharmacy_original_sale_movement_id=original.id
  AND r.pharmacy_original_batch_sale_event_id IS NOT NULL
  AND EXISTS(SELECT 1 FROM public.pharmacy_batch_events returned
   JOIN public.pharmacy_batch_events sold ON sold.shop_id=returned.shop_id
     AND sold.id=returned.original_sale_event_id
   WHERE returned.shop_id=r.shop_id AND returned.stock_movement_id=r.id
    AND returned.product_id=r.product_id AND returned.kind='QUARANTINE_RETURN'
    AND returned.pieces=r.delta_pieces
    AND sold.id=r.pharmacy_original_batch_sale_event_id
    AND sold.kind='SALE' AND sold.stock_movement_id=original.id
    AND sold.product_id=r.product_id AND sold.batch_id=returned.batch_id),false),
 'serialRequired',EXISTS(SELECT 1 FROM public.electronics_serial_units u
  WHERE u.shop_id=r.shop_id AND u.product_id=r.product_id),
 'serialProven',COALESCE(
  (r.order_return_id IS NOT NULL OR r.order_partial_return_id IS NOT NULL)
  AND ${serialCount('RETURNED')}=r.delta_pieces
  AND ${serialCount('RESTOCKED')}=r.delta_pieces
  AND ${serialPaired}=r.delta_pieces,false)
) AS "custodyEvidence"`;
