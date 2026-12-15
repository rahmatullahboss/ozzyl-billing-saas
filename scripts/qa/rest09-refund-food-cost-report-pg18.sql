\set shop 00000000-0000-4000-8000-000000000001
\set actor 00000000-0000-4000-8000-000000000002
\set branch 00000000-0000-4000-8000-000000000003
\set location 00000000-0000-4000-8000-000000000004
\set rice 00000000-0000-4000-8000-000000000005
\set menu 00000000-0000-4000-8000-000000000006
\set floor 00000000-0000-4000-8000-000000000007
\set tableid 00000000-0000-4000-8000-000000000008
\set ticket 00000000-0000-4000-8000-000000000009
\set item 00000000-0000-4000-8000-000000000010
\set dispatch 00000000-0000-4000-8000-000000000011
\set expense 00000000-0000-4000-8000-000000000012
\set asset 00000000-0000-4000-8000-000000000013
\set request 00000000-0000-4000-8000-000000000014
BEGIN;
SELECT set_config('app.shop_id',:'shop',true);
INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
 VALUES(:'actor','rest09-qa@invalid.example','Disposable owner',repeat('x',128),now());
INSERT INTO shops(id,slug,name,owner_user_id,active_until,subscription_mode)
 VALUES(:'shop','rest09-disposable','Temporary QA shop',:'actor',now()+interval '30 days','ONGOING');
INSERT INTO memberships(shop_id,user_id,role,active) VALUES(:'shop',:'actor','OWNER',true);
INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(
 encode(sha256(convert_to(repeat('r',48),'UTF8')),'hex'),:'actor',now()+interval '2 hours');
INSERT INTO branches(shop_id,id,code,name,created_by)
 VALUES(:'shop',:'branch','QA','QA Branch',:'actor');
INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by)
 VALUES(:'shop',:'location',:'branch','QA_SALE','QA Saleable','SALEABLE',:'actor');
INSERT INTO shop_restaurant_preferences(shop_id,enabled,version,updated_by)
 VALUES(:'shop',true,1,:'actor');
INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,unit_code,track_stock,stock_on_hand,active)
 VALUES(:'shop',:'rice','QA rice ingredient',20,'G',true,500,true),
 (:'shop',:'menu','QA cooked food',500,'PCS',false,0,true);
INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base)
 VALUES(:'shop',:'location',:'rice',500,0);
INSERT INTO cogs_opening_evidence(shop_id,product_id,physical_base,approved_asset_minor,evidence_reference,approved_by)
 VALUES(:'shop',:'rice',500,1000,'QA-ORIGINAL-OWNER-OPENING',:'actor');
INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest,approved_at,approved_by)
 VALUES(:'shop','ACTIVE',1,'qa-source',repeat('a',64),now(),:'actor');
INSERT INTO restaurant_floors(shop_id,id,name,created_by,updated_by)
 VALUES(:'shop',:'floor','QA Floor',:'actor',:'actor');
INSERT INTO restaurant_tables(shop_id,id,floor_id,name,created_by,updated_by)
 VALUES(:'shop',:'tableid',:'floor','QA Table',:'actor',:'actor');
INSERT INTO restaurant_tickets(shop_id,id,table_id,ticket_no,status,opened_by)
 VALUES(:'shop',:'ticket',:'tableid',1,'SENT_TO_KITCHEN',:'actor');
INSERT INTO restaurant_ticket_items(shop_id,id,ticket_id,product_id,name_snapshot,qty,status,created_by)
 VALUES(:'shop',:'item',:'ticket',:'menu','QA cooked food',2,'SENT_TO_KITCHEN',:'actor');
INSERT INTO restaurant_recipe_versions(shop_id,menu_product_id,version,component_count,snapshot_sha256,published_by)
 VALUES(:'shop',:'menu',1,1,repeat('b',64),:'actor');
INSERT INTO restaurant_recipe_components(shop_id,menu_product_id,recipe_version,position,ingredient_product_id,unit_code,base_units_per_portion)
 VALUES(:'shop',:'menu',1,0,:'rice','G',100);
