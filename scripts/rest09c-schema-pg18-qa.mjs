/** REST-09C isolated schema acceptance. Local disposable PostgreSQL18 only.
 * Never attaches to a running POS/merchant database or a Docker volume.
 * Invoke from repository root: node scripts/rest09c-schema-pg18-qa.mjs
 */
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';

const container='rest09c-schema-qa-'+process.pid+'-'+randomUUID().slice(0,6);
const migrationPath=process.argv[2]??'sql/343_restaurant_preparation_source_evidence.sql';
const migration=readFileSync(migrationPath,'utf8');
let started=false;let checks=0;
function docker(args,{input,allowFailure=false}={}){
 const r=spawnSync('docker',args,{encoding:'utf8',input,timeout:180000});
 if(r.error||(!allowFailure&&r.status!==0))
  throw new Error('docker '+args[0]+' failed: '+(r.error?.message??r.stderr??r.stdout).slice(0,1500));
 return r;
}
function pg(sql,{allowFailure=false}={}){
 const r=docker(['exec','-i',container,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{input:sql,allowFailure:true});
 if(!allowFailure&&r.status!==0)throw new Error('psql: '+r.stderr.slice(0,1600));
 return r;
}
function pass(name,sql,want){
 const r=pg(sql);
 if(r.stdout.trim()!==want)throw new Error(name+' expected '+JSON.stringify(want)+' got '+JSON.stringify(r.stdout.trim()));
 checks++;process.stdout.write('PASS '+name+'\n');
}
function fail(name,sql,state){
 const r=pg(sql,{allowFailure:true});
 if(r.status===0||!r.stderr.includes(state))throw new Error(name+' expected SQLSTATE '+state+' but exit '+r.status+': '+r.stderr.slice(0,700));
 checks++;process.stdout.write('PASS '+name+' (denied)\n');
}
const t1='00000000-0000-4000-8000-000000000001',t2='00000000-0000-4000-8000-000000000002';
const user='00000000-0000-4000-8000-000000000003';
const ticket1='00000000-0000-4000-8000-000000000011',ticket2='00000000-0000-4000-8000-000000000012';
const dispatch='00000000-0000-4000-8000-000000000013',location='00000000-0000-4000-8000-000000000014';
const batch='00000000-0000-4000-8000-000000000015';
const k='a'.repeat(64),q='request_key_1234567890';
const batchSql=(shop=t1,ticket=ticket1,key=q)=>`INSERT INTO public.restaurant_preparation_batches
(shop_id,id,ticket_id,kitchen_dispatch_id,source_location_id,request_key,original_kot_sha256,ingredient_evidence_sha256,batch_fingerprint,prepared_by)
VALUES('${shop}','${batch}','${ticket}','${dispatch}','${location}','${key}','${k}','${k}','${k}','${user}');`;
try{
 docker(['run','-d','--rm','--network','none','--name',container,
   '-e','POSTGRES_PASSWORD=rest09c-disposable-only',
   'postgres:18-alpine']);
 started=true;
 let ready=false;
 for(let i=0;i<90;i++){
  const r=docker(['exec',container,'pg_isready','-U','postgres'],{allowFailure:true});
  if(r.status===0){ready=true;break}
  // Bounded non-network sleep for child container start.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,200);
 }
 if(!ready)throw new Error('Isolated PG18 startup failed');
 const version=pg('SHOW server_version_num;').stdout.trim();
 if(Number(version)<180000||Number(version)>=190000)throw new Error('PG18 required, got '+version);
 checks++;process.stdout.write('PASS isolated PG18 '+version+'\n');
 pg(`
CREATE ROLE ozzyl_app LOGIN;
CREATE TABLE public.shops(id uuid PRIMARY KEY);
CREATE TABLE public.users(id uuid PRIMARY KEY);
CREATE TABLE public.restaurant_tickets(shop_id uuid NOT NULL,id uuid NOT NULL,PRIMARY KEY(shop_id,id));
CREATE TABLE public.restaurant_ticket_items(shop_id uuid NOT NULL,id uuid NOT NULL,PRIMARY KEY(shop_id,id));
CREATE TABLE public.restaurant_kitchen_dispatches(shop_id uuid NOT NULL,id uuid NOT NULL,PRIMARY KEY(shop_id,id));
CREATE TABLE public.inventory_locations(shop_id uuid NOT NULL,id uuid NOT NULL,PRIMARY KEY(shop_id,id));
CREATE TABLE public.location_stock(shop_id uuid NOT NULL,location_id uuid NOT NULL,product_id uuid NOT NULL,PRIMARY KEY(shop_id,location_id,product_id));
CREATE TABLE public.stock_movements(shop_id uuid NOT NULL,id uuid NOT NULL,PRIMARY KEY(shop_id,id));
CREATE TABLE public.cogs_stock_events(shop_id uuid NOT NULL,id uuid NOT NULL,PRIMARY KEY(shop_id,id));
CREATE TABLE public.invoices(shop_id uuid NOT NULL,id uuid NOT NULL,PRIMARY KEY(shop_id,id));
INSERT INTO public.shops VALUES ('${t1}'),('${t2}');
INSERT INTO public.users VALUES('${user}');
INSERT INTO public.restaurant_tickets VALUES('${t1}','${ticket1}'),('${t2}','${ticket2}');
INSERT INTO public.restaurant_kitchen_dispatches VALUES('${t1}','${dispatch}');
INSERT INTO public.inventory_locations VALUES('${t1}','${location}');
`);
 pg(migration);
 checks++;process.stdout.write('PASS migration apply sha256='+createHash('sha256').update(migration).digest('hex').slice(0,16)+'\n');
 pass('all four preparation tables FORCE RLS',
  `SELECT count(*)::text FROM pg_class WHERE oid IN ('public.restaurant_preparation_batches'::regclass,'public.restaurant_preparation_portions'::regclass,'public.restaurant_preparation_ingredients'::regclass,'public.restaurant_preparation_dispositions'::regclass) AND relrowsecurity AND relforcerowsecurity;`,'4');
 pass('app read-only grant policy',
 `SELECT bool_and(has_table_privilege('ozzyl_app',tbl,'SELECT') AND NOT has_table_privilege('ozzyl_app',tbl,'INSERT') AND NOT has_table_privilege('ozzyl_app',tbl,'UPDATE') AND NOT has_table_privilege('ozzyl_app',tbl,'DELETE')) FROM unnest(ARRAY['public.restaurant_preparation_batches','public.restaurant_preparation_portions','public.restaurant_preparation_ingredients','public.restaurant_preparation_dispositions']) tbl;`,'t');
 pg(batchSql());
 checks++;process.stdout.write('PASS original immutable preparation source inserted by migration owner\n');
 pass('shop1 reader sees own source',`SET ROLE ozzyl_app;SET app.shop_id='${t1}';SELECT count(*) FROM public.restaurant_preparation_batches;`,'1');
 pass('shop2 cannot see shop1 source',`SET ROLE ozzyl_app;SET app.shop_id='${t2}';SELECT count(*) FROM public.restaurant_preparation_batches;`,'0');
 fail('app cannot insert source',`SET ROLE ozzyl_app;SET app.shop_id='${t1}';${batchSql(t1,ticket1,'another_request_123456789')}`,'permission denied');
 fail('original batch cannot be rewritten',`UPDATE public.restaurant_preparation_batches SET request_key='changed_request_12345678' WHERE shop_id='${t1}';`,'RESTAURANT_PREPARATION_IMMUTABLE');
 fail('duplicate replay key conflicts',`INSERT INTO public.restaurant_preparation_batches(shop_id,ticket_id,kitchen_dispatch_id,source_location_id,request_key,original_kot_sha256,ingredient_evidence_sha256,batch_fingerprint,prepared_by) VALUES('${t1}','${ticket1}','${dispatch}','${location}','${q}','${k}','${k}','${k}','${user}');`,'duplicate key');
 fail('cross-tenant ticket FK denied',`INSERT INTO public.restaurant_preparation_batches(shop_id,ticket_id,kitchen_dispatch_id,source_location_id,request_key,original_kot_sha256,ingredient_evidence_sha256,batch_fingerprint,prepared_by) VALUES('${t1}','${ticket2}','${dispatch}','${location}','other_key_1234567890','${k}','${k}','${k}','${user}');`,'foreign key');
 fail('portion over KOT count denied',`INSERT INTO public.restaurant_preparation_portions(shop_id,batch_id,ticket_id,ticket_item_id,newly_prepared_portions,original_kot_portions,original_recipe_sha256) VALUES('${t1}','${batch}','${ticket1}','${ticket1}',3,2,'${k}');`,'check constraint');
 pass('no physical or GL source writer exposed',`SELECT count(*) FROM pg_proc WHERE proname LIKE 'restaurant_post_%' AND pronamespace='public'::regnamespace;`,'0');
 console.log('REST09C_SCHEMA_PG18_QA_PASS '+checks+'/'+checks);
}catch(error){console.error('REST09C_SCHEMA_PG18_QA_FAIL',String(error));process.exitCode=1;}
finally{
 if(started)docker(['rm','-f',container],{allowFailure:true});
}
