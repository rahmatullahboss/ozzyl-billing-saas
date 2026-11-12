\set ON_ERROR_STOP on
\echo WARRANTY_PG18_SCHEMA_FIXTURE_START
-- Local disposable Pg18 QA only. No user/customer production information.
INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES
 ('10000000-0000-4000-8000-000000000001','qa-warranty-owner-a@example.invalid','Warranty QA Owner A','qa',now()),
 ('10000000-0000-4000-8000-000000000002','qa-warranty-owner-b@example.invalid','Warranty QA Owner B','qa',now()),
 ('10000000-0000-4000-8000-000000000003','qa-warranty-cashier@example.invalid','Warranty QA Cashier','qa',now());
INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES
 ('20000000-0000-4000-8000-000000000001','warranty-qa-a','Warranty QA Shop A','10000000-0000-4000-8000-000000000001',now()+interval '30 days'),
 ('20000000-0000-4000-8000-000000000002','warranty-qa-b','Warranty QA Shop B','10000000-0000-4000-8000-000000000002',now()+interval '30 days');
INSERT INTO memberships(shop_id,user_id,role,active) VALUES
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','OWNER',true),
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','CASHIER',true),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','OWNER',true);
BEGIN;
SELECT set_config('app.shop_id','20000000-0000-4000-8000-000000000001',true);
INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,active)
  VALUES
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Test Phone','TEST-PHONE',10000,true),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','Unwarranted Cable','TEST-CABLE',1000,true);
INSERT INTO warranty_product_policies(shop_id,product_id,duration_months,provider,terms,updated_by)
  VALUES('20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',12,'SHOP','Original receipt required','10000000-0000-4000-8000-000000000001');
INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,status)
  VALUES('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',101,'10000000-0000-4000-8000-000000000003',11000,11000,'POSTED');
INSERT INTO invoice_lines(id,shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id)
  VALUES
 ('50000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',1,'Test Phone',1,10000,10000,'30000000-0000-4000-8000-000000000001'),
 ('50000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',2,'Unwarranted Cable',1,1000,1000,'30000000-0000-4000-8000-000000000002');
DO $warranty$
DECLARE c RECORD;
BEGIN
 SELECT * INTO c FROM warranty_coverages WHERE shop_id='20000000-0000-4000-8000-000000000001';
 IF (SELECT count(*) FROM warranty_coverages WHERE shop_id='20000000-0000-4000-8000-000000000001')<>1
   THEN RAISE EXCEPTION 'Expected one covered line for mixed invoice'; END IF;
 IF c.duration_months<>12 OR c.provider<>'SHOP' OR c.started_at IS NULL OR c.expires_at IS NULL
   OR c.expires_at<>c.started_at+interval '12 months'
   THEN RAISE EXCEPTION 'Incorrect immediate checkout warranty snapshot'; END IF;
 IF c.product_name<>'Test Phone' OR c.quantity<>1
   THEN RAISE EXCEPTION 'Incorrect product identity in snapshot'; END IF;
END $warranty$;
UPDATE warranty_product_policies SET duration_months=24,terms='New policy'
 WHERE shop_id='20000000-0000-4000-8000-000000000001' AND product_id='30000000-0000-4000-8000-000000000001';
DO $warranty$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM warranty_coverages WHERE
  shop_id='20000000-0000-4000-8000-000000000001' AND
  duration_months=12 AND terms='Original receipt required')
  THEN RAISE EXCEPTION 'Historical warranty policy was mutated'; END IF;
END $warranty$;
INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,status,
  tracked_order,customer_name,customer_phone,handover_method,delivery_stage)
 VALUES('40000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001',
 102,'10000000-0000-4000-8000-000000000001',10000,0,'POSTED',true,'Test Buyer','+8801712345678','PICKUP_LATER','PENDING');
INSERT INTO invoice_lines(id,shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery)
 VALUES('50000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001',
 '40000000-0000-4000-8000-000000000002',1,'Test Phone',1,10000,10000,'30000000-0000-4000-8000-000000000001',true);
DO $warranty$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM warranty_coverages WHERE invoice_line_id='50000000-0000-4000-8000-000000000003'
   AND started_at IS NULL AND expires_at IS NULL AND duration_months=24)
   THEN RAISE EXCEPTION 'Tracked order should not start warranty before handover'; END IF;
END $warranty$;
INSERT INTO invoice_handovers(id,shop_id,invoice_id,handed_over_on,actor_user_id)
 VALUES('60000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',
 '40000000-0000-4000-8000-000000000002',CURRENT_DATE,'10000000-0000-4000-8000-000000000001');
INSERT INTO invoice_handover_lines(id,shop_id,invoice_id,handover_id,invoice_line_id,quantity)
 VALUES('70000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',
 '40000000-0000-4000-8000-000000000002','60000000-0000-4000-8000-000000000001',
 '50000000-0000-4000-8000-000000000003',1);
DO $warranty$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM warranty_coverages WHERE invoice_line_id='50000000-0000-4000-8000-000000000003'
   AND started_at IS NOT NULL AND expires_at=started_at+interval '24 months')
   THEN RAISE EXCEPTION 'Handover did not activate warranty'; END IF;
END $warranty$;
COMMIT;

BEGIN;
SELECT set_config('app.shop_id','20000000-0000-4000-8000-000000000002',true);
INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,active)
 VALUES('30000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000002','Test Other Shop Product','OTHER-101',20000,true);
INSERT INTO warranty_product_policies(shop_id,product_id,duration_months,provider,terms,updated_by)
 VALUES('20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003',6,'BRAND','Brand policy','10000000-0000-4000-8000-000000000002');
INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,status)
 VALUES('40000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000002',101,
 '10000000-0000-4000-8000-000000000002',20000,20000,'POSTED');
INSERT INTO invoice_lines(id,shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id)
 VALUES('50000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000002',
 '40000000-0000-4000-8000-000000000003',1,'Test Other Shop Product',1,20000,20000,'30000000-0000-4000-8000-000000000003');
COMMIT;

BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','20000000-0000-4000-8000-000000000001',true);
DO $warranty$
DECLARE visible_count INT;
BEGIN
 SELECT COUNT(*) INTO visible_count FROM warranty_coverages;
 IF visible_count<>2 THEN RAISE EXCEPTION 'Cross-tenant coverage leak or same-tenant records missing: %',visible_count; END IF;
 IF EXISTS(SELECT 1 FROM warranty_coverages WHERE shop_id='20000000-0000-4000-8000-000000000002')
  THEN RAISE EXCEPTION 'Cross-tenant coverage visible in A'; END IF;
END $warranty$;
DO $warranty$
DECLARE denied BOOLEAN:=FALSE;
BEGIN
 BEGIN
  UPDATE warranty_coverages SET product_name='TAMPER' WHERE shop_id='20000000-0000-4000-8000-000000000001';
 EXCEPTION WHEN insufficient_privilege THEN denied:=TRUE;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'Generic app role can change warranty evidence'; END IF;
END $warranty$;
ROLLBACK;
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','20000000-0000-4000-8000-000000000002',true);
DO $warranty$
BEGIN
 IF (SELECT COUNT(*) FROM warranty_coverages)<>1 THEN RAISE EXCEPTION 'Other tenant should see exactly one coverage'; END IF;
 IF EXISTS(SELECT 1 FROM warranty_coverages WHERE shop_id='20000000-0000-4000-8000-000000000001')
  THEN RAISE EXCEPTION 'Cross-tenant coverage visible in B'; END IF;
END $warranty$;
ROLLBACK;
\echo WARRANTY_PG18_SCHEMA_FIXTURE_PASS

