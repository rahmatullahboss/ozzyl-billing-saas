/** REST09E surgical COGS predecessor+restricted-authority smoke, disposable PG18 only.
 * This is a schema/permission gate, NOT a full production-stock integration test.
 */
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const n='rest09e-pg18-'+process.pid+'-'+randomUUID().slice(0,6);
const paths=process.argv.slice(2);
if(paths.length!==7)throw new Error('Usage: node script 343.sql 344.sql 345.sql 346.sql 347.sql 202.sql 206.sql');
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
 PRIMARY KEY(shop_id,id));
CREATE TABLE public.cogs_stock_events(shop_id uuid,id uuid,product_id uuid,kind text,
 stock_movement_id uuid,source_purchase_receipt_line_id uuid,physical_base bigint,
 on_hand_before bigint,on_hand_after bigint,valuation_version bigint,cost_minor bigint,
 unknown_reason text,asset_before bigint,asset_after bigint,PRIMARY KEY(shop_id,id));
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
CREATE TABLE public.gl_journal_entries(shop_id uuid,id uuid,source_kind text,source_id text,
 source_digest text,receipt_digest text,PRIMARY KEY(shop_id,id));
CREATE TABLE public.gl_journal_source_audit(shop_id uuid,journal_id uuid,source_kind text,
 source_id text,source_digest text,actor_id uuid);
CREATE TABLE public.gl_chart_accounts(shop_id uuid,id uuid,kind text,active boolean,revision bigint);
CREATE TABLE public.gl_fiscal_policies(shop_id uuid,revision bigint);
CREATE TABLE public.gl_payment_mapping_revisions(shop_id uuid,revision bigint,slots jsonb);
CREATE TABLE public.gl_accounting_periods(shop_id uuid,period_start date,status text,revision bigint);
CREATE FUNCTION public.g17_chart_owner_authorized(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean) RETURNS boolean LANGUAGE sql AS 'SELECT true';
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
 ok('Waste command FORCE RLS',`SELECT relrowsecurity AND relforcerowsecurity FROM pg_class
    WHERE oid='public.restaurant_preparation_waste_commands'::regclass;`,'t');
 ok('normal app cannot forge waste row',`SELECT NOT has_table_privilege('ozzyl_app','public.restaurant_preparation_waste_commands','INSERT')
    AND NOT has_table_privilege('ozzyl_app','public.restaurant_preparation_dispositions','INSERT');`,'t');
 ok('SOLD classifier owned by restricted poster',`SELECT pg_get_userbyid(proowner) FROM pg_proc
     WHERE oid='public.restaurant_classify_prepared_food_sold(uuid,uuid,uuid,uuid,text,text)'::regprocedure;`,'ozzyl_g16_bill_poster');
 ok('WASTE classifier owned by restricted poster',`SELECT pg_get_userbyid(proowner) FROM pg_proc
    WHERE oid='public.restaurant_cancel_prepared_food_as_waste(uuid,uuid,uuid,text,bigint,text,text)'::regprocedure;`,'ozzyl_g16_bill_poster');
 ok('no prepared records or stock writes',`SELECT count(*) FROM public.restaurant_preparation_batches;`,'0');
 console.log('REST09I_DISPOSITION_SCHEMA_PASS '+pass+'/'+pass);
}catch(e){console.error('REST09I_DISPOSITION_SCHEMA_FAIL',String(e));process.exitCode=1;}
finally{if(started)run(['rm','-f',n],{failOk:true});}
