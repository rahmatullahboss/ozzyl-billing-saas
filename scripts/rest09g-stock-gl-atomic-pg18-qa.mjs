/** REST09E transactional synthetic isolated PG18.
 * Uses real SQL345 stock writer and GL257 original journal validator with
 * a synthetic COGS sidecar fixture. Not actual full Production database.
 */
import {spawnSync,spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const n='rest09e-commit-pg18-'+process.pid+'-'+randomUUID().slice(0,6);
const paths=process.argv.slice(2);
if(paths.length!==5)throw new Error('Need 343, 344, 345, 346, GL257 SQL files');
const migration=paths.slice(0,4).map(x=>readFileSync(x,'utf8'));
const originalGL257=readFileSync(paths[4],'utf8');
let running=false,checks=0;
const UUID=(n)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const shop=UUID(1),actor=UUID(2),ticket=UUID(3),item=UUID(4),menu=UUID(5),ingredient=UUID(6),
 dispatch=UUID(7),location=UUID(8),branch=UUID(9),opening=UUID(10);
const k='a'.repeat(64),h='b'.repeat(64),rkey='prepared_request_0001';
const evidence={ingredientEvidence:{sha256:k,plan:{
 kind:'RESTAURANT_KOT_INGREDIENT_PLAN',version:1,complete:true,stockPosted:false,cogsPosted:false,locationVerified:false,
 missingItems:[],recipes:[{ticketItemId:item,menuProductId:menu,portions:2,recipeVersion:1,
 recipeSha256:h,components:[{ingredientProductId:ingredient,unitCode:'G',perPortionBaseUnits:'100',requiredBaseUnits:'200'}]}],
 ingredientTotals:[{productId:ingredient,unitCode:'G',ingredientName:'Rice',requiredBaseUnits:'200'}]}}};
function docker(args,{input,failOk=false}={}){
 const r=spawnSync('docker',args,{input,encoding:'utf8',timeout:180000});
 if(r.error||(!failOk&&r.status!==0))throw new Error((r.error?.message??r.stderr??r.stdout).slice(0,1000));
 return r;
}
function pg(sql,role='postgres',failOk=false){
 return docker(['exec','-i',n,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-U',role,'-d','postgres'],{input:sql,failOk});
}
function pgConcurrent(sql,role='ozzyl_app'){
 return new Promise((resolve,reject)=>{
  const p=spawn('docker',['exec','-i',n,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-U',role,'-d','postgres']);
  let stdout='',stderr='';
  p.stdout.on('data',x=>stdout+=String(x));
  p.stderr.on('data',x=>stderr+=String(x));
  p.on('error',reject);
  p.on('close',status=>resolve({status,stdout:stdout.trim(),stderr}));
  p.stdin.end(sql);
 });
}
function ok(name,sql,expected,role='postgres'){
 const r=pg(sql,role);
 if(r.stdout.trim()!==expected)throw new Error(name+' expected '+expected+' got '+r.stdout.trim());
 checks++;console.log('PASS '+name);
}
function denied(name,sql,code,role='ozzyl_app'){
 const r=pg(sql,role,true);
 if(r.status===0||!r.stderr.includes(code))throw new Error(name+' expected '+code+' got '+r.stderr.slice(0,700));
 checks++;console.log('PASS '+name+' denied');
}
const runPrep=(key=rkey,qty=2)=>`SET app.shop_id='${shop}';SET app.g17_bearer_token='[REDACTED_SECRET]';SELECT exact_replay::text||':'||total_verified_cost_minor::text FROM public.restaurant_post_prepared_ingredients(
 '${shop}'::uuid,'${ticket}'::uuid,'${location}'::uuid,'${actor}'::uuid,repeat('c',64),1,
 '${key}'::text,'[{"ticketItemId":"${item}","portions":${qty}}]'::jsonb);`;
try{
 docker(['run','-d','--rm','--network','none','--name',n,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18-alpine']);running=true;
 let consecutive=0;for(let i=0;i<120;i++){
  if(docker(['exec',n,'pg_isready','-U','postgres'],{failOk:true}).status===0)consecutive++;else consecutive=0;
  if(consecutive>=8)break;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,200);
 }
 if(consecutive<8)throw new Error('PG18 startup timeout');
 const seed=`
CREATE ROLE ozzyl_app LOGIN;CREATE ROLE ozzyl_g16_bill_poster NOLOGIN;
GRANT USAGE ON SCHEMA public TO ozzyl_app,ozzyl_g16_bill_poster;


CREATE TABLE shops(id uuid PRIMARY KEY);CREATE TABLE users(id uuid PRIMARY KEY);
CREATE TABLE restaurant_tickets(shop_id uuid,id uuid,status text,version bigint,PRIMARY KEY(shop_id,id));
CREATE TABLE restaurant_ticket_items(shop_id uuid,id uuid,ticket_id uuid,product_id uuid,qty integer,status text,PRIMARY KEY(shop_id,id));
CREATE TABLE restaurant_kitchen_dispatches(shop_id uuid,id uuid,ticket_id uuid,ticket_version bigint,
 snapshot_sha256 text,snapshot_json jsonb,PRIMARY KEY(shop_id,id));
CREATE TABLE inventory_locations(shop_id uuid,id uuid,branch_id uuid,active boolean,kind text,revision bigint,PRIMARY KEY(shop_id,id));
CREATE TABLE g16_shop_authority(shop_id uuid PRIMARY KEY,mode text,epoch bigint);
CREATE TABLE location_stock(shop_id uuid,location_id uuid,product_id uuid,physical_base bigint,reserved_base bigint,revision bigint,PRIMARY KEY(shop_id,location_id,product_id));
CREATE TABLE line_location_reservations(shop_id uuid,product_id uuid,reserved_base bigint);
CREATE TABLE branch_transfer_lines(shop_id uuid,product_id uuid,dispatched_base bigint,accepted_base bigint,quarantined_base bigint,lost_base bigint,return_received_base bigint);
CREATE TABLE location_stock_events(shop_id uuid,id uuid DEFAULT gen_random_uuid(),location_id uuid,product_id uuid,
 source_kind text,source_id uuid,before_physical_base bigint,delta_physical_base bigint,after_physical_base bigint,
 before_reserved_base bigint,delta_reserved_base bigint,after_reserved_base bigint,actor_user_id uuid,
 PRIMARY KEY(shop_id,id));
CREATE TABLE catalog_products(shop_id uuid,id uuid,active boolean,track_stock boolean,unit_code text,
 stock_on_hand bigint,reserved_pieces bigint,updated_at timestamptz,PRIMARY KEY(shop_id,id));
CREATE TABLE stock_movements(shop_id uuid,id uuid,product_id uuid,actor_user_id uuid,kind text,location_id uuid,
 invoice_line_id uuid,purchase_receipt_line_id uuid,delta_pieces bigint,before_pieces bigint,after_pieces bigint,
 reason text,PRIMARY KEY(shop_id,id));
CREATE TABLE cogs_product_valuations(shop_id uuid,product_id uuid,on_hand_base bigint,unknown_base bigint,
 known_asset_minor bigint,unit_code text,version bigint,PRIMARY KEY(shop_id,product_id));
CREATE TABLE cogs_stock_events(shop_id uuid,id uuid DEFAULT gen_random_uuid(),product_id uuid,kind text,
 stock_movement_id uuid,source_purchase_receipt_line_id uuid,physical_base bigint,on_hand_before bigint,
 on_hand_after bigint,valuation_version bigint,cost_minor bigint,unknown_reason text,asset_before bigint,
 asset_after bigint,source_evidence jsonb,PRIMARY KEY(shop_id,id));
CREATE TABLE cogs_opening_evidence(shop_id uuid,id uuid,product_id uuid,recorded_at timestamptz);
CREATE TABLE purchase_receipt_lines(shop_id uuid,id uuid,product_id uuid,order_id uuid,purchase_order_line_id uuid,
 received_pack_quantity numeric,received_base_units bigint,received_cost_minor bigint,stock_before bigint,stock_after bigint);
CREATE TABLE purchase_order_lines(shop_id uuid,id uuid,purchase_order_id uuid,product_id uuid,
 base_units_per_pack bigint,unit_cost_minor bigint);
CREATE TABLE product_pack_allocations(shop_id uuid,product_id uuid);
CREATE TABLE product_bundle_components(shop_id uuid,product_id uuid);
CREATE TABLE catalog_product_variants(shop_id uuid,product_id uuid);
CREATE TABLE pharmacy_product_controls(shop_id uuid,product_id uuid);
CREATE TABLE restaurant_recipe_versions(shop_id uuid,menu_product_id uuid,version integer,snapshot_sha256 text);
CREATE TABLE restaurant_recipe_components(shop_id uuid,menu_product_id uuid,recipe_version integer,ingredient_product_id uuid,unit_code text,base_units_per_portion bigint);
CREATE TABLE invoices(shop_id uuid,id uuid,PRIMARY KEY(shop_id,id));
CREATE TABLE gl_journal_entries(shop_id uuid,id uuid,effective_day date,source_kind text,
 source_id text,source_digest text,fiscal_revision bigint,mapping_revision bigint,
 reverses_id uuid,lines jsonb,debit_minor bigint,credit_minor bigint,
 receipt_digest text,recorded_at timestamptz,PRIMARY KEY(shop_id,id));
CREATE TABLE gl_journal_source_audit(shop_id uuid,journal_id uuid,source_kind text,
 source_id text,source_digest text,actor_id uuid);
CREATE TABLE gl_chart_accounts(shop_id uuid,id uuid,code text,name text,kind text,
 active boolean,revision bigint);
CREATE TABLE gl_fiscal_policies(shop_id uuid,revision bigint);
CREATE TABLE gl_payment_mapping_revisions(shop_id uuid,revision bigint,slots jsonb);
CREATE TABLE gl_accounting_periods(shop_id uuid,period_start date,status text,revision bigint);
CREATE FUNCTION g17_chart_owner_authorized(p_shop uuid) RETURNS boolean
 LANGUAGE sql AS 'SELECT nullif(current_setting(''app.g17_bearer_token'',true),'''')=''[REDACTED_SECRET]'' AND p_shop=nullif(current_setting(''app.shop_id'',true),'''')::uuid';

CREATE FUNCTION g16_assert_actor(uuid,uuid,text,text,boolean) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION g16_lock_active_branch(uuid,uuid,uuid,text) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean) RETURNS boolean LANGUAGE sql AS 'SELECT true';
GRANT EXECUTE ON FUNCTION g16_assert_actor(uuid,uuid,text,text,boolean),
 g16_lock_active_branch(uuid,uuid,uuid,text) TO ozzyl_g16_bill_poster;
GRANT SELECT ON g16_shop_authority,inventory_locations,location_stock,line_location_reservations,
 branch_transfer_lines,catalog_products,cogs_product_valuations,location_stock_events,stock_movements,catalog_product_variants TO ozzyl_g16_bill_poster;
GRANT UPDATE(epoch) ON g16_shop_authority TO ozzyl_g16_bill_poster;
GRANT UPDATE(revision) ON inventory_locations TO ozzyl_g16_bill_poster;
GRANT UPDATE(stock_on_hand,updated_at) ON catalog_products TO ozzyl_g16_bill_poster;
GRANT UPDATE(physical_base,revision) ON location_stock TO ozzyl_g16_bill_poster;
GRANT INSERT ON location_stock_events,stock_movements TO ozzyl_g16_bill_poster;
GRANT UPDATE(on_hand_base,unknown_base,known_asset_minor,version) ON cogs_product_valuations TO ozzyl_g16_bill_poster;
GRANT INSERT ON cogs_stock_events TO ozzyl_g16_bill_poster;
CREATE FUNCTION cogs_record_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='PURCHASE' THEN NULL;
 ELSIF NEW.kind='SALE' OR (true) THEN NULL;
 END IF;
 -- pharmacy_g16_held_relocations preserved by surgical patch
 RETURN NEW;
END $$;
ALTER TABLE gl_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_journal_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE gl_journal_source_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_journal_source_audit FORCE ROW LEVEL SECURITY;
ALTER TABLE gl_chart_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_chart_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE gl_fiscal_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_fiscal_policies FORCE ROW LEVEL SECURITY;
ALTER TABLE gl_payment_mapping_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_payment_mapping_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE gl_accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_accounting_periods FORCE ROW LEVEL SECURITY;
INSERT INTO shops VALUES('${shop}');INSERT INTO users VALUES('${actor}');
INSERT INTO restaurant_tickets VALUES('${shop}','${ticket}','SENT_TO_KITCHEN',2);
INSERT INTO restaurant_ticket_items VALUES('${shop}','${item}','${ticket}','${menu}',2,'SENT_TO_KITCHEN');
INSERT INTO restaurant_kitchen_dispatches VALUES('${shop}','${dispatch}','${ticket}',1,repeat('d',64),
 '${JSON.stringify(evidence).replaceAll("'","''")}'::jsonb);
INSERT INTO inventory_locations VALUES('${shop}','${location}','${branch}',true,'SALEABLE',1);
INSERT INTO g16_shop_authority VALUES('${shop}','ACTIVE',1);
INSERT INTO catalog_products VALUES('${shop}','${ingredient}',true,true,'G',500,0,now());
INSERT INTO location_stock VALUES('${shop}','${location}','${ingredient}',500,0,1);
INSERT INTO cogs_product_valuations VALUES('${shop}','${ingredient}',500,0,1000,'G',2);
INSERT INTO cogs_opening_evidence VALUES('${shop}','${opening}','${ingredient}',now());
INSERT INTO restaurant_recipe_versions VALUES('${shop}','${menu}',1,repeat('b',64));
INSERT INTO restaurant_recipe_components VALUES('${shop}','${menu}',1,'${ingredient}','G',100);
`;
 pg(seed);
 for(let i=0;i<4;i++){const r=pg(migration[i]);if(r.status!==0)throw new Error('migration '+(343+i)+': '+r.stderr);checks++;console.log('PASS SQL'+(343+i)+' apply');}
 // Test-only trigger emulates the existing verified 055/206 WAC path; it does
 // NOT certify current multi-module historical trigger implementation.
 pg(`
CREATE OR REPLACE FUNCTION cogs_record_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE before_cost record; recognized bigint;
BEGIN
 IF NEW.kind='OUT' THEN
   SELECT * INTO before_cost FROM cogs_product_valuations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR UPDATE;
   recognized:=floor((2::numeric*before_cost.known_asset_minor*(-NEW.delta_pieces)+before_cost.on_hand_base)/(2::numeric*before_cost.on_hand_base))::bigint;
   UPDATE cogs_product_valuations SET on_hand_base=NEW.after_pieces,known_asset_minor=known_asset_minor-recognized,version=version+1
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id;
   INSERT INTO cogs_stock_events(shop_id,product_id,kind,stock_movement_id,physical_base,on_hand_before,on_hand_after,
     valuation_version,cost_minor,unknown_reason,asset_before,asset_after,source_evidence)
   VALUES(NEW.shop_id,NEW.product_id,'OUT',NEW.id,NEW.delta_pieces,NEW.before_pieces,NEW.after_pieces,before_cost.version+1,
     recognized,NULL,before_cost.known_asset_minor,before_cost.known_asset_minor-recognized,
     jsonb_build_array(jsonb_build_object('kind','APPROVED_OPENING','referenceId','${opening}','sourceVersion',(SELECT recorded_at::text FROM cogs_opening_evidence WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id))));
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER simulated_055_cogs AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION cogs_record_stock_movement();
INSERT INTO restaurant_ingredient_posting_authority(shop_id,enabled,approved_at,approved_by) VALUES('${shop}',true,now(),'${actor}');
`);
 // Real GL257 original journal validation, unlike the test-double COGS
 // AFTER movement function. SQL346 deferrable trigger now runs at COMMIT.
 const startGL=originalGL257.indexOf('CREATE FUNCTION g17_journal_validate_insert()');
 const endGL=originalGL257.indexOf('\n$validate$;',startGL);
 if(startGL<0||endGL<0)throw new Error('Original GL257 validator source unavailable');
 pg(originalGL257.slice(startGL,endGL+'\n$validate$;'.length));
 pg('CREATE TRIGGER real_gl257_before_journal BEFORE INSERT ON gl_journal_entries FOR EACH ROW EXECUTE FUNCTION g17_journal_validate_insert();');
 checks++;console.log('PASS original GL257 journal validator installed');
 const expense=UUID(901),asset=UUID(902);
 pg(`INSERT INTO gl_chart_accounts VALUES
 ('${shop}','${expense}','FOOD.COGS','Food cost','EXPENSE',true,1),
 ('${shop}','${asset}','RAW.ASSET','Ingredient asset','ASSET',true,1);
 INSERT INTO gl_fiscal_policies VALUES('${shop}',1);
 INSERT INTO gl_payment_mapping_revisions VALUES('${shop}',1,jsonb_build_object(
   'COGS_EXPENSE',jsonb_build_object('accountId','${expense}','accountRevision','1'),
   'INVENTORY_ASSET',jsonb_build_object('accountId','${asset}','accountRevision','1')));`);
 ok('original prepared consumption posts exact cost',runPrep(),'false:400','ozzyl_app');
 ok('physical global stock decreased once',`SELECT stock_on_hand FROM catalog_products WHERE shop_id='${shop}' AND id='${ingredient}';`,'300');
 ok('location physical stock decreased once',`SELECT physical_base FROM location_stock WHERE shop_id='${shop}' AND location_id='${location}';`,'300');
 ok('original valuation cost and quantity parity',`SELECT on_hand_base::text||':'||known_asset_minor::text FROM cogs_product_valuations WHERE shop_id='${shop}' AND product_id='${ingredient}';`,'300:600');
 ok('immutable source + movement + COGS all linked',`SELECT count(*) FROM restaurant_preparation_ingredients i JOIN stock_movements s ON s.shop_id=i.shop_id AND s.id=i.stock_movement_id JOIN cogs_stock_events c ON c.shop_id=i.shop_id AND c.id=i.cogs_stock_event_id WHERE i.shop_id='${shop}' AND i.verified_cost_minor=c.cost_minor AND s.delta_pieces=-i.consumed_base_units;`,'1');
 ok('same request replays with no new deduction',runPrep(),'true:400','ozzyl_app');
 const sameKeyParallel=await Promise.all([pgConcurrent(runPrep()),pgConcurrent(runPrep())]);
 if(sameKeyParallel.some(x=>x.status!==0||x.stdout!=='true:400'))
  throw new Error('Concurrent same-key replay mismatch: '+JSON.stringify(sameKeyParallel));
 checks++;console.log('PASS concurrent same-key requests return original receipt without new posting');
 ok('same-key replay unchanged physical balance',`SELECT stock_on_hand FROM catalog_products WHERE shop_id='${shop}' AND id='${ingredient}';`,'300');
 denied('new-key duplicate consumption overflow',runPrep('prepared_request_0002'),'RESTAURANT_PREPARED_PORTION_OVERFLOW');
 ok('overflow has no new source batch',`SELECT count(*) FROM restaurant_preparation_batches WHERE shop_id='${shop}';`,'1');
 const twoTicket=UUID(13),twoItem=UUID(14),twoDispatch=UUID(15);
 const second=structuredClone(evidence);
 second.ingredientEvidence.plan.recipes[0].ticketItemId=twoItem;
 second.ingredientEvidence.plan.recipes[0].portions=3;
 second.ingredientEvidence.plan.recipes[0].components[0].requiredBaseUnits='300';
 second.ingredientEvidence.plan.ingredientTotals[0].requiredBaseUnits='300';
 pg(`INSERT INTO restaurant_tickets VALUES('${shop}','${twoTicket}','SENT_TO_KITCHEN',2);
 INSERT INTO restaurant_ticket_items VALUES('${shop}','${twoItem}','${twoTicket}','${menu}',3,'SENT_TO_KITCHEN');
 INSERT INTO restaurant_kitchen_dispatches VALUES('${shop}','${twoDispatch}','${twoTicket}',1,repeat('e',64),
 '${JSON.stringify(second).replaceAll("'","''")}'::jsonb);`);
 const more=(key,qty)=>`SET app.shop_id='${shop}';SET app.g17_bearer_token='[REDACTED_SECRET]';SELECT exact_replay::text||':'||total_verified_cost_minor::text
 FROM public.restaurant_post_prepared_ingredients(
 '${shop}'::uuid,'${twoTicket}'::uuid,'${location}'::uuid,'${actor}'::uuid,repeat('c',64),1,
 '${key}'::text,'[{"ticketItemId":"${twoItem}","portions":${qty}}]'::jsonb);`;
 denied('same idempotency key altered quantity rejected',runPrep(rkey,1),'RESTAURANT_PREPARED_REPLAY_DRIFT');
 const simulator=pg("SELECT pg_get_functiondef('public.cogs_record_stock_movement()'::regprocedure);").stdout;
 const forged=simulator.replaceAll(opening,UUID(999));
 if(forged===simulator)throw new Error('Cost provenance test fixture drift');
 pg(forged);
 denied('forged opening reference fails with atomic rollback',more('prep_ticket2_forged_01',1),
  'RESTAURANT_PREPARED_ORIGINAL_PROVENANCE_CONFLICT');
 ok('forged source cannot reduce physical stock',
   `SELECT stock_on_hand FROM catalog_products WHERE shop_id='${shop}' AND id='${ingredient}';`,'300');
 ok('forged source cannot commit a batch',
   `SELECT count(*) FROM restaurant_preparation_batches WHERE shop_id='${shop}';`,'1');
 pg(simulator);
 pg(`CREATE OR REPLACE FUNCTION public.cogs_record_stock_movement()
 RETURNS trigger LANGUAGE plpgsql AS $rest09noop$ BEGIN RETURN NEW; END $rest09noop$;`);
 denied('missing COGS sidecar causes atomic failure',
   more('prep_ticket2_test_01',1),'RESTAURANT_PREPARED_COGS_POSTING_UNVERIFIED');
 ok('COGS failure rolls back stock',`SELECT stock_on_hand FROM catalog_products WHERE shop_id='${shop}' AND id='${ingredient}';`,'300');
 ok('COGS failure rolls back batch',`SELECT count(*) FROM restaurant_preparation_batches WHERE shop_id='${shop}';`,'1');
 pg(simulator);
 ok('first partial prepared posting',more('prep_ticket2_live_01',1),'false:200','ozzyl_app');
 ok('second partial prepared posting',more('prep_ticket2_live_02',2),'false:400','ozzyl_app');
 ok('both partial batches aggregate to exact KOT count',`SELECT sum(newly_prepared_portions) FROM restaurant_preparation_portions
   WHERE shop_id='${shop}' AND ticket_id='${twoTicket}';`,'3');
 ok('partial consumption preserves total stock parity',`SELECT stock_on_hand::text||':'||physical_base::text
  FROM catalog_products p JOIN location_stock s ON s.shop_id=p.shop_id AND s.product_id=p.id
  WHERE p.shop_id='${shop}' AND p.id='${ingredient}';`,'0:0');
 ok('partial cumulative cost exhausts approved asset exactly',`SELECT on_hand_base::text||':'||known_asset_minor::text
   FROM cogs_product_valuations WHERE shop_id='${shop}' AND product_id='${ingredient}';`,'0:0');
 ok('duplicate second partial replays without extra deduction',more('prep_ticket2_live_02',2),'true:400','ozzyl_app');
 denied('third partial exceeds original KOT',more('prep_ticket2_live_03',1),'RESTAURANT_PREPARED_PORTION_OVERFLOW');
 ok('no extra batch created on overflow',`SELECT count(*) FROM restaurant_preparation_batches WHERE shop_id='${shop}';`,'3');
 ok('three prepared batches issue three original GL257 receipts',`SELECT count(*) FROM gl_journal_entries
  WHERE shop_id='${shop}' AND source_kind='RESTAURANT_PREPARED_COGS';`,'3');
 ok('all journal COGS debit and Inventory credit sum to original total',
   `SELECT sum(debit_minor)::text||':'||sum(credit_minor)::text FROM gl_journal_entries
    WHERE shop_id='${shop}' AND source_kind='RESTAURANT_PREPARED_COGS';`,'1000:1000');
 ok('every prepared batch has immutable GL audit and journal linkage',
   `SELECT count(*) FROM restaurant_preparation_journal_links l
   JOIN gl_journal_entries j ON j.shop_id=l.shop_id AND j.id=l.journal_id
   JOIN gl_journal_source_audit a ON a.shop_id=j.shop_id AND a.journal_id=j.id
   WHERE l.shop_id='${shop}' AND l.receipt_digest=j.receipt_digest
      AND l.source_digest=j.source_digest AND a.source_digest=j.source_digest;`,'3');
 pg(`UPDATE restaurant_ingredient_posting_authority SET enabled=false WHERE shop_id='${shop}';`);
 denied('independent posting authority OFF blocks even replay',runPrep(),'RESTAURANT_PREPARED_POSTING_DISABLED');
 console.log('REST09G_ATOMIC_STOCK_GL_PG18_PASS '+checks+'/'+checks+' (SIMULATED COGS TRIGGER, ORIGINAL GL257 JOURNAL VALIDATOR)');
}catch(e){console.error('REST09G_ATOMIC_STOCK_GL_PG18_FAIL',String(e));process.exitCode=1;}
finally{if(running)docker(['rm','-f',n],{failOk:true});}
