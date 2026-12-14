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

-- Direct restricted-API replay on the authentic COGS+GL stack; no second POST.
DO $replay$
DECLARE proof record;
BEGIN
 SELECT batch_id,exact_replay,total_verified_cost_minor INTO proof
 FROM public.restaurant_post_prepared_ingredients(
  '00000000-0000-4000-8000-000000000001'::uuid,
  '00000000-0000-4000-8000-000000000009'::uuid,
  '00000000-0000-4000-8000-000000000004'::uuid,
  '00000000-0000-4000-8000-000000000002'::uuid,
  encode(sha256(convert_to(repeat('r',48),'UTF8')),'hex'),1,
  'rest09_disposable_prepared_0001',
  '[{"ticketItemId":"00000000-0000-4000-8000-000000000010","portions":2}]'::jsonb);
 IF proof.exact_replay IS DISTINCT FROM true
   OR proof.total_verified_cost_minor<>400 THEN
   RAISE EXCEPTION 'REST09_REAL_COGS_GL_REPLAY_FAILED';
 END IF;
END $replay$;
\echo REST09_REAL_COGS_GL_EXACT_REPLAY_PASS
-- Owner-classified cooked batch is not raw inventory. COGS journal stays.
SELECT exact_replay,wasted_batches,wasted_cost_minor
FROM restaurant_cancel_prepared_food_as_waste(
 :'shop'::uuid,:'ticket'::uuid,:'actor'::uuid,
 encode(sha256(convert_to(repeat('r',48),'UTF8')),'hex'),
 1,'rest09_real_waste_request_0001','Fully cooked batch scrapped after preparation');
\echo REST09_REAL_PREPARED_FOOD_WASTE_POSTED
\connect postgres postgres
DO $assert$
DECLARE shop uuid:='00000000-0000-4000-8000-000000000001';
 prod uuid:='00000000-0000-4000-8000-000000000005';
 ticket uuid:='00000000-0000-4000-8000-000000000009';
BEGIN
 IF (SELECT stock_on_hand FROM catalog_products WHERE shop_id=shop AND id=prod)<>300
 OR (SELECT physical_base FROM location_stock
      WHERE shop_id=shop AND product_id=prod)<>300
 OR (SELECT on_hand_base FROM cogs_product_valuations
      WHERE shop_id=shop AND product_id=prod)<>300
 OR (SELECT known_asset_minor FROM cogs_product_valuations
      WHERE shop_id=shop AND product_id=prod)<>600
 OR (SELECT count(*) FROM stock_movements WHERE shop_id=shop AND product_id=prod AND kind='OUT')<>1
 OR (SELECT count(*) FROM cogs_stock_events WHERE shop_id=shop AND product_id=prod
      AND kind='OUT' AND cost_minor=400 AND unknown_reason IS NULL)<>1
 OR (SELECT count(*) FROM gl_journal_entries WHERE shop_id=shop
      AND source_kind='RESTAURANT_PREPARED_COGS'
      AND debit_minor=400 AND credit_minor=400)<>1
 OR (SELECT count(*) FROM restaurant_preparation_journal_links WHERE shop_id=shop
      AND amount_minor=400)<>1
 OR (SELECT count(*) FROM gl_journal_source_audit WHERE shop_id=shop
      AND source_kind='RESTAURANT_PREPARED_COGS')<>1
 OR (SELECT count(*) FROM restaurant_preparation_dispositions d
      JOIN restaurant_preparation_batches b ON b.shop_id=d.shop_id AND b.id=d.batch_id
      WHERE b.shop_id=shop AND b.ticket_id=ticket
       AND d.disposition='FOOD_WASTE' AND d.related_invoice_id IS NULL)<>1
 OR (SELECT status FROM restaurant_tickets WHERE shop_id=shop AND id=ticket)<>'CANCELLED'
 THEN RAISE EXCEPTION 'REST09_FULL_REAL_SOURCE_ASSERTION_FAILED'; END IF;
END $assert$;
\echo REST09_FULL_PG18_REAL_COGS_GL_WASTE_EXACT_ONCE_PASS

-- Real-stack negative case: a newer empty GL mapping must fail *during*
-- PREPARED; genuine stock and derived WAC must roll back with the journal.
INSERT INTO restaurant_tickets(shop_id,id,table_id,ticket_no,status,opened_by)
 VALUES(:'shop','00000000-0000-4000-8000-000000000016',:'tableid',2,
 'SENT_TO_KITCHEN',:'actor');
