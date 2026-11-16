\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','a0000000-0000-4000-8000-000000000001',true);
INSERT INTO invoice_lines(shop_id,id,product_id,quantity) VALUES
 ('a0000000-0000-4000-8000-000000000001','f0000000-0000-4000-8000-000000000002',
 'b0000000-0000-4000-8000-000000000001',1);
UPDATE electronics_serial_units SET state='DELIVERED',
 invoice_line_id='f0000000-0000-4000-8000-000000000002'
 WHERE shop_id='a0000000-0000-4000-8000-000000000001'
 AND serial_key='SERIAL-A-001' AND state='AVAILABLE';
SELECT pg_sleep(2);
INSERT INTO electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,invoice_line_id)
 VALUES('a0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000001','DELIVERED',
 'd0000000-0000-4000-8000-000000000001','f0000000-0000-4000-8000-000000000002');
INSERT INTO electronics_serial_warranties(shop_id,unit_id,invoice_line_id,brand,model,
 brand_warranty_months,shop_warranty_months,brand_terms,shop_terms,started_at,
 brand_expires_at,shop_expires_at)
VALUES('a0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000001',
 'f0000000-0000-4000-8000-000000000002','ACME','Model-A',24,12,'Manufacturing',
 'Showroom',now(),now()+interval '24 months',now()+interval '12 months');
UPDATE catalog_products SET stock_on_hand=0
 WHERE shop_id='a0000000-0000-4000-8000-000000000001'
 AND id='b0000000-0000-4000-8000-000000000001';
COMMIT;
