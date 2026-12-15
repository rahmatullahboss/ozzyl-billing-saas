/** REST09E surgical COGS predecessor+restricted-authority smoke, disposable PG18 only.
 * This is a schema/permission gate, NOT a full production-stock integration test.
 */
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const n='rest09e-pg18-'+process.pid+'-'+randomUUID().slice(0,6);
const paths=process.argv.slice(2);
if(paths.length!==8)throw new Error('Usage: node script 343.sql 344.sql 345.sql 346.sql 347.sql 202.sql 206.sql 257.sql');
const source=paths.map(path=>readFileSync(path,'utf8'));
function between(full,start,end){const i=full.indexOf(start),j=full.indexOf(end,i);if(i<0||j<0)throw new Error('Historical predecessor anchor missing: '+start);return full.slice(i,j+end.length);}
let started=false,pass=0;
function run(args,{input,failOk=false}={}){
 const r=spawnSync('docker',args,{encoding:'utf8',input,timeout:180000});
 if(r.error||(!failOk&&r.status!==0))throw new Error((r.error?.message??r.stderr??r.stdout).slice(0,1500));
 return r;
}
function pg(sql,role='postgres',failOk=false){
 return run(['exec','-i',n,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-U',role,'-d','postgres'],
  {input:sql,failOk});
}
function ok(label,sql,result,role='postgres'){
 const r=pg(sql,role);
 if(r.stdout.trim()!==result)throw new Error(label+': '+JSON.stringify(r.stdout.trim())+' expected '+result);
 pass++;console.log('PASS '+label);
}
function denied(label,sql,match,role='postgres'){
 const r=pg(sql,role,true);
 if(r.status===0||!r.stderr.includes(match))throw new Error(label+': '+r.stderr.slice(0,700));
 pass++;console.log('PASS '+label+' denied');
}
const shop='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002';
try{
 run(['run','-d','--rm','--network','none','--name',n,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18-alpine']);started=true;
 let ready=false,consecutive=0;for(let i=0;i<100;i++){
  if(run(['exec',n,'pg_isready','-U','postgres'],{failOk:true}).status===0)consecutive++;
  else consecutive=0;
  if(consecutive>=8){ready=true;break;}
  // Official entrypoint briefly starts and stops an initialization server.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,200);
 }
 if(!ready)throw new Error('PG18 not ready');
 ok('PG18 engine','SHOW server_version_num;','180006');
 pg(`
CREATE ROLE ozzyl_app LOGIN;
CREATE ROLE ozzyl_g16_bill_poster NOLOGIN;
CREATE TABLE public.shops(id uuid PRIMARY KEY);
CREATE TABLE public.users(id uuid PRIMARY KEY);
CREATE TABLE public.restaurant_tickets(shop_id uuid,id uuid,version bigint,status text,closed_by uuid,closed_at timestamptz,updated_at timestamptz,PRIMARY KEY(shop_id,id));
CREATE TABLE public.restaurant_ticket_items(shop_id uuid,id uuid,PRIMARY KEY(shop_id,id));
CREATE TABLE public.restaurant_kitchen_dispatches(shop_id uuid,id uuid,PRIMARY KEY(shop_id,id));
CREATE TABLE public.inventory_locations(shop_id uuid,id uuid,PRIMARY KEY(shop_id,id));
CREATE TABLE public.location_stock(shop_id uuid,location_id uuid,product_id uuid,PRIMARY KEY(shop_id,location_id,product_id));
CREATE TABLE public.stock_movements(shop_id uuid,id uuid,kind text,reason text,product_id uuid,
 purchase_receipt_line_id uuid,delta_pieces bigint,before_pieces bigint,after_pieces bigint,
 location_id uuid,actor_user_id uuid,PRIMARY KEY(shop_id,id));
CREATE TABLE public.cogs_stock_events(shop_id uuid,id uuid,product_id uuid,kind text,
 stock_movement_id uuid,source_purchase_receipt_line_id uuid,physical_base bigint,
 on_hand_before bigint,on_hand_after bigint,valuation_version bigint,cost_minor bigint,
 unknown_reason text,asset_before bigint,asset_after bigint,source_evidence jsonb,PRIMARY KEY(shop_id,id));
CREATE TABLE public.purchase_receipt_lines(shop_id uuid,id uuid,product_id uuid,order_id uuid,
 purchase_order_line_id uuid,received_pack_quantity numeric,received_base_units bigint,
 received_cost_minor bigint,stock_before bigint,stock_after bigint);
CREATE TABLE public.purchase_order_lines(shop_id uuid,id uuid,purchase_order_id uuid,product_id uuid,
 base_units_per_pack bigint,unit_cost_minor bigint);
CREATE TABLE public.product_pack_allocations(shop_id uuid,product_id uuid);
CREATE TABLE public.product_bundle_components(shop_id uuid,product_id uuid);

CREATE TABLE public.cogs_opening_evidence(shop_id uuid,id uuid,product_id uuid);
CREATE TABLE public.pharmacy_product_controls(shop_id uuid,id uuid);
CREATE TABLE public.restaurant_recipe_versions(shop_id uuid,id uuid);
CREATE TABLE public.restaurant_recipe_components(shop_id uuid,id uuid);
CREATE TABLE public.invoices(shop_id uuid,id uuid,status text,cashier_user_id uuid,PRIMARY KEY(shop_id,id));
CREATE TABLE public.restaurant_ticket_bill_links(shop_id uuid,ticket_id uuid,invoice_id uuid,linked_by uuid);
CREATE TABLE public.audit_events(shop_id uuid,user_id uuid,action text,target_id uuid,detail jsonb);
CREATE TABLE public.gl_journal_entries(shop_id uuid,id uuid,effective_day date,source_kind text,source_id text,
 source_digest text,fiscal_revision bigint,mapping_revision bigint,reverses_id uuid,lines jsonb,
 debit_minor bigint,credit_minor bigint,receipt_digest text,recorded_at timestamptz,PRIMARY KEY(shop_id,id));
CREATE TABLE public.gl_journal_source_audit(shop_id uuid,journal_id uuid,source_kind text,
 source_id text,source_digest text,actor_id uuid);
CREATE TABLE public.gl_chart_accounts(shop_id uuid,id uuid,code text,name text,kind text,active boolean,revision bigint);
CREATE TABLE public.gl_fiscal_policies(shop_id uuid,revision bigint);
CREATE TABLE public.gl_payment_mapping_revisions(shop_id uuid,revision bigint,slots jsonb);
CREATE TABLE public.gl_accounting_periods(shop_id uuid,period_start date,status text,revision bigint);
CREATE FUNCTION public.g17_chart_owner_authorized(p_shop uuid) RETURNS boolean LANGUAGE sql AS 'SELECT nullif(current_setting(''app.g17_bearer_token'',true),'''')=''[REDACTED_SECRET]'' AND p_shop=nullif(current_setting(''app.shop_id'',true),'''')::uuid';
CREATE FUNCTION public.restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.cogs_record_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='PURCHASE' THEN NULL;
 ELSIF NEW.kind='SALE' OR (true) THEN NULL;
 END IF;
 -- pharmacy_g16_held_relocations from SQL206 predecessor
 RETURN NEW;
END $$;
INSERT INTO public.shops VALUES('${shop}');
INSERT INTO public.users VALUES('${actor}');
GRANT USAGE ON SCHEMA public TO ozzyl_app,ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean)
  TO ozzyl_g16_bill_poster;
GRANT INSERT ON public.invoices,public.restaurant_ticket_bill_links TO ozzyl_app;
GRANT UPDATE(status,version) ON public.restaurant_tickets TO ozzyl_app;
GRANT SELECT ON public.restaurant_tickets,public.invoices,public.restaurant_ticket_bill_links TO ozzyl_app;
GRANT SELECT,UPDATE(status) ON public.invoices TO ozzyl_g16_bill_poster;

ALTER TABLE public.gl_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_journal_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.gl_journal_source_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_journal_source_audit FORCE ROW LEVEL SECURITY;
ALTER TABLE public.gl_chart_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_chart_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.gl_fiscal_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_fiscal_policies FORCE ROW LEVEL SECURITY;
ALTER TABLE public.gl_payment_mapping_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_payment_mapping_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.gl_accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_accounting_periods FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON public.stock_movements,public.cogs_stock_events TO ozzyl_g16_bill_poster;

`);
 // Reproduce original SQL202 source and exact SQL206 mutation.
 pg(between(source[5],'CREATE OR REPLACE FUNCTION public.cogs_record_stock_movement()','\nEND $$;'));
 const historic206=source[6],anchor=historic206.indexOf("SELECT pg_get_functiondef('public.cogs_record_stock_movement()");
 const ps=historic206.lastIndexOf('DO $patch$',anchor),pe=historic206.indexOf('END $patch$;',anchor);
 if(anchor<0||ps<0||pe<0)throw new Error('SQL206 COGS patch missing');
 pg(historic206.slice(ps,pe+('END $patch$;').length));
 pass++;console.log('PASS original SQL202 + SQL206 predecessor source installed');
 for(let i=0;i<5;i++){const r=pg(source[i]);if(r.status!==0)throw new Error('migration '+(343+i)+' failed: '+r.stderr);pass++;console.log('PASS migration '+(343+i)+' syntax + grants');}
 ok('original 202 transfer-loss and supplier-retain branches preserved',`SELECT position('G16 approved transfer loss' IN pg_get_functiondef('public.cogs_record_stock_movement()'::regprocedure))>0 AND position('pharmacy_g16_held_relocations' IN pg_get_functiondef('public.cogs_record_stock_movement()'::regprocedure))>0;`,'t');
 ok('predecessor branch preserved',`SELECT position('pharmacy_g16_held_relocations' IN pg_get_functiondef('public.cogs_record_stock_movement()'::regprocedure))>0;`,'t');
 ok('full original receipt/PO cost verifier restricted',`SELECT NOT has_function_privilege('ozzyl_app','public.restaurant_ingredient_source_verified(uuid,uuid)','EXECUTE');`,'t');
 ok('new exact source condition added',`SELECT position('restaurant_preparation_intents' IN pg_get_functiondef('public.cogs_record_stock_movement()'::regprocedure))>0;`,'t');
 ok('posting authority defaults OFF',`SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='restaurant_ingredient_posting_authority' AND column_name='enabled';`,'false');
 ok('all five source tables FORCE RLS',`SELECT count(*) FROM pg_class WHERE oid IN ('public.restaurant_preparation_batches'::regclass,'public.restaurant_preparation_portions'::regclass,'public.restaurant_preparation_ingredients'::regclass,'public.restaurant_preparation_intents'::regclass,'public.restaurant_preparation_dispositions'::regclass) AND relrowsecurity AND relforcerowsecurity;`,'5');
 ok('app cannot mutate preparation source',`SELECT NOT has_table_privilege('ozzyl_app','public.restaurant_preparation_intents','INSERT') AND NOT has_table_privilege('ozzyl_app','public.restaurant_preparation_ingredients','UPDATE') AND NOT has_table_privilege('ozzyl_app','public.restaurant_preparation_batches','DELETE');`,'t');
 ok('restricted function owned by no-login poster',`SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='public.restaurant_post_prepared_ingredients(uuid,uuid,uuid,uuid,text,bigint,text,jsonb)'::regprocedure;`,'ozzyl_g16_bill_poster');
 denied('no default app-enabled writer even with session',`SET app.shop_id='${shop}';SELECT * FROM public.restaurant_post_prepared_ingredients('${shop}'::uuid,'${shop}'::uuid,'${shop}'::uuid,'${actor}'::uuid,repeat('a',64),1,repeat('r',17),'[]'::jsonb);`,'RESTAURANT_PREPARED_INPUT_DENIED','ozzyl_app');
 ok('GL preparation link FORCE RLS',`SELECT relrowsecurity AND relforcerowsecurity FROM pg_class
   WHERE oid='public.restaurant_preparation_journal_links'::regclass;`,'t');
 ok('ordinary app cannot post or edit GL',`SELECT NOT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')
   AND NOT has_table_privilege('ozzyl_app','public.restaurant_preparation_journal_links','INSERT')
   AND NOT has_function_privilege('ozzyl_app','public.restaurant_post_prepared_cogs_journal(uuid,uuid,uuid)','EXECUTE');`,'t');
 ok('no-login GL poster has narrowly scoped source INSERT',`SELECT has_table_privilege('ozzyl_g16_bill_poster','public.gl_journal_entries','INSERT')
   AND has_table_privilege('ozzyl_g16_bill_poster','public.gl_journal_source_audit','INSERT')
   AND has_table_privilege('ozzyl_g16_bill_poster','public.restaurant_preparation_journal_links','INSERT');`,'t');
 ok('GL definer owned by no-login G16 poster',`SELECT pg_get_userbyid(proowner)
    FROM pg_proc WHERE oid='public.restaurant_post_prepared_cogs_journal(uuid,uuid,uuid)'::regprocedure;`,'ozzyl_g16_bill_poster');
 ok('no prepared records or stock writes',`SELECT count(*) FROM public.restaurant_preparation_batches;`,'0');

 // Test the actual GL257 immutable journal BEFORE INSERT source validator.
 const gl257=source[7];
 const start257=gl257.indexOf('CREATE FUNCTION g17_journal_validate_insert()');
 const end257=gl257.indexOf('\n$validate$;',start257);
 if(start257<0||end257<0)throw new Error('GL257 validator source missing');
 pg(gl257.slice(start257,end257+'\n$validate$;'.length));
 pg('CREATE TRIGGER qa_original_gl257_validator BEFORE INSERT ON public.gl_journal_entries FOR EACH ROW EXECUTE FUNCTION public.g17_journal_validate_insert();');
 pass++;console.log('PASS real GL257 journal validator installed');
 const ticket='00000000-0000-4000-8000-000000000011',
 item='00000000-0000-4000-8000-000000000012',
 dispatch='00000000-0000-4000-8000-000000000013',
 location='00000000-0000-4000-8000-000000000014',
 product='00000000-0000-4000-8000-000000000015',
 expense='00000000-0000-4000-8000-000000000016',
 asset='00000000-0000-4000-8000-000000000017',
 goodBatch='00000000-0000-4000-8000-000000000018';
 pg(`
 INSERT INTO public.restaurant_tickets(shop_id,id,version,status) VALUES('${shop}','${ticket}',2,'SENT_TO_KITCHEN');
 INSERT INTO public.restaurant_ticket_items(shop_id,id) VALUES('${shop}','${item}');
 INSERT INTO public.restaurant_kitchen_dispatches(shop_id,id) VALUES('${shop}','${dispatch}');
 INSERT INTO public.inventory_locations(shop_id,id) VALUES('${shop}','${location}');
 INSERT INTO public.location_stock(shop_id,location_id,product_id) VALUES('${shop}','${location}','${product}');
 INSERT INTO public.gl_chart_accounts(shop_id,id,code,name,kind,active,revision) VALUES
   ('${shop}','${expense}','FOOD.COGS','Food Cost','EXPENSE',true,1),
   ('${shop}','${asset}','RAW.ASSET','Raw Ingredient','ASSET',true,1);
 INSERT INTO public.gl_fiscal_policies(shop_id,revision) VALUES('${shop}',1);
 INSERT INTO public.gl_payment_mapping_revisions(shop_id,revision,slots)
 VALUES('${shop}',1,jsonb_build_object(
   'COGS_EXPENSE',jsonb_build_object('accountId','${expense}','accountRevision','1'),
   'INVENTORY_ASSET',jsonb_build_object('accountId','${asset}','accountRevision','1')
 ));
 `);
 pg(`
 CREATE FUNCTION public.qa_rest_insert_preparation(p_batch uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $qa_insert$
 DECLARE v_move uuid:=gen_random_uuid();v_cost uuid:=gen_random_uuid();
 BEGIN
  INSERT INTO public.stock_movements(shop_id,id,kind,reason,product_id,
    delta_pieces,before_pieces,after_pieces,location_id,actor_user_id)
  VALUES('${shop}',v_move,'OUT','prepared validated ingredient','${product}',
    -100,500,400,'${location}','${actor}');
  INSERT INTO public.cogs_stock_events(shop_id,id,product_id,kind,stock_movement_id,
    physical_base,on_hand_before,on_hand_after,valuation_version,cost_minor,unknown_reason,
    asset_before,asset_after,source_evidence)
  VALUES('${shop}',v_cost,'${product}','OUT',v_move,-100,500,400,2,400,NULL,
    1000,600,'[{"kind":"APPROVED_OPENING","referenceId":"qa-opening"}]'::jsonb);
  INSERT INTO public.restaurant_preparation_batches(shop_id,id,ticket_id,kitchen_dispatch_id,
   source_location_id,request_key,original_kot_sha256,ingredient_evidence_sha256,
   batch_fingerprint,prepared_by)
  VALUES('${shop}',p_batch,'${ticket}','${dispatch}','${location}',
   'qa_'||replace(p_batch::text,'-',''),repeat('a',64),repeat('b',64),repeat('c',64),'${actor}');
  INSERT INTO public.restaurant_preparation_portions(shop_id,batch_id,ticket_id,ticket_item_id,
   newly_prepared_portions,original_kot_portions,original_recipe_sha256)
  VALUES('${shop}',p_batch,'${ticket}','${item}',1,1,repeat('d',64));
  INSERT INTO public.restaurant_preparation_ingredients(shop_id,batch_id,product_id,
   source_location_id,unit_code,consumed_base_units,stock_movement_id,cogs_stock_event_id,
   verified_cost_minor,original_cost_source_digest)
  VALUES('${shop}',p_batch,'${product}','${location}','G',100,v_move,v_cost,400,
   (SELECT encode(sha256(convert_to(source_evidence::text,'UTF8')),'hex')
     FROM public.cogs_stock_events WHERE shop_id='${shop}' AND id=v_cost));
  RETURN p_batch;
 END $qa_insert$;
 ALTER FUNCTION public.qa_rest_insert_preparation(uuid) OWNER TO ozzyl_g16_bill_poster;
 REVOKE ALL ON FUNCTION public.qa_rest_insert_preparation(uuid) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.qa_rest_insert_preparation(uuid) TO ozzyl_app;
 CREATE FUNCTION public.qa_rest_readback(p_batch uuid)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $qa_readback$
 DECLARE v record;
 BEGIN
  SELECT * INTO v FROM public.restaurant_post_prepared_cogs_journal('${shop}',p_batch,'${actor}');
  RETURN v.exact_replay::text||':'||v.receipt_digest;
 END $qa_readback$;
 ALTER FUNCTION public.qa_rest_readback(uuid) OWNER TO ozzyl_g16_bill_poster;
 REVOKE ALL ON FUNCTION public.qa_rest_readback(uuid) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.qa_rest_readback(uuid) TO ozzyl_app;
 `);
 const runAuthorized=(batch=goodBatch,token='[REDACTED_SECRET]')=>`SET app.shop_id='${shop}';SET app.g17_bearer_token='${token}';SELECT public.qa_rest_insert_preparation('${batch}'::uuid);`;
 ok('original GL257 validator posts preparation journal on COMMIT',runAuthorized(),goodBatch,'ozzyl_app');
 ok('real GL257 journal debit/credit equal verified cost',
   `SELECT debit_minor::text||':'||credit_minor::text FROM public.gl_journal_entries
     WHERE shop_id='${shop}' AND source_kind='RESTAURANT_PREPARED_COGS';`,'400:400');
 ok('GL257 receipt not placeholder and source locked',
   `SELECT length(receipt_digest)=64 AND receipt_digest<>repeat('0',64)
      FROM public.gl_journal_entries WHERE shop_id='${shop}';`,'t');
 ok('GL source audit inserted in exact same original commit',
   `SELECT count(*) FROM public.gl_journal_source_audit a JOIN public.gl_journal_entries j
     ON j.shop_id=a.shop_id AND j.id=a.journal_id
     WHERE a.shop_id='${shop}' AND a.source_kind='RESTAURANT_PREPARED_COGS'
       AND a.source_digest=j.source_digest;`,'1');
 ok('GL immutable receipt joined to preparation cost evidence',
   `SELECT count(*) FROM public.restaurant_preparation_journal_links l
      JOIN public.gl_journal_entries j ON j.shop_id=l.shop_id AND j.id=l.journal_id
      WHERE l.shop_id='${shop}' AND l.amount_minor=400 AND
        l.receipt_digest=j.receipt_digest AND l.source_digest=j.source_digest;`,'1');
 ok('same GL source replay returns exact previously posted receipt',
   `SET app.shop_id='${shop}';SET app.g17_bearer_token='[REDACTED_SECRET]';
     SELECT split_part(public.qa_rest_readback('${goodBatch}'),':',1);`,'true','ozzyl_app');
 ok('journal posting never duplicates on replay',
    `SELECT count(*) FROM public.gl_journal_entries WHERE shop_id='${shop}';`,'1');
 denied('invalid bearer prevents even deferred source commit',
   runAuthorized('00000000-0000-4000-8000-000000000019','[INVALID_SECRET]'),
   'RESTAURANT_PREPARED_GL_AUTH_MISSING','ozzyl_app');
 ok('failed GL auth rolls back preparation source batch',
   `SELECT count(*) FROM public.restaurant_preparation_batches WHERE shop_id='${shop}';`,'1');
 pg(`UPDATE public.gl_payment_mapping_revisions SET slots='{}'::jsonb WHERE shop_id='${shop}';`);
 denied('missing GL account mapping rolls back prepared source',
   runAuthorized('00000000-0000-4000-8000-000000000020'),
   'RESTAURANT_GL_ACCOUNT_MAPPING_STALE','ozzyl_app');
 ok('missing mapping still leaves one physical source',
   `SELECT count(*) FROM public.restaurant_preparation_ba​tches WHERE shop_id='${shop}';`.replace('ba​tches','batches'),'1');


 // Canonical invoice and ticket link are created in the SAME transaction;
 // SQL347 checks their xmin identity before accepting FOOD_SOLD.
 pg(`INSERT INTO public.restaurant_ingredient_posting_authority(shop_id,enabled,approved_at,approved_by)
 VALUES('${shop}',true,now(),'${actor}');`);
 const invoice='00000000-0000-4000-8000-000000000021';
 ok('original bill transaction classifies cooked portion SOLD atomically',
   `SET app.shop_id='${shop}';
   BEGIN;
   INSERT INTO public.invoices(shop_id,id,status,cashier_user_id)
     VALUES('${shop}','${invoice}','POSTED','${actor}');
   INSERT INTO public.restaurant_ticket_bill_links(shop_id,ticket_id,invoice_id,linked_by)
     VALUES('${shop}','${ticket}','${invoice}','${actor}');
   UPDATE public.restaurant_tickets SET status='BILLED'
    WHERE shop_id='${shop}' AND id='${ticket}';
   SELECT public.restaurant_classify_prepared_food_sold(
    '${shop}','${ticket}','${invoice}','${actor}',repeat('c',64),'OWNER');
   COMMIT;`,'1','ozzyl_app');
 ok('original prepared batch has SOLD disposition and invoice link',
   `SELECT disposition||':'||related_invoice_id::text FROM public.restaurant_preparation_dispositions
     WHERE shop_id='${shop}' AND batch_id='${goodBatch}';`,'FOOD_SOLD:'+invoice);
 ok('classification does not restore raw ingredient movement',
   `SELECT count(*) FROM public.stock_movements WHERE shop_id='${shop}';`,'1');
 const wasteTicket='00000000-0000-4000-8000-000000000022';
 pg(`INSERT INTO public.restaurant_tickets(shop_id,id,version,status)
   VALUES('${shop}','${wasteTicket}',2,'SENT_TO_KITCHEN');`);
 const cancel=(key='restaurant_waste_key_0001',reason='Cooked food rejected and wasted')=>
   `SET app.shop_id='${shop}';SELECT exact_replay::text||':'||wasted_cost_minor::text
   FROM public.restaurant_cancel_prepared_food_as_waste(
    '${shop}','${wasteTicket}','${actor}',repeat('c',64),2,
    '${key}','${reason}');`;
 ok('unprepared KOT cancellation records no invented raw cost',cancel(),'false:0','ozzyl_app');
 ok('waste cancellation marks ticket CANCELLED',`SELECT status FROM public.restaurant_tickets
   WHERE shop_id='${shop}' AND id='${wasteTicket}';`,'CANCELLED');
 ok('same waste request replay exactly once',cancel(),'true:0','ozzyl_app');
 denied('same waste key changed reason denied',cancel('restaurant_waste_key_0001','Different reason this time'),
   'RESTAURANT_FOOD_WASTE_REPLAY_DRIFT','ozzyl_app');
 denied('new waste key after cancellation denied',cancel('restaurant_waste_key_0002'),
   'RESTAURANT_FOOD_WASTE_STATE_OR_BILL_CONFLICT','ozzyl_app');
 ok('waste command persisted only once',`SELECT count(*) FROM public.restaurant_preparation_waste_commands
    WHERE shop_id='${shop}' AND ticket_id='${wasteTicket}';`,'1');
 ok('no raw ingredients restocked by food waste cancellation',
   `SELECT count(*) FROM public.stock_movements WHERE shop_id='${shop}';`,'1');


 // Positive WASTE case: fully sourced raw-ingredient cost is retained as an
 // expense, the original immutable GL receipt is preserved and NO raw stock
 // moves back to inventory. This differs from the zero-prepared KOT above.
 // The earlier negative-test intentionally clears GL mapping; restore the
 // original approved synthetic mapping before exercising a positive batch.
 pg(`UPDATE public.gl_payment_mapping_revisions SET slots=jsonb_build_object(
   'COGS_EXPENSE',jsonb_build_object('accountId','${expense}','accountRevision','1'),
   'INVENTORY_ASSET',jsonb_build_object('accountId','${asset}','accountRevision','1'))
 WHERE shop_id='${shop}';`);
 const preparedWasteTicket='00000000-0000-4000-8000-000000000030';
 const preparedWasteItem='00000000-0000-4000-8000-000000000031';
 const preparedWasteDispatch='00000000-0000-4000-8000-000000000032';
 const preparedWasteBatch='00000000-0000-4000-8000-000000000033';
 pg(`INSERT INTO public.restaurant_tickets(shop_id,id,version,status)
   VALUES('${shop}','${preparedWasteTicket}',2,'SENT_TO_KITCHEN');
 INSERT INTO public.restaurant_ticket_items(shop_id,id)
   VALUES('${shop}','${preparedWasteItem}');
 INSERT INTO public.restaurant_kitchen_dispatches(shop_id,id)
   VALUES('${shop}','${preparedWasteDispatch}');`);
 const sourceFunc=pg("SELECT pg_get_functiondef('public.qa_rest_insert_preparation(uuid)'::regprocedure)").stdout;
 if(!sourceFunc.includes('qa_rest_insert_preparation')||!sourceFunc.includes(ticket)||
    !sourceFunc.includes(item)||!sourceFunc.includes(dispatch))
   throw new Error('Prepared WASTE fixture source missing');
 const wasteFunc=sourceFunc
   .replaceAll('qa_rest_insert_preparation','qa_rest_insert_waste_preparation')
   .replaceAll(ticket,preparedWasteTicket)
   .replaceAll(item,preparedWasteItem)
   .replaceAll(dispatch,preparedWasteDispatch);
 pg(wasteFunc);
 pg(`ALTER FUNCTION public.qa_rest_insert_waste_preparation(uuid) OWNER TO ozzyl_g16_bill_poster;
 REVOKE ALL ON FUNCTION public.qa_rest_insert_waste_preparation(uuid) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.qa_rest_insert_waste_preparation(uuid) TO ozzyl_app;`);
 ok('fully prepared WASTE fixture has original stock+GL receipts',
   `SET app.shop_id='${shop}';SET app.g17_bearer_token='[REDACTED_SECRET]';
    SELECT public.qa_rest_insert_waste_preparation('${preparedWasteBatch}');`,
   preparedWasteBatch,'ozzyl_app');
 const beforeWasteStock=pg(`SELECT count(*) FROM public.stock_movements WHERE shop_id='${shop}';`).stdout.trim();
 const beforeWasteJournal=pg(`SELECT count(*) FROM public.gl_journal_entries WHERE shop_id='${shop}';`).stdout.trim();
 const cancelPrepared=`SET app.shop_id='${shop}';SELECT
   exact_replay::text||':'||wasted_cost_minor::text FROM public.restaurant_cancel_prepared_food_as_waste(
   '${shop}','${preparedWasteTicket}','${actor}',repeat('c',64),2,
   'restaurant_prepared_waste_key_0001','Cooked batch discarded as unavoidable waste');`;
 ok('prepared food WASTE retains the exact 400 minor original cost',cancelPrepared,'false:400','ozzyl_app');
 ok('prepared WASTE disposition matches original batch',
   `SELECT disposition||':'||COALESCE(related_invoice_id::text,'NONE')
    FROM public.restaurant_preparation_dispositions WHERE shop_id='${shop}'
      AND batch_id='${preparedWasteBatch}';`,'FOOD_WASTE:NONE');
 ok('prepared waste does not restock any raw ingredient',
   `SELECT count(*) FROM public.stock_movements WHERE shop_id='${shop}';`,beforeWasteStock);
 ok('prepared waste does not reverse immutable original COGS journal',
   `SELECT count(*) FROM public.gl_journal_entries WHERE shop_id='${shop}';`,beforeWasteJournal);
 ok('prepared waste replay exactly once',cancelPrepared,'true:400','ozzyl_app');
 denied('different waste key after prepared disposal fails closed',
   cancelPrepared.replace('restaurant_prepared_waste_key_0001','restaurant_prepared_waste_key_0002'),
   'RESTAURANT_FOOD_WASTE_STATE_OR_BILL_CONFLICT','ozzyl_app');
 console.log('REST09I_SOLD_WASTE_TRANSACTION_PASS '+pass+'/'+pass);
}catch(e){console.error('REST09I_SOLD_WASTE_TRANSACTION_FAIL',String(e));process.exitCode=1;}
finally{if(started)run(['rm','-f',n],{failOk:true});}
