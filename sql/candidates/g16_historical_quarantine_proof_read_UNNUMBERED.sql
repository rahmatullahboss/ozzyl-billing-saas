-- QA ONLY: narrow physical COGS read evidence; no cost or monetary column access.
GRANT SELECT(shop_id,stock_movement_id,product_id,physical_base,on_hand_before,on_hand_after)
 ON public.cogs_stock_events TO ozzyl_g16_executor;
