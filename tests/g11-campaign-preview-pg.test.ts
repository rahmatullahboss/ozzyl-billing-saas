import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {reviewG11CampaignDraft} from '../shared/g11-campaign-draft.js';

/**
 * No preexisting merchant/production data is touched. Only a fresh DB named
 * ozzyl_g11_preview_<random> on the existing localhost PostgreSQL 18 QA
 * instance is created and dropped. Guard against production/live credentials.
 */
test('G11 M2 real PG18: owner-only RI03 projection, two shops, FORCE RLS, incomplete coverage',
  {timeout:120000},async t=>{
    const {config}=await import('../src/config.js');
    const original={db:config.databaseUrl,owner:config.ownerUrl};
    const own=new URL(original.owner),appUrl=new URL(original.db);
    const directQa=own.pathname==='/ozzyl_billing'&&appUrl.pathname==='/ozzyl_billing';
    // A00-only disposable PostgreSQL 18 container: no production or shared
    // tenant data, random QA-owned port and separate freshly created DB.
    const disposable=process.env.G11_LOCAL_DISPOSABLE_PG18==='YES'&&
      process.env.AUTH062_LOCAL_ONLY==='YES'&&
      process.env.CONSENT063_LOCAL_ONLY==='YES'&&
      process.env.NODE_ENV==='test'&&own.port!==''&&
      own.port===appUrl.port&&own.port!=='5432';
    const isolatedRunner=process.env.OZZYL_INTEGRATION_QA==='1'&&
      /^\/ozzyl_r08_qa_[0-9a-f]{16}$/.test(own.pathname)&&own.pathname===appUrl.pathname;
    if(config.production||process.env.NODE_ENV==='production'||
      own.hostname!=='127.0.0.1'||appUrl.hostname!=='127.0.0.1'||
      ((own.port!=='55492'||appUrl.port!=='55492')&&!disposable)||
      own.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app'||
      !(directQa||isolatedRunner||disposable)){
      t.skip('requires disposable localhost QA PostgreSQL, never production');return;
    }
    const name='ozzyl_g11_preview_'+randomUUID().replaceAll('-','').slice(0,14);
    const adminUrl=new URL(own);adminUrl.pathname='/postgres';
    const ownerUrl=new URL(own);ownerUrl.pathname='/'+name;
    const appUrlQa=new URL(appUrl);appUrlQa.pathname='/'+name;
    const admin=new pg.Client({connectionString:adminUrl.toString()});
    let created=false,connected=false,owner:pg.Client|undefined,
      db:typeof import('../src/db.js')|undefined;
    t.after(async()=>{
      await db?.pool.end().catch(()=>undefined);
      await owner?.end().catch(()=>undefined);
      if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
      if(connected)await admin.end();
      config.databaseUrl=original.db;
      config.ownerUrl=original.owner;
    });
    await admin.connect();connected=true;
    const ver=await admin.query("SELECT current_setting('server_version_num')::int AS ver");
    assert.ok(ver.rows[0].ver>=180000&&ver.rows[0].ver<190000);
    await admin.query('CREATE DATABASE "'+name+'"');created=true;
    owner=new pg.Client({connectionString:ownerUrl.toString()});
    await owner.connect();
    const {MIGRATION_FILES}=await import('../src/migration-manifest.js');
    assert.equal(MIGRATION_FILES.length,80);
  assert.deepEqual(MIGRATION_FILES.slice(72),[
    '087_product_selling_unit_profiles.sql','088_invoice_selling_unit_snapshots.sql',
    '089_physical_pack_allocations.sql','090_mixed_bundle_invoice_snapshots.sql',
    '091_scale_plu_weight_checkout.sql',
    '092_pharmacy_batch_custody.sql',
    '093_pharmacy_supplier_grn_custody.sql','094_pharmacy_partial_original_return.sql']);
    assert.equal(MIGRATION_FILES[64],'069_g08_product_variants.sql');
    assert.equal(MIGRATION_FILES[65],'080_product_manufacturer_barcode_aliases.sql');
    assert.equal(MIGRATION_FILES[66],'081_retail_smart_pack_groups.sql');
    assert.equal(MIGRATION_FILES[59],'064_membership_row_lock_anchor.sql');
    assert.deepEqual(MIGRATION_FILES.slice(60,72),[
      '065_g11_coupon_financial_ledger.sql',
      '066_storefront_requests.sql','067_warranty_management.sql',
      '068_g07_cycle_count.sql','069_g08_product_variants.sql',
      '080_product_manufacturer_barcode_aliases.sql',
      '081_retail_smart_pack_groups.sql','082_storefront_courier.sql',
      '083_storefront_custom_domains.sql','084_merchant_pathao_courier.sql',
      '085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql']);
    for(const file of MIGRATION_FILES)
      await owner.query(await readFile(new URL('../sql/'+file,import.meta.url),'utf8'));

    const [ownerA,ownerB,cashier,shopA,shopB,buyerA,archivedA,buyerB,
      productA,productB,inactiveA]=Array.from({length:11},()=>randomUUID());
    const suffix=randomUUID().slice(0,8);
    for(const [id,role] of [[ownerA,'a'],[ownerB,'b'],[cashier,'cashier']] as const){
      await owner.query(
        "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'QA',now())",
        [id,'g11-preview-'+role+'-'+suffix+'@example.invalid',role]
      );
    }
    for(const [id,who,s] of [[shopA,ownerA,'a'],[shopB,ownerB,'b']] as const){
      await owner.query(
        'INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval \'90 days\')',
        [id,'g11-preview-'+s+suffix,'G11 QA '+s,who]);
      await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
        [id,who]);
    }
    await owner.query(
      "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",
      [shopA,cashier]);
    for(const [id,shop,active,label,phone] of [
      [buyerA,shopA,true,'Repeat A','+8801712345671'],
      [archivedA,shopA,false,'Archived A','+8801712345672'],
      [buyerB,shopB,true,'Foreign B','+8801712345673']
    ] as const){
      await owner.query('INSERT INTO customers(id,shop_id,name,phone,active) VALUES($1,$2,$3,$4,$5)',
        [id,shop,label,phone,active]);
    }
    for(const [id,shop,label,active] of [
      [productA,shopA,'Product A',true],
      [productB,shopB,'Product B',true],
      [inactiveA,shopA,'Inactive A',false]
    ] as const){
      await owner.query(
        'INSERT INTO catalog_products(id,shop_id,name,unit_price_minor,active) VALUES($1,$2,$3,5000,$4)',
        [id,shop,label,active]);
    }
    let sequence=0;
    for(const [shop,who,customer,total] of [
      [shopA,cashier,buyerA,10000],
      [shopA,cashier,buyerA,2500],
      [shopA,cashier,archivedA,5000],
      [shopB,ownerB,buyerB,99999]
    ] as const){
      await owner.query(
        "INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,customer_id) VALUES($1,$2,$3,$4,'POSTED',$5,0,$6)",
        [randomUUID(),shop,++sequence,who,total,customer]
      );
    }
    config.databaseUrl=appUrlQa.toString();
    config.ownerUrl=ownerUrl.toString();
    const [service,module]=await Promise.all([
      import('../src/g11-campaign-preview-service.js'),import('../src/db.js')
    ]);
    db=module;
    const makeDraft=(shop:string,product:string|null,segment:'repeat'|'top'|'oneTime'='repeat')=>
      reviewG11CampaignDraft({
        shopId:shop,kind:'SEASONAL',channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
        segment,windowDays:30,language:'bn',title:'Test safe offer',
        body:'This is only a safe synthetic preview.',
        productId:product,startsAt:'2026-11-12T12:00:00+06:00',
        endsAt:'2026-11-20T12:00:00+06:00',
        estimatedUnitCostMinor:'50',budgetMinor:'5000'
      });
    const draft=makeDraft(shopA,productA);
    const out=await service.getG11ServerCampaignPreview(shopA,ownerA,draft);
    assert.equal(out.source,'RI03_ONLY_NO_VERIFIED_CONSENT');
    assert.equal(out.selectedCount,'1');
    assert.equal(out.eligibleCount,'0');
    assert.equal(out.suppressedCount,'1');
    assert.equal(out.estimatedCostMinor,'0');
    assert.equal(out.sendingEnabled,false);assert.equal(out.activationAllowed,false);
    assert.equal(out.killSwitchEngaged,true);
    assert.ok(!JSON.stringify(out).includes('Repeat A'));
    assert.ok(!JSON.stringify(out).includes('+88017'));
    // Archived buyer is counted in RI03 top cohort but never receives permission.
    const top=await service.getG11ServerCampaignPreview(shopA,ownerA,
      makeDraft(shopA,productA,'top'));
    assert.equal(top.selectedCount,'2');
    assert.equal(top.eligibleCount,'0');assert.equal(top.suppressedCount,'2');
    const foreign=await service.getG11ServerCampaignPreview(shopB,ownerB,
      makeDraft(shopB,productB,'top'));
    assert.equal(foreign.selectedCount,'1');
    const mustReject=async(fn:()=>Promise<unknown>,code:string)=>{
      await assert.rejects(fn(),(e:unknown)=>(
        typeof e==='object'&&e!==null&&'code' in e&&e.code===code
      ));
    };
    await mustReject(
      ()=>service.getG11ServerCampaignPreview(shopA,ownerA,{...draft,kind:'BIRTHDAY'}),
      'G11_BIRTHDAY_EVIDENCE_UNAVAILABLE');
    await mustReject(
      ()=>service.getG11ServerCampaignPreview(shopA,ownerB,draft),
      'G11_OWNER_REQUIRED');
    await mustReject(
      ()=>service.getG11ServerCampaignPreview(shopA,cashier,draft),
      'G11_OWNER_REQUIRED');
    await mustReject(
      ()=>service.getG11ServerCampaignPreview(shopA,ownerA,makeDraft(shopA,productB)),
      'G11_PRODUCT_NOT_AVAILABLE');
    await mustReject(
      ()=>service.getG11ServerCampaignPreview(shopA,ownerA,makeDraft(shopA,inactiveA)),
      'G11_PRODUCT_NOT_AVAILABLE');
    const cross=await module.scopedTx(shopA,tx=>tx.query(
      'SELECT id FROM catalog_products WHERE shop_id=$1',[shopB]),
      {isolation:'REPEATABLE READ',readOnly:true});
    assert.equal(cross.rowCount,0);
    // Source data loss/integrity gap must never be represented as eligible.
    await owner.query(
      "INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,customer_id) VALUES($1,$2,$3,$4,'POSTED',500,0,NULL)",
      [randomUUID(),shopA,++sequence,cashier]);
    await mustReject(
      ()=>service.getG11ServerCampaignPreview(shopA,ownerA,draft),
      'G11_AUDIENCE_INCOMPLETE');
    await owner.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",
      [shopA,ownerA]);
    await mustReject(
      ()=>service.getG11ServerCampaignPreview(shopA,ownerA,draft),
      'G11_OWNER_REQUIRED');
  });
