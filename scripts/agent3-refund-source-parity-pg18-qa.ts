/** Agent 3: intentionally corrupted HISTORICAL refund attribution fixture.
 * Disposable PostgreSQL 18 only. Superuser trigger-bypass is used ONLY to
 * simulate a legacy/imported incomplete refund that canonical writers reject;
 * never use this command against any installed or merchant database.
 */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';
const forbidden=['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL',
 'PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'];
for(const k of forbidden)if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
if(process.env.NODE_ENV==='production'||process.env.AGENT3_REFUND_SOURCE_PARITY_QA!=='YES'||
 !/^55\d{3}$/.test(process.env.G16_QA_PORT??''))throw Error('DISPOSABLE_PG18_ONLY');
const target='127.0.0.1:'+process.env.G16_QA_PORT+'/g16qa';
const db=new pg.Client({connectionString:'postgres://postgres@'+target});
const [shop,foreignShop,owner,cashier,foreignOwner,branch,invoice,payment,partialReturn,refund]=
 Array.from({length:10},()=>randomUUID());
const token=randomUUID()+randomUUID(),foreignToken=randomUUID()+randomUUID();
const today=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|null=null;
try{
 await db.connect();
 const proof=(await db.query(`SELECT current_database() db,current_setting('server_version_num')::int pg,
 (SELECT count(*)::int FROM schema_migrations) registered,
 to_regclass('public.g16_refund_payment_allocations') IS NOT NULL AS allocations`)).rows[0];
 assert.deepEqual([proof.db,Math.floor(proof.pg/10000),proof.registered,proof.allocations],['g16qa',18,87,true]);
 for(const [id,secret] of [[owner,token],[foreignOwner,foreignToken]]){
  await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Parity QA','qa-only',now())",[id,id+'@example.invalid']);
  await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 days')",
   [createHash('sha256').update(secret).digest('hex'),id]);
 }
 await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Parity QA cashier','qa-only',now())",
  [cashier,cashier+'@example.invalid']);
 await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Agent 3 source parity',$3,now()+interval '30 days'),($4,$5,'Agent 3 foreign',$6,now()+interval '30 days')",
  [shop,'a3-parity-'+shop.slice(0,8),owner,foreignShop,'a3-parity-'+foreignShop.slice(0,8),foreignOwner]);
 await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",
  [shop,owner,cashier,foreignShop,foreignOwner]);
 await db.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Source parity',$3)",[shop,branch,owner]);
 await db.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'parity-qa','parity-qa')",[shop]);
 await db.query(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,issue_branch_id,status)
 VALUES($1,$2,980099,$3,100,100,true,$4,'POSTED')`,[invoice,shop,cashier,branch]);
 await db.query(`INSERT INTO invoice_payments(id,shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by,reference,received_at,received_on)
 VALUES($1,$2,$3,'MANUAL_BANK',100,$4,$5,'PARITY_IMMUTABLE_SOURCE',clock_timestamp(),$6::date)`,[payment,shop,invoice,branch,cashier,today]);

 // Deliberately bypass ORIGINAL write guards for a malformed *historical*
 // row. This probes readers, not business-writer permission or posting.
 await db.query('BEGIN');
 try{
  await db.query('SET LOCAL session_replication_role=replica');
  await db.query(`INSERT INTO invoice_order_partial_returns(id,shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason,return_branch_id)
   VALUES($1,$2,$3,$4,20,20,'Legacy refund source missing allocation',$5)`,
   [partialReturn,shop,invoice,owner,branch]);
  await db.query(`INSERT INTO refund_records(id,shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,
    method,reason,partial_return_id,refund_branch_id)
   VALUES($1,$2,$3,$4,$5,20,'MANUAL_BANK','Legacy linked refund lacked allocation',$6,$7)`,
   [refund,shop,invoice,owner,cashier,partialReturn,branch]);
  await db.query('SET LOCAL session_replication_role=origin');
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e;}

 process.env.NODE_ENV='test';
 Object.assign(process.env,{DATABASE_URL:'postgres://ozzyl_app@'+target,
   DATABASE_OWNER_URL:'postgres://postgres@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 const report=async(shopId=shop,cookie=token)=>app!.inject({method:'GET',
  url:'/api/shops/'+shopId+'/reports/branch-summary?branchId='+branch+'&from='+today+'&to='+today,
  remoteAddress:'10.230.0.9',headers:{cookie:'ozzyl_session='+cookie,'x-ozzyl-client':'1'}});
 const foreign=await report(foreignShop,foreignToken);
 assert.ok([403,404,409].includes(foreign.statusCode),foreign.body);
 const missing=await report();
 assert.equal(missing.statusCode,200,missing.body);
 const bad=missing.json();
 assert.equal(bad.finance.financeVerification,'INCOMPLETE');
 assert.equal(bad.finance.verifiedRevenueMinor,null);
 assert.equal(bad.financePeriod.historicalDue.opening.shop.exactDueMinor,'0');
 assert.equal(bad.financePeriod.historicalDue.closing.shop.exactDueMinor,null);
 assert.ok(bad.financePeriod.shopOperatingResult.blockers.includes('ORIGINAL_REFUND_ALLOCATION_INCOMPLETE'));
 assert.equal(bad.financePeriod.shopOperatingResult.recordedOperatingResultMinor,null);
 console.log('PASS PG18 malformed historical refund: unknown financial parity, due, P/L, no invented money');

 // Restore source attribution through the ORIGINAL relation. This is a
 // synthetic privileged QA repair, not a new application settlement path.
 await db.query(`INSERT INTO g16_refund_payment_allocations
   (shop_id,invoice_id,refund_id,payment_id,amount_minor,actor_user_id)
   VALUES($1,$2,$3,$4,20,$5)`,[shop,invoice,refund,payment,owner]);
 const recovered=await report();
 assert.equal(recovered.statusCode,200,recovered.body);
 const good=recovered.json();
 assert.equal(good.finance.financeVerification,'SOURCE_EVENT_PARITY');
 assert.equal(good.financePeriod.historicalDue.closing.shop.exactDueMinor,'0');
 assert.ok(!good.financePeriod.shopOperatingResult.blockers.includes('ORIGINAL_REFUND_ALLOCATION_INCOMPLETE'));
 // A late *source allocation* must not retroactively certify the historical
 // opening cutoff even when today's current source totals are correct. Model a
 // legacy refund created yesterday and allocated today, not a normal writer.
 const oldDate=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 const pastInvoice=randomUUID(),pastPayment=randomUUID(),pastReturn=randomUUID(),pastRefund=randomUUID();
 const stamp=(hh:string)=>oldDate+'T'+hh+':00+06:00';
 await db.query(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,issue_branch_id,status,created_at)
  VALUES($1,$2,980100,$3,100,100,true,$4,'POSTED',$5::timestamptz)`,[pastInvoice,shop,cashier,branch,stamp('09:00')]);
 await db.query(`INSERT INTO invoice_payments(id,shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by,reference,received_at,received_on)
  VALUES($1,$2,$3,'MANUAL_BANK',100,$4,$5,'PAST_IMMUTABLE_SOURCE',$6::timestamptz,$7::date)`,
  [pastPayment,shop,pastInvoice,branch,cashier,stamp('10:00'),oldDate]);
 await db.query('BEGIN');
 try{
  await db.query('SET LOCAL session_replication_role=replica');
  await db.query(`INSERT INTO invoice_order_partial_returns(id,shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason,return_branch_id,recorded_at)
   VALUES($1,$2,$3,$4,20,20,'Legacy late allocation source fixture',$5,$6::timestamptz)`,
   [pastReturn,shop,pastInvoice,owner,branch,stamp('16:00')]);
  await db.query(`INSERT INTO refund_records(id,shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,
   method,reason,partial_return_id,refund_branch_id,recorded_at)
   VALUES($1,$2,$3,$4,$5,20,'MANUAL_BANK','Legacy late source allocation fixture',$6,$7,$8::timestamptz)`,
   [pastRefund,shop,pastInvoice,owner,cashier,pastReturn,branch,stamp('17:00')]);
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e;}
 const beforeLateFix=await report();
 assert.equal(beforeLateFix.statusCode,200,beforeLateFix.body);
 assert.equal(beforeLateFix.json().financePeriod.historicalDue.opening.shop.exactDueMinor,null);
 await db.query(`INSERT INTO g16_refund_payment_allocations
   (shop_id,invoice_id,refund_id,payment_id,amount_minor,actor_user_id)
   VALUES($1,$2,$3,$4,20,$5)`,[shop,pastInvoice,pastRefund,pastPayment,owner]);
 const afterLateFix=await report();
 assert.equal(afterLateFix.statusCode,200,afterLateFix.body);
 assert.equal(afterLateFix.json().finance.financeVerification,'SOURCE_EVENT_PARITY');
 assert.equal(afterLateFix.json().financePeriod.historicalDue.opening.shop.exactDueMinor,null,
   'A later recorded source allocation must not rewrite an earlier exact-history decision');
 assert.equal(afterLateFix.json().financePeriod.historicalDue.closing.shop.exactDueMinor,'0');
 console.log('PASS original refund late allocation: current source repaired; historical opening still UNKNOWN');
 const cash=(await db.query('SELECT count(*)::int n FROM cash_drawer_events WHERE shop_id=$1',[shop])).rows[0].n;
 assert.equal(cash,0);
 console.log('PASS PG18 repaired original refund allocation: source parity and historical due restored; no cash drawer movement');
}finally{
 await app?.close().catch(()=>undefined);
 await db.end().catch(()=>undefined);
}
