\set ON_ERROR_STOP on
DO $guard$
BEGIN
 IF current_database()<>'ozzyl_warranty_qa' THEN
   RAISE EXCEPTION 'Refusing non-disposable warranty QA database';
 END IF;
END $guard$;
\echo WARRANTY_CLAIM_PG18_SECURITY_QA_START
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','20000000-0000-4000-8000-000000000001',true);
INSERT INTO warranty_claims(id,shop_id,coverage_id,serial_number,complaint,created_by)
 SELECT '80000000-0000-4000-8000-000000000001',w.shop_id,w.id,'TEST-IMEI-001',
 'Synthetic warranty claim: charging does not work','10000000-0000-4000-8000-000000000001'
 FROM warranty_coverages w WHERE w.shop_id='20000000-0000-4000-8000-000000000001'
 AND w.invoice_line_id='50000000-0000-4000-8000-000000000001';
INSERT INTO warranty_claim_events(shop_id,claim_id,status,note,actor_user_id)
 VALUES('20000000-0000-4000-8000-000000000001','80000000-0000-4000-8000-000000000001',
 'OPEN','Synthetic issue received','10000000-0000-4000-8000-000000000001');
DO $check$
DECLARE duplicate_denied BOOLEAN:=FALSE;
BEGIN
 BEGIN
 INSERT INTO warranty_claims(shop_id,coverage_id,serial_number,complaint,created_by)
 SELECT w.shop_id,w.id,'TEST-IMEI-001',
  'Duplicate pending claim by same customer','10000000-0000-4000-8000-000000000001'
 FROM warranty_coverages w
 WHERE w.invoice_line_id='50000000-0000-4000-8000-000000000001';
 EXCEPTION WHEN unique_violation THEN duplicate_denied:=TRUE;
 END;
 IF NOT duplicate_denied THEN RAISE EXCEPTION 'DUPLICATE OPEN CLAIM ACCEPTED'; END IF;
END $check$;
DO $check$
DECLARE mutation_denied BOOLEAN:=FALSE;
BEGIN
 BEGIN
  UPDATE warranty_claim_events SET note='fake evidence'
   WHERE claim_id='80000000-0000-4000-8000-000000000001';
 EXCEPTION WHEN insufficient_privilege OR check_violation THEN mutation_denied:=TRUE;
 END;
 IF NOT mutation_denied THEN RAISE EXCEPTION 'CLAIM EVENT MUTATION ACCEPTED'; END IF;
END $check$;
DO $check$
DECLARE foreign_denied BOOLEAN:=FALSE;
BEGIN
 BEGIN
 INSERT INTO warranty_claims(shop_id,coverage_id,serial_number,complaint,created_by)
 SELECT '20000000-0000-4000-8000-000000000001',w.id,'FORGED-OTHER-SHOP',
  'Attempted foreign shop cross-tenant warranty',
  '10000000-0000-4000-8000-000000000001'
 FROM warranty_coverages w WHERE w.shop_id='20000000-0000-4000-8000-000000000002';
 EXCEPTION WHEN foreign_key_violation THEN foreign_denied:=TRUE;
 END;
 -- RLS hides the foreign coverage, so INSERT SELECT 0 rows is also safe.
 IF EXISTS(SELECT 1 FROM warranty_claims
   WHERE shop_id='20000000-0000-4000-8000-000000000001'
     AND serial_number='FORGED-OTHER-SHOP')
 THEN RAISE EXCEPTION 'FOREIGN TENANT CLAIM ACCEPTED'; END IF;
END $check$;
DO $check$
DECLARE improper_allowed BOOLEAN:=FALSE;
BEGIN
 BEGIN
  UPDATE warranty_claims SET status='RESOLVED'
    WHERE id='80000000-0000-4000-8000-000000000001';
  improper_allowed:=TRUE;
 EXCEPTION WHEN check_violation THEN improper_allowed:=FALSE;
 END;
 IF improper_allowed THEN
  RAISE NOTICE 'VULNERABILITY: direct app SQL changed OPEN to RESOLVED without event';
 ELSE
  RAISE NOTICE 'Direct invalid status jump blocked';
 END IF;
END $check$;
ROLLBACK;
\echo WARRANTY_CLAIM_PG18_SECURITY_QA_END

