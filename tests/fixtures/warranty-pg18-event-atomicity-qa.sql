\set ON_ERROR_STOP on
DO $guard$
BEGIN
 IF current_database()<>'ozzyl_warranty_qa' THEN
   RAISE EXCEPTION 'Refusing non-disposable warranty QA database';
 END IF;
END $guard$;
\echo WARRANTY_EVENT_ATOMICITY_QA_START
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','20000000-0000-4000-8000-000000000001',true);
DO $assert$
DECLARE denied BOOLEAN:=FALSE;
BEGIN
 BEGIN
  INSERT INTO warranty_claims(id,shop_id,coverage_id,serial_number,complaint,created_by)
   SELECT '80000000-0000-4000-8000-000000000002',w.shop_id,w.id,'EVENT-TEST-001',
    'Claim insert missing service evidence','10000000-0000-4000-8000-000000000001'
   FROM warranty_coverages w WHERE w.invoice_line_id='50000000-0000-4000-8000-000000000001';
  SET CONSTRAINTS warranty_claim_has_event IMMEDIATE;
 EXCEPTION WHEN check_violation THEN denied:=TRUE;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'Claim without event was accepted'; END IF;
END $assert$;
ROLLBACK;
\echo INSERT_WITH_EVENT
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','20000000-0000-4000-8000-000000000001',true);
INSERT INTO warranty_claims(id,shop_id,coverage_id,serial_number,complaint,created_by)
 SELECT '80000000-0000-4000-8000-000000000002',w.shop_id,w.id,'EVENT-TEST-001',
  'Claim created with matching service event','10000000-0000-4000-8000-000000000001'
 FROM warranty_coverages w WHERE w.invoice_line_id='50000000-0000-4000-8000-000000000001';
INSERT INTO warranty_claim_events(shop_id,claim_id,status,note,actor_user_id)
 VALUES('20000000-0000-4000-8000-000000000001','80000000-0000-4000-8000-000000000002',
 'OPEN','Claim created with evidence','10000000-0000-4000-8000-000000000001');
SET CONSTRAINTS warranty_claim_has_event IMMEDIATE;
COMMIT;
\echo MISSING_TRANSITION_EVENT
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','20000000-0000-4000-8000-000000000001',true);
DO $assert$
DECLARE denied BOOLEAN:=FALSE;
BEGIN
 BEGIN
  UPDATE warranty_claims SET status='IN_REPAIR'
    WHERE shop_id='20000000-0000-4000-8000-000000000001'
     AND id='80000000-0000-4000-8000-000000000002';
  SET CONSTRAINTS warranty_claim_has_event IMMEDIATE;
 EXCEPTION WHEN check_violation THEN denied:=TRUE;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'Claim status update without event was accepted'; END IF;
END $assert$;
ROLLBACK;
\echo VALID_TRANSITION_EVENT
BEGIN;
SET LOCAL ROLE ozzyl_app;
SELECT set_config('app.shop_id','20000000-0000-4000-8000-000000000001',true);
UPDATE warranty_claims SET status='IN_REPAIR' WHERE
 shop_id='20000000-0000-4000-8000-000000000001'
 AND id='80000000-0000-4000-8000-000000000002';
INSERT INTO warranty_claim_events(shop_id,claim_id,status,note,actor_user_id)
 VALUES('20000000-0000-4000-8000-000000000001','80000000-0000-4000-8000-000000000002',
 'IN_REPAIR','Repair workshop accepted item','10000000-0000-4000-8000-000000000001');
SET CONSTRAINTS warranty_claim_has_event IMMEDIATE;
COMMIT;
BEGIN;
SELECT set_config('app.shop_id','20000000-0000-4000-8000-000000000001',true);
DO $assert$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM warranty_claims WHERE
   id='80000000-0000-4000-8000-000000000002' AND status='IN_REPAIR') THEN
   RAISE EXCEPTION 'Valid claim transition failed to persist'; END IF;
 IF (SELECT count(*) FROM warranty_claim_events WHERE
   claim_id='80000000-0000-4000-8000-000000000002')<>2 THEN
   RAISE EXCEPTION 'Expected exactly two immutable service events'; END IF;
END $assert$;
ROLLBACK;
\echo WARRANTY_EVENT_ATOMICITY_QA_PASS

