-- A00 review-only forward-only patch for G16 location custody checks on full 232 schema.
-- Not registered in canonical historical 87 / proposed 145 migration packet.
-- productionSqlAuthorized=false. No whole-table grants, no RLS/tenant changes.
-- Minimal column-level reads required by g16_location_custody_check on ozzyl_g16_executor.

GRANT SELECT(shop_id, inspection_source_id, inspection_destination_id, nonstock_location_id, nonstock_destination_id)
  ON TABLE public.electronics_serial_events TO ozzyl_g16_executor;

GRANT SELECT(shop_id, location_id, origin_location_id)
  ON TABLE public.electronics_serial_pack_containers TO ozzyl_g16_executor;

GRANT SELECT(shop_id, location_id)
  ON TABLE public.electronics_serial_pack_invoice_groups TO ozzyl_g16_executor;

GRANT SELECT(shop_id, location_id, origin_location_id)
  ON TABLE public.electronics_serial_pack_memberships TO ozzyl_g16_executor;

GRANT SELECT(shop_id, custody_location_id)
  ON TABLE public.electronics_serial_units TO ozzyl_g16_executor;

GRANT SELECT(shop_id, location_id)
  ON TABLE public.g16_immediate_refund_lines TO ozzyl_g16_executor;

GRANT SELECT(shop_id, location_id)
  ON TABLE public.g16_pharmacy_transfer_lot_receipts TO ozzyl_g16_executor;

GRANT SELECT(shop_id, source_location_id, destination_location_id)
  ON TABLE public.pharmacy_g16_held_relocations TO ozzyl_g16_executor;

GRANT SELECT(shop_id, location_id)
  ON TABLE public.pharmacy_g16_reservation_evidence TO ozzyl_g16_executor;

GRANT SELECT(shop_id, location_id)
  ON TABLE public.pharmacy_lot_custody_actions TO ozzyl_g16_executor;

GRANT SELECT(shop_id, damaged_quarantine_location_id)
  ON TABLE public.purchase_supplier_returns TO ozzyl_g16_executor;

GRANT SELECT(shop_id, service_location_id)
  ON TABLE public.warranty_claim_events TO ozzyl_g16_executor;