INSERT INTO restaurant_recipe_current(shop_id,menu_product_id,recipe_version,revision,published_by)
 VALUES(:'shop',:'menu',1,1,:'actor');
INSERT INTO restaurant_kitchen_dispatches(shop_id,id,ticket_id,ticket_version,request_key,snapshot_sha256,snapshot_json,submitted_by)
 VALUES(:'shop',:'dispatch',:'ticket',1,'rest09_disposable_kot_0001',repeat('c',64),
 jsonb_build_object('ingredientEvidence',jsonb_build_object('sha256',repeat('d',64),
 'plan',jsonb_build_object('kind','RESTAURANT_KOT_INGREDIENT_PLAN','version',1,'complete',true,
 'stockPosted',false,'cogsPosted',false,'missingItems','[]'::jsonb,
 'recipes',jsonb_build_array(jsonb_build_object('ticketItemId',:'item','menuProductId',:'menu',
 'portions',2,'recipeVersion',1,'recipeSha256',repeat('b',64),
 'components',jsonb_build_array(jsonb_build_object('ingredientProductId',:'rice',
 'unitCode','G','perPortionBaseUnits','100','requiredBaseUnits','200')))),
 'ingredientTotals',jsonb_build_array(jsonb_build_object('productId',:'rice',
 'unitCode','G','requiredBaseUnits','200'))))),:'actor');
INSERT INTO gl_fiscal_policies(shop_id,fiscal_year_start_month,configured_by)
 VALUES(:'shop',1,:'actor');
INSERT INTO gl_chart_accounts(shop_id,id,code,name,kind,created_by)
 VALUES(:'shop',:'expense','FOOD.COGS','Food Cost','EXPENSE',:'actor'),
 (:'shop',:'asset','RAW.ASSET','Raw Ingredient Asset','ASSET',:'actor');
INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by)
 VALUES(:'shop',1,:'request',jsonb_build_object(
 'COGS_EXPENSE',jsonb_build_object('accountId',:'expense','accountRevision','1'),
 'INVENTORY_ASSET',jsonb_build_object('accountId',:'asset','accountRevision','1')),:'actor');
INSERT INTO gl_accounting_periods(shop_id,period_start,status,revision,last_request_id,changed_by)
 VALUES(:'shop',date_trunc('month',now())::date,'OPEN',1,:'request',:'actor');
INSERT INTO restaurant_ingredient_posting_authority(shop_id,enabled,approved_at,approved_by)
 VALUES(:'shop',true,now(),:'actor');
COMMIT;
\echo REST09_AUTHENTIC_DATA_SEEDED
\connect postgres ozzyl_app
SELECT set_config('app.shop_id',:'shop',false);
SELECT set_config('app.g17_bearer_token',repeat('r',48),false);
BEGIN;
SELECT batch_id,exact_replay,total_verified_cost_minor FROM restaurant_post_prepared_ingredients(
 :'shop'::uuid,:'ticket'::uuid,:'location'::uuid,:'actor'::uuid,
 encode(sha256(convert_to(repeat('r',48),'UTF8')),'hex'),
 1,'rest09_disposable_prepared_0001',
 jsonb_build_array(jsonb_build_object('ticketItemId',:'item','portions',2)));
SET CONSTRAINTS restaurant_prepared_cogs_journal_deferred IMMEDIATE;
COMMIT;
\echo REST09_AUTHENTIC_POSTED
SELECT stock_on_hand FROM catalog_products WHERE shop_id=:'shop' AND id=:'rice';
SELECT count(*) FROM restaurant_preparation_journal_links WHERE shop_id=:'shop';


