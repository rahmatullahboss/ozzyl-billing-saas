import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {assertA00HistoricalMigrationPrefix} from './helpers/a00-migration-lineage.js';
import {readFile} from 'node:fs/promises';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import pg from 'pg';

test('A00 RI03 real PostgreSQL 18: adjusted customer spending, archived, zero, RLS and actor denial',
 {timeout:120000},async t=>{
  const {config}=await import('../src/config.js');
  const original={db:config.databaseUrl,owner:config.ownerUrl};
  const own=new URL(original.owner),appUrl=new URL(original.db);
  const disposableRunner=process.env.OZZYL_INTEGRATION_QA==='1' &&
    /^\/ozzyl_r08_qa_[0-9a-f]{16}$/.test(own.pathname) && own.pathname===appUrl.pathname;
  const directQa=own.pathname==='/ozzyl_billing' && appUrl.pathname==='/ozzyl_billing';
  if(config.production||process.env.NODE_ENV==='production'||own.hostname!=='127.0.0.1'||
    appUrl.hostname!=='127.0.0.1'||own.port!=='55492'||appUrl.port!=='55492'||
    own.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app'||
    !(directQa||disposableRunner)){
    t.skip('Only disposable localhost PostgreSQL 18 source permitted');return;
  }
  const name='ozzyl_a00_ri03_'+randomUUID().replaceAll('-','').slice(0,14);
  const adminUrl=new URL(own);adminUrl.pathname='/postgres';
  const qaOwner=new URL(own);qaOwner.pathname='/'+name;
  const qaApp=new URL(appUrl);qaApp.pathname='/'+name;
  const admin=new pg.Client({connectionString:adminUrl.toString()});
  let created=false,connected=false,owner:pg.Client|undefined,api:ReturnType<typeof Fastify>|undefined;
  let db:typeof import('../src/db.js')|undefined;
  t.after(async()=>{
    await api?.close().catch(()=>undefined);
    await db?.pool.end().catch(()=>undefined);
    await owner?.end().catch(()=>undefined);
    if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
    if(connected)await admin.end();
    config.databaseUrl=original.db;config.ownerUrl=original.owner;
  });
  await admin.connect();connected=true;
  const server=await admin.query("SELECT current_setting('server_version_num')::int AS ver");
  assert.ok(server.rows[0].ver>=180000&&server.rows[0].ver<190000);
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  owner=new pg.Client({connectionString:qaOwner.toString()});await owner.connect();
  const {MIGRATION_FILES}=await import('../src/migration-manifest.js');
  assertA00HistoricalMigrationPrefix(MIGRATION_FILES);
  assert.equal(MIGRATION_FILES[64],'069_g08_product_variants.sql');
  assert.equal(MIGRATION_FILES[65],'080_product_manufacturer_barcode_aliases.sql');
  assert.equal(MIGRATION_FILES[66],'081_retail_smart_pack_groups.sql');
  assert.deepEqual(MIGRATION_FILES.slice(48,51),[
    '053_saas_provider_auth_risk_readiness.sql',
    '054_marketing_consent_events.sql',
    '055_cogs_evidence_sidecar.sql']);
  assert.deepEqual(MIGRATION_FILES.slice(51,60),[
    '056_dealer_platform_acl_lockdown.sql',
    '057_dealer_platform_dedicated_role.sql',
    '058_dealer_verified_identity_lock.sql',
    '059_marketing_consent_authority_row_locks.sql',
    '060_marketing_consent_generic_writer_lockdown.sql',
    '061_auth_session_writer_boundary.sql',
    '062_auth_identity_control_acl_lockdown.sql',
    '063_consent_authenticated_writer.sql',
    '064_membership_row_lock_anchor.sql']);
  assert.deepEqual(MIGRATION_FILES.slice(60,72),[
    '065_g11_coupon_financial_ledger.sql',
    '066_storefront_requests.sql','067_warranty_management.sql',
    '068_g07_cycle_count.sql','069_g08_product_variants.sql',
    '080_product_manufacturer_barcode_aliases.sql',
    '081_retail_smart_pack_groups.sql',
    '082_storefront_courier.sql','083_storefront_custom_domains.sql',
    '084_merchant_pathao_courier.sql','085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql']);
  assert.deepEqual(MIGRATION_FILES.slice(72),[
    '087_product_selling_unit_profiles.sql','088_invoice_selling_unit_snapshots.sql',
    '089_physical_pack_allocations.sql','090_mixed_bundle_invoice_snapshots.sql',
    '091_scale_plu_weight_checkout.sql',
    '092_pharmacy_batch_custody.sql',
    '093_pharmacy_supplier_grn_custody.sql','094_pharmacy_partial_original_return.sql',
    '095_showroom_emi.sql','096_customer_invoice_shares.sql',
    '097_electronics_serial.sql','098_customer_invoice_nonrevoking_links.sql',
    '099_pos_transactional_sms.sql','100_pos_sms_restricted_roles.sql',
    '101_commerce_shop_capability_authority.sql']);
  for(const f of MIGRATION_FILES)await owner.query(await readFile(new URL('../sql/'+f,import.meta.url),'utf8'));
  const [ownerA,ownerB,cashier,shopA,shopB,repeat,once,zero,archived,buyerB]=
    Array.from({length:10},()=>randomUUID());
  const tag=randomUUID().slice(0,8),sessions=new Map<string,string>();
  for(const [id,role] of [[ownerA,'owner'],[ownerB,'other'],[cashier,'cashier']] as const){
    const token=randomUUID()+randomUUID();
    sessions.set(role,'ozzyl_session='+token);
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'QA',now())",
      [id,'a00-ri03-'+role+'-'+tag+'@example.invalid',role]);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
      [createHash('sha256').update(token).digest('hex'),id]);
  }
  for(const [shop,person,mark] of [[shopA,ownerA,'a'],[shopB,ownerB,'b']] as const){
    await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '90 days')",
      [shop,'a00-ri03-'+mark+tag,mark,person]);
    await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,person]);
  }
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shopA,cashier]);
  let phone=12345678;
  for(const [id,shop,label,active] of [
    [repeat,shopA,'Repeat buyer',true],[once,shopA,'One timer',true],
    [zero,shopA,'Zero buyer',true],[archived,shopA,'Archived buyer',false],
    [buyerB,shopB,'Foreign buyer',true]
  ] as const){
    await owner.query('INSERT INTO customers(id,shop_id,name,phone,active) VALUES($1,$2,$3,$4,$5)',
      [id,shop,label,'+88017'+String(phone++),active]);
  }
  let seq=0;
  const issue=async(shop:string,who:string,customer:string|null,total:number,status:'POSTED'|'VOIDED'|'REFUNDED'='POSTED',ago=1)=>{
    const id=randomUUID();
    await owner!.query(
      "INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,customer_id,created_at) VALUES($1,$2,$3,$4,$5,$6,0,$7,now()-($8::int*interval '1 day'))",
      [id,shop,++seq,who,status,total,customer,ago]);
    return id;
  };
  const r1=await issue(shopA,cashier,repeat,10000),r2=await issue(shopA,cashier,repeat,8000, 'POSTED',45);
  await issue(shopA,cashier,once,5500);
  await issue(shopA,cashier,archived,2000);
  await issue(shopA,cashier,repeat,9900,'VOIDED');
  await issue(shopA,cashier,once,9999,'REFUNDED');
  await issue(shopA,cashier,null,3000);
  await issue(shopB,ownerB,buyerB,99999);
  const partial=async(id:string,credit:number)=>{
    await owner!.query(
      "INSERT INTO invoice_order_partial_returns(shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,0,'A00 synthetic return')",
      [shopA,id,ownerA,credit]);
  };
  await partial(r1,1200);await partial(r1,800);await partial(r2,1000);
  config.databaseUrl=qaApp.toString();config.ownerUrl=qaOwner.toString();
  const [{registerCustomerIntelligenceRoutes},module]=await Promise.all([
    import('../src/customer-intelligence-routes.js'),import('../src/db.js')
  ]);
  db=module;api=Fastify({logger:false});await api.register(cookie);
  registerCustomerIntelligenceRoutes(api);await api.ready();
  const get=(shop:string,key:string,query='')=>api!.inject({method:'GET',url:'/api/shops/'+shop+'/customers/intelligence'+query,
    headers:sessions.has(key)?{cookie:sessions.get(key)!}:{}});
  assert.equal((await get(shopA,'anonymous')).statusCode,401);
  assert.equal((await get(shopA,'cashier')).statusCode,403);
  assert.equal((await get(shopA,'other')).statusCode,403);
  const top=await get(shopA,'owner','?segment=top');
  assert.equal(top.statusCode,200,top.body);
  const rows=top.json().customers as Array<Record<string,string>>;
  assert.equal(top.json().total,'3');
  assert.deepEqual(rows.map(x=>x.name),['Repeat buyer','One timer','Archived buyer']);
  assert.deepEqual(rows.map(x=>x.adjustedBilledMinor),['15000','5500','2000']);
  assert.equal(rows[0].qualifiedInvoiceCount,'2');
  assert.equal(rows[0].averageBilledMinor,'7500');
  assert.equal(rows[2].active,false);
  assert.equal(top.json().coverage.complete,false);
  assert.equal(top.json().coverage.unlinkedInvoiceCount,'1');
  const repeats=await get(shopA,'owner','?segment=repeat&windowDays=30');
  assert.equal(repeats.statusCode,200,repeats.body);
  assert.equal(repeats.json().total,'1');
  assert.equal(repeats.json().customers[0].windowAdjustedBilledMinor,'8000');
  const oneTime=await get(shopA,'owner','?segment=oneTime');
  assert.equal(oneTime.statusCode,200,oneTime.body);
  assert.equal(oneTime.json().total,'2');
  const noSale=await get(shopA,'owner','?segment=zeroPurchase');
  assert.equal(noSale.statusCode,200,noSale.body);
  assert.equal(noSale.json().total,'1');
  assert.equal(noSale.json().customers[0].id,zero);
  assert.equal((await get(shopA,'owner','?limit=500')).statusCode,422);
  const foreign=await get(shopB,'other','?segment=top');
  assert.equal(foreign.statusCode,200,foreign.body);
  assert.equal(foreign.json().total,'1');
  assert.equal(foreign.json().customers[0].adjustedBilledMinor,'99999');
  const cross=await module.scopedTx(shopA,tx=>tx.query('SELECT id FROM customers WHERE shop_id=$1',[shopB]),
    {isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(cross.rowCount,0);
  // Once a membership is revoked the service's internal owner check denies access.
  await owner.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shopA,ownerA]);
  assert.equal((await get(shopA,'owner')).statusCode,403);
});
