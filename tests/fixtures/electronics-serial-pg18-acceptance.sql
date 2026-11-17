-- POS-ELEC-05 disposable PostgreSQL 18 SQL acceptance.
-- Run only AFTER minimal fixture + candidate schema, never on production.
\set ON_ERROR_STOP on
INSERT INTO shops(id) VALUES
 ('a0000000-0000-4000-8000-000000000001'),
 ('a0000000-0000-4000-8000-000000000002');
INSERT INTO users(id) VALUES('d0000000-0000-4000-8000-000000000001');
INSERT INTO catalog_products(shop_id,id,name,track_stock,unit_code,stock_on_hand,reserved_pieces)
VALUES
 ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','TV Model-A',true,'PCS',0,0),
 ('a0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000002','TV Model-B',true,'PCS',0,0),
 ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000003','Existing unknown TV',true,'PCS',2,0);
GRANT SELECT,INSERT,UPDATE ON shops,users,catalog_products,purchase_receipt_lines,
 invoice_lines,invoice_handover_lines,warranty_claims TO ozzyl_app;
-- Cross-shop profile and real GRN provenance (not fabricated historical stock).
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','a0000000-0000-4000-8000-000000000001',true);
INSERT INTO electronics_product_profiles(shop_id,product_id,manufacturer,brand,model,
 serial_tracking_enabled,brand_warranty_months,shop_warranty_months,updated_by)
VALUES('a0000000-0000-4000-8000-000000000001',
 'b0000000-0000-4000-8000-000000000001','ACME','ACME','Model-A',true,24,12,
 'd0000000-0000-4000-8000-000000000001');
INSERT INTO purchase_receipt_lines(shop_id,id,product_id,receipt_id,received_base_units)
VALUES ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000001',
 'b0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000002',1);
UPDATE catalog_products SET stock_on_hand=1 WHERE shop_id='a0000000-0000-4000-8000-000000000001'
 AND id='b0000000-0000-4000-8000-000000000001';
INSERT INTO electronics_serial_units(id,shop_id,product_id,receipt_line_id,serial_number)
VALUES ('e0000000-0000-4000-8000-000000000001',
 'a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',
 'c0000000-0000-4000-8000-000000000001','SERIAL-A-001');
INSERT INTO electronics_serial_events(shop_id,unit_id,event_type,actor_user_id)
VALUES('a0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000001','RECEIVED',
 'd0000000-0000-4000-8000-000000000001');
COMMIT;
-- Known stock must NEVER be automatically enabled and given guessed serials.
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','a0000000-0000-4000-8000-000000000001',true);
DO $test$ BEGIN
 BEGIN
  INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,updated_by)
  VALUES('a0000000-0000-4000-8000-000000000001',
   'b0000000-0000-4000-8000-000000000003',true,
   'd0000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'FAIL: enabled unknown existing stock';
 EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS: unknown existing stock rejected';
 END;
END $test$;
-- Case-insensitive duplicate serial blocked by physical-unit UNIQUE.
DO $test$ BEGIN
 BEGIN
  INSERT INTO electronics_serial_units(shop_id,product_id,receipt_line_id,serial_number)
  VALUES('a0000000-0000-4000-8000-000000000001',
   'b0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000001',' serial-a-001 ');
  RAISE EXCEPTION 'FAIL: duplicate serial accepted';
 EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'PASS: casefold duplicate serial rejected';
 END;
END $test$;
-- Atomic physical stock mismatch cannot commit.
DO $test$ BEGIN
 BEGIN
  UPDATE catalog_products SET stock_on_hand=2 WHERE
   shop_id='a0000000-0000-4000-8000-000000000001'
   AND id='b0000000-0000-4000-8000-000000000001';
  SET CONSTRAINTS electronics_physical_serial_count IMMEDIATE;
  RAISE EXCEPTION 'FAIL: unprovenanced physical stock accepted';
 EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS: serial count mismatched physical stock rejected';
 END;
END $test$;
COMMIT;
-- One exact physical unit allocated to one sale; original invoice terms frozen.
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','a0000000-0000-4000-8000-000000000001',true);
INSERT INTO invoice_lines(shop_id,id,product_id,quantity) VALUES
 ('a0000000-0000-4000-8000-000000000001','f0000000-0000-4000-8000-000000000001',
  'b0000000-0000-4000-8000-000000000001',1);
UPDATE electronics_serial_units SET state='DELIVERED',
 invoice_line_id='f0000000-0000-4000-8000-000000000001'
 WHERE shop_id='a0000000-0000-4000-8000-000000000001' AND serial_key='SERIAL-A-001'
 AND state='AVAILABLE';
INSERT INTO electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,invoice_line_id)
VALUES('a0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000001','DELIVERED',
 'd0000000-0000-4000-8000-000000000001','f0000000-0000-4000-8000-000000000001');