\echo REST09_REAL_REFUND_SCENARIO_SEED
\connect postgres postgres
SELECT set_config('app.shop_id','00000000-0000-4000-8000-000000000001',false);
SELECT set_config('app.g17_bearer_token',repeat('r',48),false);
BEGIN;
INSERT INTO public.gl_chart_accounts(shop_id,id,code,name,kind,created_by)
VALUES
('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000021','AR.CUSTOMER','Customer Receivable','ASSET','00000000-0000-4000-8000-000000000002'),
('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000022','FOOD.REVENUE','Food Sales Revenue','REVENUE','00000000-0000-4000-8000-000000000002'),
('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000023','CASH.CLEARING','Cash Recorded Clearing','ASSET','00000000-0000-4000-8000-000000000002');
INSERT INTO public.gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by)
VALUES('00000000-0000-4000-8000-000000000001',2,
'00000000-0000-4000-8000-000000000024',
jsonb_build_object(
'COGS_EXPENSE',jsonb_build_object('accountId','00000000-0000-4000-8000-000000000012','accountRevision','1'),
'INVENTORY_ASSET',jsonb_build_object('accountId','00000000-0000-4000-8000-000000000013','accountRevision','1'),
'RECEIVABLE',jsonb_build_object('accountId','00000000-0000-4000-8000-000000000021','accountRevision','1'),
'SALES_REVENUE',jsonb_build_object('accountId','00000000-0000-4000-8000-000000000022','accountRevision','1'),
'CASH_RECORDED_CLEARING',jsonb_build_object('accountId','00000000-0000-4000-8000-000000000023','accountRevision','1')
),'00000000-0000-4000-8000-000000000002');
INSERT INTO public.invoices(shop_id,id,invoice_no,cashier_user_id,status,total_minor,paid_minor,
 discount_minor,issue_branch_id,tracked_order,created_at)
VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000025',
1,'00000000-0000-4000-8000-000000000002','POSTED',1000,1000,0,
'00000000-0000-4000-8000-000000000003',false,clock_timestamp()-interval '30 seconds');
INSERT INTO public.invoice_lines(shop_id,id,invoice_id,line_no,description,
 quantity,unit_price_minor,total_minor,product_id)
VALUES('00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000026','00000000-0000-4000-8000-000000000025',
1,'QA cooked food',2,500,1000,'00000000-0000-4000-8000-000000000006');
INSERT INTO public.invoice_payments(shop_id,id,invoice_id,method,amount_minor,
 collected_branch_id,received_by,received_at,received_on)
