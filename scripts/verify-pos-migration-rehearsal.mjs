/**
 * Agent 02 synthetic 031-applied -> 037 upgrade rehearsal only.
 * NEVER an authorized production-copy / encrypted offsite restore certification.
 * Guard: exact frozen migration/runtime source, localhost PG18 on approved QA port,
 * unique task-owned disposable database, explicit owner/app roles.
 * Usage: node --import tsx scripts/verify-pos-migration-rehearsal.mjs
 */
import {randomBytes,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.js';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const FROZEN='fb97c1e73182af7f1d0ae68a7befb9d2ac870d93';
const LABEL_SHA='b165ddf4278745367f0c436a2b120d2ea6aa99c9d886286b7bdf361d7515290a';
const prefix='ozzyl_r08_qa_';
const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
function ok(condition,message){if(!condition)throw Error('QA_ASSERT_FAIL '+message);}
function sha(s){return createHash('sha256').update(s).digest('hex');}
function command(bin,args,env=process.env){
  const r=spawnSync(bin,args,{cwd:process.cwd(),env,encoding:'utf8',timeout:90000,maxBuffer:12*1024*1024});
  if(r.error||r.status!==0)throw Error('QA_COMMAND_FAILED '+bin+' '+args.slice(0,2).join(' ')+
    ': '+String(r.stderr||r.stdout||r.error).slice(-900));
  return r.stdout.trim();
}
const diff=command('git',['diff','--name-only',FROZEN+'..HEAD']).split('\n').filter(Boolean);
ok(diff.every(p=>p==='scripts/verify-pos-migration-rehearsal.mjs' ||
  p.startsWith('docs/pos-next-agents-20261109/')),'frozen runtime/migration files changed');
ok(!config.production&&process.env.NODE_ENV!=='production'&&
  owner.hostname==='127.0.0.1'&&app.hostname==='127.0.0.1'&&
  owner.port==='55492'&&app.port==='55492'&&
  owner.username==='ozzyl_owner'&&app.username==='ozzyl_app'&&
  owner.pathname==='/ozzyl_billing'&&app.pathname==='/ozzyl_billing',
  'REFUSE non-dedicated local PostgreSQL target');
ok(MIGRATION_FILES.length===33&&MIGRATION_FILES[26]==='031_label_print_preferences.sql'&&
  MIGRATION_FILES[27]==='032_purchase_goods_receiving.sql'&&
  MIGRATION_FILES[32]==='037_cash_drawer_source_guard.sql','unexpected manifest');
const label=await readFile(new URL('../sql/031_label_print_preferences.sql',import.meta.url),'utf8');
ok(sha(label)===LABEL_SHA,'canonical label 031 checksum changed');

const dbName=prefix+randomBytes(8).toString('hex');
const root=new URL(owner);root.pathname='/postgres';
const ownerQa=new URL(owner);ownerQa.pathname='/'+dbName;
const appQa=new URL(app);appQa.pathname='/'+dbName;
const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerQa.toString(),
 DATABASE_URL:appQa.toString(),DATABASE_APP_PASSWORD:config.appPassword};
