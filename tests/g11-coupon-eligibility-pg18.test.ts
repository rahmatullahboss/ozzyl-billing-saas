/**
 * Destructive ONLY to an explicitly opted-in disposable 127.0.0.1:55583
 * PG18 database. Never points at production, shared staging or a real tenant.
 * A00 schema + G11 candidate must already be applied to empty disposable DB.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {quoteG11CouponInCheckoutTx} from '../src/g11-coupon-pg-repository.js';
import {readG11CouponScopeTx,configureG11CouponScopeTx} from
  '../src/g11-coupon-eligibility-repository.js';
const ready=process.env.G11_SCOPE_PG18_QA==='YES'&&process.env.NODE_ENV==='test';
const qaPort=process.env.AGENT5_G11_QA_PG_PORT??'55583';
if(!/^[1-9][0-9]{1,4}$/.test(qaPort)||Number(qaPort)>65535)
  throw Error('G11_COUPON_QA_LOOPBACK_PORT_INVALID');
const db='postgresql://ozzyl_owner@127.0.0.1:'+qaPort+'/ozzyl_09l_realhttp_qa';
const code='G11SCOPE'+randomUUID().replaceAll('-','').slice(0,9).toUpperCase();
test('G11 coupon targeting: actual PostgreSQL18 scope, immutable activation and RLS',{
  skip:ready?false:'Explicit disposable G11_SCOPE_PG18_QA=YES NODE_ENV=test not supplied',
  concurrency:false
},async t=>{
  const pg=new Client({connectionString:db,connectionTimeoutMillis:2500});
  await pg.connect();
  const old=process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT;
  process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT='true';
  try{
    const version=(await pg.query('SHOW server_version_num')).rows[0].server_version_num;
    assert.match(String(version),/^18/);
    const scopes=await pg.query(`SELECT count(*)::int AS n FROM pg_class
      WHERE relname IN ('g11_coupon_offer_scopes','g11_coupon_scope_products',
        'g11_coupon_scope_categories') AND relrowsecurity AND relforcerowsecurity`);
    assert.equal(scopes.rows[0].n,3);
    const shops=await pg.query(`SELECT m.shop_id,m.user_id
      FROM memberships m JOIN shops s ON s.id=m.shop_id
      WHERE m.role='OWNER' AND m.active ORDER BY s.name LIMIT 2`);
    assert.equal(shops.rowCount,2);
    const [A,B]=shops.rows;
    const customer=(await pg.query('SELECT id FROM customers WHERE shop_id=$1 LIMIT 1',[A.shop_id])).rows[0];
    assert.ok(customer);
    let category='',product='',otherProduct='',offer='';
    await t.test('shop-scope category/product fixtures created only in QA DB',async()=>{
      const c=await pg.query(`INSERT INTO catalog_categories(shop_id,name)
        VALUES($1,$2) RETURNING id`,[A.shop_id,'G11 Scope QA '+randomUUID()]);
      category=String(c.rows[0].id);
      const a=await pg.query(`INSERT INTO catalog_products(shop_id,name,unit_price_minor,
        active,track_stock,stock_on_hand,category_id)
        VALUES($1,$2,101,TRUE,FALSE,0,$3) RETURNING id`,
        [A.shop_id,'G11 eligibility A '+randomUUID(),category]);
      product=String(a.rows[0].id);
      const b=await pg.query(`INSERT INTO catalog_products(shop_id,name,unit_price_minor,
        active,track_stock,stock_on_hand)
        VALUES($1,$2,999,TRUE,FALSE,0) RETURNING id`,
        [A.shop_id,'G11 eligibility B '+randomUUID()]);
      otherProduct=String(b.rows[0].id);
    });
    await t.test('draft, season and explicit category+product eligibility saved',async()=>{
      const row=await pg.query(`INSERT INTO g11_coupon_offers
        (shop_id,code,created_by,discount_mode,discount_value,
         minimum_subtotal_minor,starts_at,ends_at,campaign_use_limit,
         customer_use_limit,stacking_policy)
        VALUES($1,$2,$3,'PERCENT_BPS',2500,0,
          transaction_timestamp()-interval '2 days',
          transaction_timestamp()+interval '2 days',10,1,'EXCLUSIVE')
        RETURNING id`,[A.shop_id,code,A.user_id]);
      offer=String(row.rows[0].id);
      const begin=new Date(Date.now()-3600000).toISOString();
      const end=new Date(Date.now()+3600000).toISOString();
      const configured=await configureG11CouponScopeTx(pg,A.shop_id,offer,{
        mode:'PRODUCT_OR_CATEGORY',productIds:[product],categoryIds:[category],
        seasonCode:'EID_QA',seasonStartsAt:begin,seasonEndsAt:end
      });
      assert.equal(configured.mode,'PRODUCT_OR_CATEGORY');
      assert.deepEqual(configured.productIds,[product]);
      assert.deepEqual(configured.categoryIds,[category]);
      assert.equal((await readG11CouponScopeTx(pg,A.shop_id,offer)).seasonCode,'EID_QA');
    });
    await t.test('coupon quote recomputes only eligible 101 poisha (25% = 25)',async()=>{
      const actor={shopId:A.shop_id,userId:A.user_id,role:'OWNER' as const};
      const input={customerId:customer.id,code,
        authoritativeSubtotalMinor:'1100',
        authoritativeEligibleSubtotalMinor:'1100',existingManualDiscountMinor:'0'};
      await assert.rejects(()=>quoteG11CouponInCheckoutTx(pg,actor,input),
        e=>(e as {code?:string}).code==='G11_COUPON_NOT_AVAILABLE');
      // Activate the coupon once, as only DRAFT offers can be quoted for posting.
      await pg.query(`UPDATE g11_coupon_offers SET active=TRUE
        WHERE shop_id=$1 AND id=$2`,[A.shop_id,offer]);
      await assert.rejects(()=>quoteG11CouponInCheckoutTx(pg,actor,input),
        e=>(e as {code?:string}).code==='G11_COUPON_SCOPED_LINES_REQUIRED');
      const quote=await quoteG11CouponInCheckoutTx(pg,actor,{
        ...input,authoritativeLines:[
          {productId:product,lineTotalMinor:'101'},
          {productId:otherProduct,lineTotalMinor:'999'}
        ]});
      assert.equal(quote.quote.eligible,true);
      assert.equal(quote.quote.discountMinor,'25');
      assert.equal(quote.quote.subtotalAfterCouponMinor,'1075');
    });
    async function scopedInvoiceProof(discount:number,expectedFailure:boolean){
      await pg.query('BEGIN');
      try{
        const sequence=await pg.query(`INSERT INTO invoice_sequences(shop_id,last_number)
          VALUES($1,1) ON CONFLICT(shop_id)
          DO UPDATE SET last_number=invoice_sequences.last_number+1
          RETURNING last_number`,[A.shop_id]);
        const net=1100-discount;
        const invoice=await pg.query(`INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,
          total_minor,paid_minor,discount_minor,discount_mode,discount_rate_bps,
          customer_id,customer_name,customer_phone)
          VALUES($1,$2,$3,$4,$4,$5,'FIXED',0,$6,'G11 QA','01700000000')
          RETURNING id`,[A.shop_id,sequence.rows[0].last_number,A.user_id,net,
          discount,customer.id]);
        for(const [i,line] of [{id:product,amount:101},{id:otherProduct,amount:999}].entries()){
          await pg.query(`INSERT INTO invoice_lines
            (shop_id,invoice_id,line_no,description,quantity,unit_price_minor,
             total_minor,product_id,unit_code) VALUES($1,$2,$3,$4,1,$5,$5,$6,'PCS')`,
            [A.shop_id,invoice.rows[0].id,i+1,'G11 scope QA line',line.amount,line.id]);
        }
        await pg.query(`INSERT INTO g11_coupon_redemptions
          (shop_id,offer_id,customer_id,invoice_id,actor_user_id,idem_key,
           request_fingerprint,discount_minor)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [A.shop_id,offer,customer.id,invoice.rows[0].id,A.user_id,
          'G11SCOPED'+randomUUID().replaceAll('-',''), 'a'.repeat(64),discount]);
        if(expectedFailure)
          await assert.rejects(()=>pg.query(
            'SET CONSTRAINTS g11_coupon_scoped_redemption_parity IMMEDIATE'),
            /G11_COUPON_ELIGIBLE_DISCOUNT_MISMATCH/);
        else
          await pg.query('SET CONSTRAINTS g11_coupon_scoped_redemption_parity IMMEDIATE');
      }finally{await pg.query('ROLLBACK');}
    }
    await t.test('deferred DB proof rejects caller-wide discount even with misleading invoice',async()=>{
      await scopedInvoiceProof(275,true);
    });
    await t.test('deferred DB proof accepts exact eligible-only 25 poisha evidence',async()=>{
      await scopedInvoiceProof(25,false);
    });
    await t.test('after activation scope cannot be deleted or expanded',async()=>{
      await assert.rejects(()=>pg.query(`DELETE FROM g11_coupon_offer_scopes
        WHERE shop_id=$1 AND offer_id=$2`,[A.shop_id,offer]),/G11_COUPON_SCOPE_FROZEN/);
      await assert.rejects(()=>pg.query(`INSERT INTO g11_coupon_scope_products
        (shop_id,offer_id,product_id) VALUES($1,$2,$3)`,[A.shop_id,offer,otherProduct]),
        /G11_COUPON_SCOPE_FROZEN/);
    });
    await t.test('generic app cannot inspect coupons; privileged group FORCE RLS',async()=>{
      await pg.query('BEGIN');
      try{
        await pg.query('SET LOCAL ROLE ozzyl_app');
        await pg.query('SELECT set_config(\'app.shop_id\',$1,true)',[B.shop_id]);
        await assert.rejects(()=>pg.query('SELECT * FROM g11_coupon_offer_scopes'),
          /permission denied/);
      }finally{await pg.query('ROLLBACK');}
      await pg.query('BEGIN');
      try{
        await pg.query('SET LOCAL ROLE ozzyl_coupon_writer');
        await pg.query('SELECT set_config(\'app.shop_id\',$1,true)',[B.shop_id]);
        const foreign=await pg.query('SELECT count(*)::int AS n FROM g11_coupon_offer_scopes');
        assert.equal(foreign.rows[0].n,0);
      }finally{await pg.query('ROLLBACK');}
    });
    await t.test('cross-shop product cannot be enrolled into another shop offer',async()=>{
      const foreign=await pg.query(`INSERT INTO catalog_products(shop_id,name,unit_price_minor,
        active,track_stock,stock_on_hand)
        VALUES($1,$2,123,TRUE,FALSE,0) RETURNING id`,
        [B.shop_id,'G11 foreign scope QA '+randomUUID()]);
      await assert.rejects(()=>pg.query(`INSERT INTO g11_coupon_scope_products
        (shop_id,offer_id,product_id) VALUES($1,$2,$3)`,
        [A.shop_id,offer,foreign.rows[0].id]));
    });
  }finally{
    await pg.end();
    if(old===undefined)delete process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT;
    else process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT=old;
  }
});