VALUES('00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000027','00000000-0000-4000-8000-000000000025',
'CASH',1000,'00000000-0000-4000-8000-000000000003',
'00000000-0000-4000-8000-000000000002',clock_timestamp(),
(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date);
UPDATE public.restaurant_tickets SET status='BILLED',version=2,closed_at=clock_timestamp(),
closed_by='00000000-0000-4000-8000-000000000002'
WHERE shop_id='00000000-0000-4000-8000-000000000001' AND id='00000000-0000-4000-8000-000000000009';
INSERT INTO public.restaurant_ticket_bill_links(shop_id,ticket_id,invoice_id,ticket_version,
snapshot_sha256,linked_by)
VALUES('00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000009',
'00000000-0000-4000-8000-000000000025',2,
repeat('c',64),'00000000-0000-4000-8000-000000000002');
INSERT INTO public.restaurant_preparation_dispositions(shop_id,batch_id,disposition,
related_invoice_id,reason,recorded_by)
SELECT b.shop_id,b.id,'FOOD_SOLD','00000000-0000-4000-8000-000000000025',
 'QA synthetic canonical link with original approved source',
 '00000000-0000-4000-8000-000000000002'
FROM public.restaurant_preparation_batches b WHERE b.shop_id='00000000-0000-4000-8000-000000000001'
 AND b.ticket_id='00000000-0000-4000-8000-000000000009';
INSERT INTO public.restaurant_prepared_refund_authority(shop_id,enabled,approved_at,approved_by)
VALUES('00000000-0000-4000-8000-000000000001',true,now(),
 '00000000-0000-4000-8000-000000000002');
COMMIT;
\echo REST09_ORIGINAL_INVOICE_SOURCE_SEEDED
SELECT journal_id,receipt_digest,exact_replay FROM public.g17_post_immediate_invoice_engine(
 '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000025');
SELECT journal_id,receipt_digest,exact_replay FROM public.g17_post_recorded_payment_engine(
 '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000027');
\echo REST09_ORIGINAL_ISSUE_AND_PAYMENT_GL_VERIFIED
\connect postgres ozzyl_app
SELECT set_config('app.shop_id','00000000-0000-4000-8000-000000000001',false);
SELECT set_config('app.g17_bearer_token',repeat('r',48),false);
SELECT refund_id,invoice_reversal_id,recorded_refund_gl_id,exact_replay,recorded_only,raw_ingredient_restored
 FROM public.restaurant_record_full_prepared_refund(
 '00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000025',
 '00000000-0000-4000-8000-000000000002',
 encode(sha256(convert_to(repeat('r',48),'UTF8')),'hex'),
 'rest09_original_cash_refund_0001',1000,'CASH','Full recorded food refund, no stock restoration',NULL);
\echo REST09_REFUND_FIRST_POST_PASS

\echo REST09_REFUND_REPLAY_AND_STOCK_PROOF
DO $verified_replay$
DECLARE original record;again record;
BEGIN
 SELECT r.* INTO original FROM public.restaurant_prepared_refund_receipts r
 WHERE r.shop_id='00000000-0000-4000-8000-000000000001'::uuid
 AND r.invoice_id='00000000-0000-4000-8000-000000000025'::uuid;
 SELECT refund_id,invoice_reversal_id,recorded_refund_gl_id,
 exact_replay,recorded_only,raw_ingredient_restored
 INTO again FROM public.restaurant_record_full_prepared_refund(
 '00000000-0000-4000-8000-000000000001'::uuid,
 '00000000-0000-4000-8000-000000000025'::uuid,
 '00000000-0000-4000-8000-000000000002'::uuid,
 encode(sha256(convert_to(repeat('r',48),'UTF8')),'hex'),
 'rest09_original_cash_refund_0001',1000,'CASH',
 'Full recorded food refund, no stock restoration',NULL);
 IF NOT FOUND OR again.refund_id IS DISTINCT FROM original.refund_id OR
  again.invoice_reversal_id IS DISTINCT FROM original.invoice_reversal_id OR
  again.recorded_refund_gl_id IS DISTINCT FROM original.recorded_refund_gl_id OR
  again.exact_replay IS DISTINCT FROM true OR
  again.recorded_only IS DISTINCT FROM true OR
  again.raw_ingredient_restored IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'REST09_FULL_REFUND_REPLAY_MISMATCH'; END IF;
END $verified_replay$;
\echo REST09_EXACT_REFUND_REPLAY_PASS
DO $reject_altered$
BEGIN
 PERFORM public.restaurant_record_full_prepared_refund(
 '00000000-0000-4000-8000-000000000001'::uuid,
 '00000000-0000-4000-8000-000000000025'::uuid,
 '00000000-0000-4000-8000-000000000002'::uuid,
 encode(sha256(convert_to(repeat('r',48),'UTF8')),'hex'),
 'rest09_different_cash_refund_0002',1000,'CASH',
 'Full recorded food refund, no stock restoration',NULL);
 RAISE EXCEPTION 'REST09_REFUND_DUPLICATE_UNEXPECTEDLY_ACCEPTED';
EXCEPTION WHEN SQLSTATE '23514' THEN
 IF SQLERRM <> 'RESTAURANT_REFUND_REPLAY_CONFLICT' THEN RAISE; END IF;
END $reject_altered$;
\echo REST09_DIFFERENT_KEY_SECOND_REFUND_REJECTED
\connect postgres postgres
SELECT set_config('app.shop_id','00000000-0000-4000-8000-000000000001',false);
DO $original_retail_guard$
BEGIN
 INSERT INTO public.invoices(shop_id,id,invoice_no,cashier_user_id,status,total_minor,paid_minor,
  discount_minor,issue_branch_id,tracked_order,created_at)
 VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000028',
 2,'00000000-0000-4000-8000-000000000002','REFUNDED',300,300,0,
 '00000000-0000-4000-8000-000000000003',false,clock_timestamp()-interval '10 seconds');
 INSERT INTO public.invoice_lines(shop_id,id,invoice_id,line_no,description,
  quantity,unit_price_minor,total_minor,product_id)
 VALUES('00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000029','00000000-0000-4000-8000-000000000028',
 1,'Other refund without physical evidence',1,300,300,
 '00000000-0000-4000-8000-000000000006');
 INSERT INTO public.refund_records(shop_id,invoice_id,actor_user_id,original_cashier_user_id,
   amount_minor,method,reason,refund_branch_id)
 VALUES('00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000028','00000000-0000-4000-8000-000000000002',
 '00000000-0000-4000-8000-000000000002',300,'CASH',
 'Unlinked original retail G16 refund must not bypass stock', '00000000-0000-4000-8000-000000000003');
 EXECUTE 'SET CONSTRAINTS g16_immediate_refund_complete IMMEDIATE';
 RAISE EXCEPTION 'REST09_ORIGINAL_G16_GUARD_UNEXPECTED_BYPASS';
