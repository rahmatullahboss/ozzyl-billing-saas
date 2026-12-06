-- GL05Q–X isolated PG18 schema-only source reader fixture.
-- No merchant data, fake app writer, grant or live migration.
-- Only extend pre-existing minimal test schemas to parse the current owner
-- Return/Partial Return/cash payout read-only query.
-- Current real invoice_lines has product_id; isolated GL chart fixtures may not.
ALTER TABLE public.invoice_lines ADD COLUMN IF NOT EXISTS product_id uuid;
-- Production app can read its own source invoice lines; preserve parity in minimal chart QA.
GRANT SELECT ON public.invoice_lines TO ozzyl_app;
ALTER TABLE public.refund_records
 ADD COLUMN IF NOT EXISTS original_cashier_user_id uuid,
 ADD COLUMN IF NOT EXISTS reason text,
 ADD COLUMN IF NOT EXISTS reference text;
ALTER TABLE public.stock_movements
 ADD COLUMN IF NOT EXISTS location_id uuid,
 ADD COLUMN IF NOT EXISTS actor_user_id uuid,
 ADD COLUMN IF NOT EXISTS order_return_id uuid,
 ADD COLUMN IF NOT EXISTS order_partial_return_id uuid,
 ADD COLUMN IF NOT EXISTS pharmacy_original_sale_movement_id uuid,
 ADD COLUMN IF NOT EXISTS pharmacy_original_batch_sale_event_id uuid;
ALTER TABLE public.invoice_order_returns
 ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.invoice_order_partial_returns
 ADD COLUMN IF NOT EXISTS id uuid;
CREATE TABLE IF NOT EXISTS public.invoice_order_return_lines(
 shop_id uuid,invoice_id uuid,return_id uuid,invoice_line_id uuid,
 physical_restocked_pieces bigint
);
CREATE TABLE IF NOT EXISTS public.invoice_order_partial_return_lines(
 shop_id uuid,invoice_id uuid,partial_return_id uuid,invoice_line_id uuid,
 unhanded_quantity bigint,received_quantity bigint,restocked_pieces bigint,
 inspected boolean,restockable boolean
);
ALTER TABLE public.invoice_order_partial_return_lines
 ADD COLUMN IF NOT EXISTS invoice_id uuid,
 ADD COLUMN IF NOT EXISTS unhanded_quantity bigint,
 ADD COLUMN IF NOT EXISTS received_quantity bigint;
CREATE TABLE IF NOT EXISTS public.cash_refund_payouts(
 shop_id uuid,id uuid,refund_record_id uuid,shift_id uuid,
 cashier_user_id uuid,owner_user_id uuid,
 amount_minor bigint,method text,reason text,reference text,
 physically_disbursed_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.cash_shifts(
 shop_id uuid,id uuid,cashier_user_id uuid,status text,
 closed_at timestamptz,opening_float_minor bigint,
 counted_cash_minor bigint,expected_cash_minor bigint,variance_minor bigint,
 collected_cash_minor bigint,cash_refunds_minor bigint,
 cash_paid_out_minor bigint,cash_topups_minor bigint
);
CREATE TABLE IF NOT EXISTS public.cash_drawer_events(
 shop_id uuid,id uuid,shift_id uuid,cashier_user_id uuid,actor_user_id uuid,
 event_kind text,amount_minor bigint,invoice_payment_id uuid,
 reason text,reference text,recorded_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.g16_shop_authority(shop_id uuid,mode text);
CREATE TABLE IF NOT EXISTS public.location_stock_events(
 shop_id uuid,product_id uuid,source_kind text,source_id uuid,
 location_id uuid,actor_user_id uuid,delta_physical_base bigint,
 before_physical_base bigint,after_physical_base bigint,
 delta_reserved_base bigint,before_reserved_base bigint,
 after_reserved_base bigint
);
CREATE TABLE IF NOT EXISTS public.pharmacy_product_controls(shop_id uuid,product_id uuid);
CREATE TABLE IF NOT EXISTS public.pharmacy_batch_events(
 id uuid,shop_id uuid,stock_movement_id uuid,product_id uuid,kind text,
 pieces bigint,original_sale_event_id uuid,batch_id uuid
);
CREATE TABLE IF NOT EXISTS public.electronics_serial_units(
 id uuid,shop_id uuid,product_id uuid
);
CREATE TABLE IF NOT EXISTS public.electronics_serial_events(
 shop_id uuid,invoice_line_id uuid,order_return_id uuid,
 order_partial_return_id uuid,event_type text,unit_id uuid
);
GRANT SELECT ON
 public.invoice_order_return_lines,public.invoice_order_partial_return_lines,
 public.cash_refund_payouts,public.cash_shifts,public.cash_drawer_events,
 public.g16_shop_authority,public.location_stock_events,
 public.pharmacy_product_controls,public.pharmacy_batch_events,
 public.electronics_serial_units,public.electronics_serial_events
 TO ozzyl_app;

-- GL05AD test candidate reads full source G16 inventory event identity.
ALTER TABLE public.location_stock_events
 ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();

-- GL05AC: isolated PostgreSQL18 source-only tracked handover interfaces.
-- Production already has these G16 tables/columns. Minimal GL tests do not.
ALTER TABLE public.invoice_lines
 ADD COLUMN IF NOT EXISTS source_location_id uuid,
 ADD COLUMN IF NOT EXISTS reserved_pieces bigint NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS selling_unit_id uuid,
 ADD COLUMN IF NOT EXISTS selling_factor numeric,
 ADD COLUMN IF NOT EXISTS base_stock_units numeric,
 ADD COLUMN IF NOT EXISTS bundle_base_factor numeric,
 ADD COLUMN IF NOT EXISTS scale_base_units numeric;
ALTER TABLE public.stock_movements
 ADD COLUMN IF NOT EXISTS handover_line_id uuid;
CREATE TABLE IF NOT EXISTS public.inventory_locations(
 id uuid PRIMARY KEY,shop_id uuid NOT NULL,branch_id uuid,
 active boolean NOT NULL DEFAULT true,kind text NOT NULL DEFAULT 'SALEABLE'
);
CREATE TABLE IF NOT EXISTS public.invoice_handovers(
 id uuid PRIMARY KEY,shop_id uuid NOT NULL,invoice_id uuid NOT NULL,
 actor_user_id uuid NOT NULL,handover_branch_id uuid,
 handed_over_on date,recorded_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.invoice_handover_lines(
 id uuid PRIMARY KEY,shop_id uuid NOT NULL,invoice_id uuid NOT NULL,
 handover_id uuid NOT NULL,invoice_line_id uuid NOT NULL,
 quantity numeric NOT NULL
);
GRANT SELECT ON public.invoice_handovers,public.invoice_handover_lines,
 public.inventory_locations TO ozzyl_app;