INSERT INTO restaurant_ticket_items(shop_id,id,ticket_id,product_id,name_snapshot,qty,status,created_by)
 VALUES(:'shop','00000000-0000-4000-8000-000000000017',
 '00000000-0000-4000-8000-000000000016',:'menu','QA cooked food',1,
 'SENT_TO_KITCHEN',:'actor');
INSERT INTO restaurant_kitchen_dispatches(shop_id,id,ticket_id,ticket_version,request_key,snapshot_sha256,snapshot_json,submitted_by)
 VALUES(:'shop','00000000-0000-4000-8000-000000000018',
 '00000000-0000-4000-8000-000000000016',1,'rest09_disposable_kot_0002',
 repeat('e',64),
 jsonb_build_object('ingredientEvidence',jsonb_build_object('sha256',repeat('d',64),
 'plan',jsonb_build_object('kind','RESTAURANT_KOT_INGREDIENT_PLAN','version',1,
 'complete',true,'stockPosted',false,'cogsPosted',false,'missingItems','[]'::jsonb,
 'recipes',jsonb_build_array(jsonb_build_object(
  'ticketItemId','00000000-0000-4000-8000-000000000017',
  'menuProductId',:'menu','portions',1,'recipeVersion',1,'recipeSha256',repeat('b',64),
  'components',jsonb_build_array(jsonb_build_object(
    'ingredientProductId',:'rice','unitCode','G',
    'perPortionBaseUnits','100','requiredBaseUnits','100')))),
 'ingredientTotals',jsonb_build_array(jsonb_build_object(
   'productId',:'rice','unitCode','G','requiredBaseUnits','100'))))),:'actor');
INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by)
 VALUES(:'shop',2,'00000000-0000-4000-8000-000000000019','{}'::jsonb,:'actor');
\connect postgres ozzyl_app
SELECT set_config('app.shop_id',:'shop',false);
SELECT set_config('app.g17_bearer_token',repeat('r',48),false);
\set ON_ERROR_STOP off
BEGIN;
SELECT batch_id FROM public.restaurant_post_prepared_ingredients(
 '00000000-0000-4000-8000-000000000001'::uuid,
 '00000000-0000-4000-8000-000000000016'::uuid,
 '00000000-0000-4000-8000-000000000004'::uuid,
 '00000000-0000-4000-8000-000000000002'::uuid,
 encode(sha256(convert_to(repeat('r',48),'UTF8')),'hex'),
 1,'rest09_real_missing_mapping_0001',
 '[{"ticketItemId":"00000000-0000-4000-8000-000000000017","portions":1}]'::jsonb);
SET CONSTRAINTS restaurant_prepared_cogs_journal_deferred IMMEDIATE;
\set rest09_negative_sqlstate :SQLSTATE
ROLLBACK;
\set ON_ERROR_STOP on
SELECT CASE WHEN :'rest09_negative_sqlstate'='40001' THEN
 'REST09_REAL_GL_MAPPING_DENIED_CORRECTLY' ELSE
 (1/0)::text END;
\connect postgres postgres
DO $rollback$
DECLARE shop uuid:='00000000-0000-4000-8000-000000000001';
 prod uuid:='00000000-0000-4000-8000-000000000005';
BEGIN
 IF (SELECT stock_on_hand FROM catalog_products WHERE shop_id=shop AND id=prod)<>300
 OR (SELECT physical_base FROM location_stock WHERE shop_id=shop AND product_id=prod)<>300
 OR (SELECT known_asset_minor FROM cogs_product_valuations WHERE shop_id=shop AND product_id=prod)<>600
 OR (SELECT count(*) FROM restaurant_preparation_batches WHERE shop_id=shop)<>1
 OR (SELECT count(*) FROM stock_movements WHERE shop_id=shop AND product_id=prod AND kind='OUT')<>1
 OR (SELECT count(*) FROM gl_journal_entries WHERE shop_id=shop
      AND source_kind='RESTAURANT_PREPARED_COGS')<>1
 THEN RAISE EXCEPTION 'REST09_FULL_REAL_GL_MAPPING_ROLLBACK_FAILED'; END IF;
END $rollback$;
\echo REST09_FULL_PG18_REAL_SOURCE_GL_FAILURE_ATOMIC_ROLLBACK_PASS