EXCEPTION WHEN SQLSTATE '23514' THEN
 IF SQLERRM NOT LIKE 'G16_IMMEDIATE_REFUND_INCOMPLETE%' THEN RAISE; END IF;
END $original_retail_guard$;
\echo REST09_ORIGINAL_RETAIL_G16_REFUND_GUARD_PRESERVED
DO $totals$
DECLARE s uuid:='00000000-0000-4000-8000-000000000001';
       p uuid:='00000000-0000-4000-8000-000000000005';
BEGIN
 IF (SELECT stock_on_hand FROM catalog_products WHERE shop_id=s AND id=p)<>300
 OR (SELECT physical_base FROM location_stock WHERE shop_id=s AND product_id=p)<>300
 OR (SELECT known_asset_minor FROM cogs_product_valuations WHERE shop_id=s AND product_id=p)<>600
 OR (SELECT count(*) FROM stock_movements sm JOIN invoice_lines l ON l.shop_id=sm.shop_id AND sm.invoice_line_id=l.id
    WHERE sm.shop_id=s AND l.invoice_id='00000000-0000-4000-8000-000000000025'::uuid
    AND sm.kind IN('REFUND','VOID'))<>0
 OR (SELECT count(*) FROM refund_records WHERE shop_id=s)<>1
 OR (SELECT count(*) FROM restaurant_prepared_refund_receipts WHERE shop_id=s)<>1
 OR (SELECT count(*) FROM restaurant_prepared_refund_payment_sources WHERE shop_id=s)<>1
 OR (SELECT COALESCE(sum(amount_minor),0) FROM restaurant_prepared_refund_payment_sources WHERE shop_id=s)<>1000
 OR (SELECT count(*) FROM gl_journal_entries WHERE shop_id=s AND source_kind='RESTAURANT_PREPARED_COGS')<>1
 OR (SELECT count(*) FROM gl_journal_entries WHERE shop_id=s AND source_kind='INVOICE_ISSUED')<>1
 OR (SELECT count(*) FROM gl_journal_entries WHERE shop_id=s AND source_kind='INVOICE_PAYMENT_RECORDED')<>1
 OR (SELECT count(*) FROM gl_journal_entries WHERE shop_id=s AND source_kind='JOURNAL_REVERSAL')<>1
 OR (SELECT count(*) FROM gl_journal_entries WHERE shop_id=s AND source_kind='REFUND_RECORDED')<>1
 OR (SELECT count(*) FROM gl_journal_source_audit WHERE shop_id=s AND source_kind='REFUND_RECORDED')<>1
 OR EXISTS(SELECT 1 FROM invoices WHERE shop_id=s AND id='00000000-0000-4000-8000-000000000028'::uuid)
 THEN RAISE EXCEPTION 'REST09_REFUND_REAL_G16_GL_STOCK_EXACT_ONCE_INVARIANT_FAILED'; END IF;