INSERT INTO electronics_serial_warranties(shop_id,unit_id,invoice_line_id,brand,model,
 brand_warranty_months,shop_warranty_months,brand_terms,shop_terms,started_at,
 brand_expires_at,shop_expires_at)
VALUES('a0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000001','f0000000-0000-4000-8000-000000000001',
 'ACME','Model-A',24,12,'Manufacturing','Showroom',now(),now()+interval '24 months',
 now()+interval '12 months');
UPDATE catalog_products SET stock_on_hand=0
 WHERE shop_id='a0000000-0000-4000-8000-000000000001'
 AND id='b0000000-0000-4000-8000-000000000001';
COMMIT;
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','a0000000-0000-4000-8000-000000000001',true);
DO $test$ DECLARE affected BIGINT; BEGIN
 UPDATE electronics_serial_units SET state='ALLOCATED',
 invoice_line_id='f0000000-0000-4000-8000-000000000001'
 WHERE shop_id='a0000000-0000-4000-8000-000000000001'
 AND serial_key='SERIAL-A-001' AND state='AVAILABLE';
 GET DIAGNOSTICS affected=ROW_COUNT;
 IF affected<>0 THEN RAISE EXCEPTION 'FAIL: resold delivered physical unit'; END IF;
 RAISE NOTICE 'PASS: sold serial cannot be re-allocated';
END $test$;
COMMIT;
-- Second shop sees nothing and cannot link another shop's physical serial.
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','a0000000-0000-4000-8000-000000000002',true);
DO $test$ DECLARE seen BIGINT; BEGIN
 SELECT count(*) INTO seen FROM electronics_serial_units;
 IF seen<>0 THEN RAISE EXCEPTION 'FAIL: cross-shop serial leak'; END IF;
 RAISE NOTICE 'PASS: FORCE RLS hides other shop serials';
 BEGIN
  INSERT INTO warranty_claims(shop_id,serial_unit_id)
  VALUES('a0000000-0000-4000-8000-000000000002',
         'e0000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'FAIL: foreign-shop serial claimed';
 EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'PASS: cross-shop claim FK rejected';
 END;
END $test$;
COMMIT;
-- Returned unit quarantined, then inspected/restocked in original stock ledger tx.
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','a0000000-0000-4000-8000-000000000001',true);
UPDATE electronics_serial_units SET state='RETURN_QUARANTINE'
 WHERE shop_id='a0000000-0000-4000-8000-000000000001' AND serial_key='SERIAL-A-001';
INSERT INTO electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,invoice_line_id)
VALUES('a0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000001','RETURNED',
 'd0000000-0000-4000-8000-000000000001','f0000000-0000-4000-8000-000000000001');
UPDATE catalog_products SET stock_on_hand=1
 WHERE shop_id='a0000000-0000-4000-8000-000000000001'
 AND id='b0000000-0000-4000-8000-000000000001';
COMMIT;
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','a0000000-0000-4000-8000-000000000001',true);
UPDATE electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
 WHERE shop_id='a0000000-0000-4000-8000-000000000001' AND serial_key='SERIAL-A-001'
 AND state='RETURN_QUARANTINE';
INSERT INTO electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,invoice_line_id,note)
VALUES('a0000000-0000-4000-8000-000000000001',
 'e0000000-0000-4000-8000-000000000001','RESTOCKED',
 'd0000000-0000-4000-8000-000000000001','f0000000-0000-4000-8000-000000000001',
 'Passed physical inspection');
COMMIT;
-- The original first-sale warranty remains immutable.
SELECT CASE WHEN count(*)=1 THEN 'PASS: immutable original warranty preserved'
 ELSE 'FAIL: missing warranty' END AS original_warranty
 FROM electronics_serial_warranties
 WHERE shop_id='a0000000-0000-4000-8000-000000000001';
