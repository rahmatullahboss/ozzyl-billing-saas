\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','a0000000-0000-4000-8000-000000000001',true);
INSERT INTO invoice_lines(shop_id,id,product_id,quantity) VALUES
 ('a0000000-0000-4000-8000-000000000001','f0000000-0000-4000-8000-000000000003',
 'b0000000-0000-4000-8000-000000000001',1);
-- This blocks behind Tx1's row lock and must return UPDATE 0 after Tx1 commits.
UPDATE electronics_serial_units SET state='DELIVERED',
 invoice_line_id='f0000000-0000-4000-8000-000000000003'
 WHERE shop_id='a0000000-0000-4000-8000-000000000001'
 AND serial_key='SERIAL-A-001' AND state='AVAILABLE';
ROLLBACK;