END $totals$;
\echo REST09_FULL_PG18_RECORDED_REFUND_GL_AND_NONRESTOCK_PASS

\connect postgres ozzyl_app
SELECT set_config('app.shop_id','00000000-0000-4000-8000-000000000001',false);
DO $food_report_refund$
DECLARE report_row record;
BEGIN
 SELECT * INTO report_row FROM (
   WITH batch_cost AS (
    SELECT b.id,l.amount_minor,
      CASE WHEN d.disposition='FOOD_SOLD'
        AND EXISTS(SELECT 1 FROM restaurant_prepared_refund_receipts r
          WHERE r.shop_id=b.shop_id AND r.ticket_id=b.ticket_id
            AND r.invoice_id=d.related_invoice_id AND r.total_minor>0)
       THEN 'FOOD_REFUNDED'
       ELSE COALESCE(d.disposition,'UNCLASSIFIED') END AS cost_disposition
    FROM restaurant_preparation_batches b
    LEFT JOIN restaurant_preparation_journal_links l
      ON l.shop_id=b.shop_id AND l.batch_id=b.id
    LEFT JOIN restaurant_preparation_dispositions d
      ON d.shop_id=b.shop_id AND d.batch_id=b.id
    WHERE b.shop_id='00000000-0000-4000-8000-000000000001'::uuid
     AND b.recorded_at>=(date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka')::date::date::timestamp AT TIME ZONE 'Asia/Dhaka')
     AND b.recorded_at<(((date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka')::date::date+INTERVAL '1 month')::timestamp)
                        AT TIME ZONE 'Asia/Dhaka')
   )
   SELECT COUNT(*)::text AS batch_count,
    COUNT(amount_minor)::text AS journal_count,
    COUNT(*) FILTER (WHERE cost_disposition='FOOD_SOLD')::text AS sold_batches,
    COUNT(*) FILTER (WHERE cost_disposition='FOOD_WASTE')::text AS waste_batches,
    COUNT(*) FILTER (WHERE cost_disposition='FOOD_REFUNDED')::text AS refunded_batches,
    COUNT(*) FILTER (WHERE cost_disposition='UNCLASSIFIED')::text AS unclassified_batches,
    COALESCE(SUM(amount_minor),0)::text AS verified_total_minor,
    COALESCE(SUM(amount_minor) FILTER (WHERE cost_disposition='FOOD_SOLD'),0)::text AS sold_minor,
    COALESCE(SUM(amount_minor) FILTER (WHERE cost_disposition='FOOD_WASTE'),0)::text AS waste_minor,
    COALESCE(SUM(amount_minor) FILTER (WHERE cost_disposition='FOOD_REFUNDED'),0)::text AS refunded_minor,
    COALESCE(SUM(amount_minor) FILTER (WHERE cost_disposition='UNCLASSIFIED'),0)::text AS unclassified_minor,
    COUNT(*) FILTER (WHERE amount_minor IS NULL)::text AS missing_journal_batches
   FROM batch_cost) report_row;
 IF report_row.batch_count<>'1' OR report_row.journal_count<>'1'
   OR report_row.refunded_batches<>'1' OR report_row.refunded_minor<>'400'
   OR report_row.sold_batches<>'0' OR report_row.sold_minor<>'0'
   OR report_row.waste_batches<>'0' OR report_row.waste_minor<>'0'
   OR report_row.unclassified_batches<>'0'
   OR report_row.verified_total_minor<>'400'
   OR report_row.missing_journal_batches<>'0'
 THEN RAISE EXCEPTION 'REST09_REFUNDED_COST_REPORT_DOUBLE_COUNT_OR_GL_DRIFT'; END IF;
END $food_report_refund$;
\echo REST09_ORIGINAL_FOOD_REFUNDED_COGS_REPORT_PASS