const admin=new pg.Client({connectionString:root.toString()});
let client,appClient,created=false,passes=[];
const pass=(name,detail={})=>{passes.push(name);console.log(JSON.stringify({test:name,status:'PASS',...detail}));};
const auditTables=[
 'invoices','invoice_lines','invoice_payments','refund_records','expenses',
 'expense_payments','retail_suppliers','purchase_orders','purchase_order_lines',
 'catalog_products','stock_movements'
];
const newEvidence=[
 'purchase_receipts','purchase_receipt_lines','purchase_payables',
 'purchase_supplier_payments','purchase_supplier_returns','cash_drawer_events'
];
async function scalar(sql,params=[]){return (await client.query(sql,params)).rows[0];}
async function fingerprint(table){
 const v=await scalar('SELECT count(*)::int AS n, md5(coalesce(string_agg(('+
 (table==='stock_movements'?"to_jsonb(t)-'purchase_receipt_line_id'-'purchase_supplier_return_id'":'to_jsonb(t)')+
 ")::text,'|' ORDER BY t.id),'')) AS digest FROM "+table+" t");
 return v;
}
async function fingerprints(){
 const out={};for(const table of auditTables)out[table]=await fingerprint(table);
 out.labels=await scalar("SELECT md5(coalesce(string_agg(id::text||':'||label_extra_preferences::text,'|' ORDER BY id),'')) AS digest FROM shops");
 out.invoiceMoney=await scalar('SELECT coalesce(sum(total_minor),0)::text AS total,coalesce(sum(paid_minor),0)::text AS paid FROM invoices');
 out.paymentMoney=await scalar('SELECT coalesce(sum(amount_minor),0)::text AS amount FROM invoice_payments');
 out.refundMoney=await scalar('SELECT coalesce(sum(amount_minor),0)::text AS amount FROM refund_records');
 out.expenseMoney=await scalar('SELECT coalesce(sum(amount_minor),0)::text AS amount,coalesce(sum(paid_minor),0)::text AS paid FROM expenses');
 return out;
}
async function rejected(sql,params,sqlState){
 try{await client.query(sql,params);}catch(e){
  ok(e.code===sqlState,'unexpected SQLSTATE '+String(e.code)+' expected '+sqlState);
  return;
 }throw Error('QA_ASSERT_FAIL expected rejection '+sqlState);
}
try{
 await admin.connect();
 const ver=await admin.query("SELECT current_setting('server_version_num')::int AS version");
 ok(ver.rows[0].version>=180000&&ver.rows[0].version<190000,'requires PostgreSQL 18');
 const role=await admin.query("SELECT rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname='ozzyl_app'");
 ok(role.rowCount===1&&!role.rows[0].rolsuper&&!role.rows[0].rolbypassrls&&role.rows[0].rolcanlogin,
   'non-privileged existing app role required');
 await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
 client=new pg.Client({connectionString:ownerQa.toString()});await client.connect();
 await client.query('BEGIN');
 try{
  await client.query("CREATE TABLE schema_migrations(filename TEXT PRIMARY KEY,checksum TEXT NOT NULL CHECK(checksum ~ '^[a-f0-9]{64}$'),applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),baselined BOOLEAN NOT NULL DEFAULT false)");
  for(const file of MIGRATION_FILES.slice(0,27)){
   const source=await readFile(new URL('../sql/'+file,import.meta.url),'utf8');
   await client.query(source);
   await client.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[file,sha(source)]);
  }
  await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e;}
 const seeded=[];
 for(const suffix of ['a','b']){
  const user=await scalar('INSERT INTO users(email,display_name,password_hash) VALUES($1,$2,$3) RETURNING id',
     ['agent02-'+suffix+'-'+dbName+'@example.invalid','Synthetic QA '+suffix,'synthetic-not-a-real-hash']);
  const shop=await scalar('INSERT INTO shops(slug,name,owner_user_id,active_until,label_extra_preferences) VALUES($1,$2,$3,now()+interval \'3 days\',$4::jsonb) RETURNING id',
     ['agent02-'+suffix+'-'+dbName,'QA Shop '+suffix,user.id,'{"showSku":true}']);
  await client.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",[shop.id,user.id]);
  await client.query('INSERT INTO invoice_sequences(shop_id,last_number) VALUES($1,1)',[shop.id]);
  const inv=await scalar("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,status) VALUES($1,1,$2,1000,1000,$3) RETURNING id",
     [shop.id,user.id,suffix==='a'?'REFUNDED':'POSTED']);
  await client.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor) VALUES($1,$2,1,'Synthetic',1,1000,1000)",[shop.id,inv.id]);
  const payment=await scalar("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',1000) RETURNING id",[shop.id,inv.id]);
  const product=await scalar("INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor) VALUES($1,$2,$3,1200) RETURNING id",[shop.id,'Synthetic Product '+suffix,'SYN-'+suffix]);
  if(suffix==='a'){
   await client.query("INSERT INTO refund_records(shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason) VALUES($1,$2,$3,$3,1000,'CASH','Synthetic recorded-only refund')",[shop.id,inv.id,user.id]);
   const cat=await scalar("INSERT INTO expense_categories(shop_id,name,created_by) VALUES($1,'QA expense',$2) RETURNING id",[shop.id,user.id]);
   const exp=await scalar("INSERT INTO expenses(shop_id,category_id,title,amount_minor,paid_minor,spent_on,created_by) VALUES($1,$2,'QA historic expense',300,200,CURRENT_DATE,$3) RETURNING id",[shop.id,cat.id,user.id]);
   await client.query("INSERT INTO expense_payments(shop_id,expense_id,amount_minor,method,paid_on,recorded_by) VALUES($1,$2,200,'CASH',CURRENT_DATE,$3)",[shop.id,exp.id,user.id]);
   const supplier=await scalar("INSERT INTO retail_suppliers(shop_id,name,created_by) VALUES($1,'Synthetic Supplier',$2) RETURNING id",[shop.id,user.id]);
   const po=await scalar("INSERT INTO purchase_orders(shop_id,supplier_id,total_minor,created_by) VALUES($1,$2,400,$3) RETURNING id",[shop.id,supplier.id,user.id]);
   await client.query("INSERT INTO purchase_order_lines(shop_id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,1,'Synthetic Product a','PCS','Pack',1,2,2,200,400)",[shop.id,po.id,product.id]);
  }
  seeded.push({userId:user.id,shopId:shop.id,invoiceId:inv.id,paymentId:payment.id});
 }
 const original=await fingerprints();
 ok(original.invoices.n===2&&original.refund_records.n===1&&
    original.expenses.n===1&&original.purchase_order_lines.n===1,'seed did not cover required historical sources');
 pass('synthetic_031_applied_history',{ledger:27,historicalInvoices:2,historicalRefunds:1,historicalExpenses:1,purchaseDraftLines:1});
 const beforeLedger=await scalar("SELECT checksum FROM schema_migrations WHERE filename='031_label_print_preferences.sql'");
 ok(beforeLedger.checksum===LABEL_SHA,'031 ledger digest mismatch');
 function migrateRunner(){
  const x=spawnSync('node',['--import','tsx','src/migrate.ts'],{cwd:process.cwd(),env,encoding:'utf8',timeout:90000,maxBuffer:3*1024*1024});
  return {code:x.status,stdout:x.stdout??'',stderr:x.stderr??'',error:x.error};
 }
 let run=migrateRunner();
 ok(run.code===0,'migration failed: '+run.stderr.slice(-1200));
 let m=JSON.parse(run.stdout.trim().split('\n').at(-1));
 ok(m.applied===6&&m.skipped===27&&m.ledgerEntries===33,'27->33 migration count mismatch');
 run=migrateRunner();ok(run.code===0,'migration replay failed: '+run.stderr.slice(-1200));
 m=JSON.parse(run.stdout.trim().split('\n').at(-1));
 ok(m.applied===0&&m.skipped===33&&m.ledgerEntries===33,'replay not no-op');
 pass('upgrade_27_to_33_and_replay',{upgradeApplied:6,upgradeSkipped:27,replayApplied:0,replaySkipped:33});
 const latest=await fingerprints();
 ok(JSON.stringify(original)===JSON.stringify(latest),'historical records/money/label preferences changed');
 for(const table of newEvidence)ok((await fingerprint(table)).n===0,'upgrade invented evidence rows: '+table);
 pass('preserve_historical_rows_and_money',{tables:auditTables.length,labelsPreserved:true,inventedEvidence:0});
 const newTenantTables=[...newEvidence,'cash_shifts'];
 const flags=await client.query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relkind='r' AND relname=ANY($1::text[])",[newTenantTables]);
 ok(flags.rows.length===newTenantTables.length&&flags.rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity),'FORCE RLS gap');
 const constraints=await client.query("SELECT conrelid::regclass::text AS table_name,pg_get_constraintdef(oid) AS ddl FROM pg_constraint WHERE contype='f' AND conrelid::regclass::text = ANY($1::text[])",[newTenantTables]);
 for(const name of ['purchase_receipt_lines','purchase_payables','purchase_supplier_payments','purchase_supplier_returns','cash_drawer_events']){
  ok(constraints.rows.some(r=>r.table_name===name&&r.ddl.includes('FOREIGN KEY (shop_id,')),'missing composite tenant FK '+name);
 }
 const indexNames=['stock_purchase_receipt_line_once','stock_supplier_return_once','cash_drawer_one_payment_event','cash_shifts_one_open_per_cashier'];
 const idx=await client.query("SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname=ANY($1::text[])",[indexNames]);
 ok(idx.rows.length===indexNames.length,'missing immutable/source-unique index');
 const triggers=await client.query("SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgname=ANY($1::text[])",[['cash_shift_one_way_close','cash_drawer_open_guard','cash_drawer_source_guard']]);
 ok(triggers.rows.length===3,'cash shift triggers absent');
 for(const table of newEvidence){
  const check=await scalar("SELECT has_table_privilege('ozzyl_app',$1,'SELECT') AS r,has_table_privilege('ozzyl_app',$1,'UPDATE') AS u,has_table_privilege('ozzyl_app',$1,'DELETE') AS d",[table]);
  ok(check.r&&!check.u&&!check.d,'app immutable privilege mismatch '+table);
 }
 const shiftPrivileges=await scalar("SELECT has_table_privilege('ozzyl_app','cash_shifts','SELECT') AS r,has_table_privilege('ozzyl_app','cash_shifts','DELETE') AS d,has_column_privilege('ozzyl_app','cash_shifts','status','UPDATE') AS update_close");
 ok(shiftPrivileges.r&&!shiftPrivileges.d&&shiftPrivileges.update_close,'shift close privileges');
 pass('schema_role_fk_rls_indexes_triggers',{forcedRlsTables:newTenantTables.length,compositeFkTables:5,immutableEvidenceTables:newEvidence.length});
 appClient=new pg.Client({connectionString:appQa.toString()});await appClient.connect();
 ok((await appClient.query('SELECT count(*)::int AS n FROM invoices')).rows[0].n===0,'unscoped tenant leak');
 await appClient.query('BEGIN READ ONLY');
 await appClient.query("SELECT set_config('app.shop_id',$1,true)",[seeded[0].shopId]);
 ok((await appClient.query('SELECT count(*)::int AS n FROM invoices')).rows[0].n===1,'shop A invoice count');
 ok((await appClient.query('SELECT count(*)::int AS n FROM refund_records')).rows[0].n===1,'shop A refund count');
 await appClient.query('ROLLBACK');
 await appClient.query('BEGIN READ ONLY');
 await appClient.query("SELECT set_config('app.shop_id',$1,true)",[seeded[1].shopId]);
 ok((await appClient.query('SELECT count(*)::int AS n FROM invoices')).rows[0].n===1,'shop B invoice count');
 ok((await appClient.query('SELECT count(*)::int AS n FROM refund_records')).rows[0].n===0,'shop B saw shop A refund');
 await appClient.query('ROLLBACK');
 pass('two_tenant_app_rls_isolation');
 const shift=await scalar("INSERT INTO cash_shifts(shop_id,cashier_user_id,opened_by,opening_float_minor) VALUES($1,$2,$2,0) RETURNING id",[seeded[0].shopId,seeded[0].userId]);
 const eventArgs=[seeded[0].shopId,shift.id,seeded[0].userId,seeded[0].paymentId];
 await client.query("INSERT INTO cash_drawer_events(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,invoice_payment_id) VALUES($1,$2,$3,$3,'CASH_SALE',1000,$4)",eventArgs);
 await rejected("INSERT INTO cash_drawer_events(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,invoice_payment_id) VALUES($1,$2,$3,$3,'CASH_SALE',1000,$4)",eventArgs,'23505');
 await rejected("INSERT INTO cash_drawer_events(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,reason) VALUES($1,$2,$3,$3,'CASH_REFUND',1000,'Synthetic recorded refund')",eventArgs.slice(0,3),'23514');
 await rejected("INSERT INTO cash_drawer_events(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,reason) VALUES($1,$2,$3,$4,'CASH_TOPUP',100,'Invalid actor')",[seeded[0].shopId,shift.id,seeded[0].userId,seeded[1].userId],'23514');
 ok((await fingerprint('cash_drawer_events')).n===1,'drawer duplicates after rejected inserts');
 pass('cashier_refund_actor_guard_and_exactly_once_event',{validEvents:1,duplicateDenied:true,recordedOnlyRefundDenied:true,wrongShopActorDenied:true});
 const correct=await scalar("SELECT checksum FROM schema_migrations WHERE filename='031_label_print_preferences.sql'");
 await client.query("UPDATE schema_migrations SET checksum=repeat('0',64) WHERE filename='031_label_print_preferences.sql'");
 run=migrateRunner();
 ok(run.code!==0&&run.stderr.includes('MIGRATION_CHECKSUM_MISMATCH'),'checksum corruption not rejected');
 await client.query("UPDATE schema_migrations SET checksum=$1 WHERE filename='031_label_print_preferences.sql'",[correct.checksum]);
 run=migrateRunner();ok(run.code===0,'checksum recovery failed');
 await client.query("DELETE FROM schema_migrations WHERE filename='033_purchase_supplier_payables.sql'");
 run=migrateRunner();ok(run.code!==0&&run.stderr.includes('MIGRATION_HISTORY_GAP'),'prefix gap not rejected');
 const file='033_purchase_supplier_payables.sql',sql=await readFile(new URL('../sql/'+file,import.meta.url),'utf8');
 await client.query("INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)",[file,sha(sql)]);
 run=migrateRunner();ok(run.code===0,'prefix restoration failed');
 pass('checksum_prefix_fail_closed_and_recovery');
 console.log(JSON.stringify({status:'LOCAL_SYNTHETIC_UPGRADE_PASS',sourceSha:FROZEN,qaBranchHead:command('git',['rev-parse','HEAD']),postgresMajor:18,
   checks:passes,productionCopy:false,offsiteEncryptedDbMediaRestore:false,releaseGo:false,taskDbDroppedInFinally:true}));
}catch(e){console.error(JSON.stringify({status:'LOCAL_SYNTHETIC_UPGRADE_FAIL',reason:String(e.message??e),checks:passes}));process.exitCode=1;}
finally{
 if(appClient)await appClient.end().catch(()=>{});
 if(client)await client.end().catch(()=>{});
 if(created){
  try{await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');console.log(JSON.stringify({cleanup:'TASK_DISPOSABLE_DB_DROPPED'}));}
  catch(e){process.exitCode=1;console.error(JSON.stringify({cleanup:'FAILED',reason:String(e.message??e)}));}
 }
 await admin.end().catch(()=>{});
}
