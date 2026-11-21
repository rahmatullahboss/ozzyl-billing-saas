-- QA ONLY: narrow original location-count evidence read; no mutation or finance grants.
GRANT SELECT(shop_id,id,product_id,counted_by,unit_code,observed_stock_revision,observed_base_units,
 observed_reserved_base_units,counted_base_units,variance_base_units,reason,status,resolved_by,resolved_at,
 stock_movement_id,created_at,location_id,location_revision,location_observed_base,location_reserved_base,
 location_counted_base,authority_epoch) ON public.inventory_cycle_counts TO ozzyl_g16_executor;
