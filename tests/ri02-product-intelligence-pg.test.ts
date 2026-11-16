import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';

test('RI02 PostgreSQL 18: two-shop RLS, Owner/Cashier, delivery, return, void, pagination',
  {timeout:120000},async t=>{
    const {config}=await import('../src/config.js');
    const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
    if(config.production||ownerUrl.hostname!=='127.0.0.1'||appUrl.hostname!=='127.0.0.1'||
       ownerUrl.port!=='55492'||appUrl.port!=='55492'||
       ownerUrl.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app'){
      t.skip('Requires approved isolated 127.0.0.1:55492 PG18 QA endpoint');return;
    }
    const name='ozzyl_ri02_qa_'+randomUUID().replaceAll('-','').slice(0,14);
    const adminUrl=new URL(ownerUrl);adminUrl.pathname='/postgres';
    const qaOwnerUrl=new URL(ownerUrl);qaOwnerUrl.pathname='/'+name;
    const qaAppUrl=new URL(appUrl);qaAppUrl.pathname='/'+name;
    const admin=new pg.Client({connectionString:adminUrl.toString()});
    let owner:pg.Client|undefined,app:ReturnType<typeof Fastify>|undefined;
    let db:typeof import('../src/db.js')|undefined,created=false,adminConnected=false;
    const beforeDb=config.databaseUrl,beforeOwner=config.ownerUrl;
    t.after(async()=>{
      await app?.close().catch(()=>undefined);
      await db?.pool.end().catch(()=>undefined);
      await owner?.end().catch(()=>undefined);
      if(created&&adminConnected)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
      if(adminConnected)await admin.end();
      config.databaseUrl=beforeDb;config.ownerUrl=beforeOwner;
    });
    await admin.connect();adminConnected=true;
    const role=await admin.query(
      "SELECT rolbypassrls,rolsuper FROM pg_roles WHERE rolname='ozzyl_app'");
    assert.deepEqual([role.rows[0]?.rolbypassrls,role.rows[0]?.rolsuper],[false,false]);
    await admin.query('CREATE DATABASE "'+name+'"');created=true;
    owner=new pg.Client({connectionString:qaOwnerUrl.toString()});
    await owner.connect();
    const {MIGRATION_FILES}=await import('../src/migration-manifest.js');
    for(const file of MIGRATION_FILES){
      await owner.query(await readFile(new URL('../sql/'+file,import.meta.url),'utf8'));
    }
    const [shopA,shopB,ownerA,ownerB,cashierA,productA,productNoSale,productOther]=
      Array.from({length:8},()=>randomUUID());
    const tag=randomUUID().slice(0,8),sessions=new Map<string,string>();
    for(const [id,key] of [[ownerA,'owner'],[ownerB,'other'],[cashierA,'cashier']] as const){
      const token=randomUUID()+randomUUID();
      sessions.set(key,'ozzyl_session='+token);
      await owner.query(
        'INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',
        [id,'ri02-'+key+'-'+tag+'@example.invalid',key,'synthetic']);
      await owner.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'1 day\')',
        [createHash('sha256').update(token).digest('hex'),id]);
    }
    for(const [shop,person,key] of [[shopA,ownerA,'a'],[shopB,ownerB,'b']] as const){
      await owner.query(
        'INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval \'365 days\')',
        [shop,'ri02-'+key+'-'+tag,'RI02 synthetic',person]);
      await owner.query('INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,\'OWNER\')',
        [shop,person]);
    }
    await owner.query('INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,\'CASHIER\')',
      [shopA,cashierA]);
    for(const [id,shop,name,sku,stock,reserved] of [
      [productA,shopA,'RI02 tracked product','A-P',10,3],
      [productNoSale,shopA,'RI02 unsold product','A-U',6,0],
      [productOther,shopB,'Other shop secret','B-SECRET',99,0]
    ] as const){
      await owner.query(
        'INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces,created_at) '+
        'VALUES($1,$2,$3,$4,100,true,true,$5,$6,now()-interval \'50 days\')',
        [id,shop,name,sku,stock,reserved]);
    }
    let sequence=0;
    const invoice=async(shop:string,cashier:string,status:'POSTED'|'VOIDED'|'REFUNDED',
      quantity:string,product:string,tracked=false,delivered='0')=>{
      const id=randomUUID(),line=randomUUID();
      await owner!.query(
        'INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,tracked_order,customer_name,customer_phone,handover_method,delivery_stage,created_at) '+
        'VALUES($1,$2,$3,$4,$5,100,0,$6,$7,$8,$9,$10,now()-interval \'1 day\')',
        [id,shop,++sequence,cashier,status,tracked,tracked?'Synthetic Buyer':null,
          tracked?'01712345678':null,tracked?'PICKUP_LATER':null,tracked?'PARTIAL':'FULFILLED']);
      await owner!.query(
        'INSERT INTO invoice_lines(id,shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,unit_code,delivered_quantity,reserved_pieces) '+
        'VALUES($1,$2,$3,1,\'Synthetic line\',$4,100,100,$5,\'PCS\',$6,$7)',
        [line,shop,id,quantity,product,delivered,tracked?3:0]);
      return {id,line};
    };
    const tracked=await invoice(shopA,cashierA,'POSTED','5',productA,true,'2');
    const immediate=await invoice(shopA,cashierA,'POSTED','2',productA,false);
    await invoice(shopA,cashierA,'VOIDED','99',productA,false);
    await invoice(shopA,cashierA,'REFUNDED','98',productA,false);
    await invoice(shopB,ownerB,'POSTED','99',productOther,false);
    const ret=randomUUID();
    await owner.query(
      'INSERT INTO invoice_order_partial_returns(id,shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) '+
      'VALUES($1,$2,$3,$4,100,0,\'Test return evidence\')',
      [ret,shopA,tracked.id,ownerA]);
    await owner.query(
      'INSERT INTO invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,'+
      'quantity,unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable) '+
      'VALUES($1,$2,$3,$4,1,0,1,0,0,100,true,false)',
      [shopA,ret,tracked.id,tracked.line]);
    // Real physical evidence: delayed handover, immediate sale and an
    // inspected partial return. Invoice issuance alone is NOT demand.
    for(const [line,kind,delta,before,after,partial] of [
      [tracked.line,'SALE',-2,10,8,null],
      [immediate.line,'SALE',-2,8,6,null],
      [tracked.line,'RETURN',1,6,7,ret]
    ] as const){
      await owner.query(`INSERT INTO stock_movements
        (shop_id,product_id,actor_user_id,kind,delta_pieces,
         before_pieces,after_pieces,reason,invoice_line_id,order_partial_return_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,'RI02 actual physical stock event',$8,$9)`,
        [shopA,productA,cashierA,kind,delta,before,after,line,partial]);
    }
    config.databaseUrl=qaAppUrl.toString();config.ownerUrl=qaOwnerUrl.toString();
    const [{registerProductIntelligenceRoutes},database]=await Promise.all([
      import('../src/retail/product-intelligence-routes.js'),import('../src/db.js')
    ]);
    db=database;
    app=Fastify({logger:false});
    await app.register(cookie);
    registerProductIntelligenceRoutes(app);
    await app.ready();
    const path=(shop:string,query='')=>'/api/shops/'+shop+'/retail/product-intelligence'+query;
    const get=async(shop:string,key:string,query='')=>app!.inject({method:'GET',
      url:path(shop,query),headers:sessions.has(key)?{cookie:sessions.get(key)!}:{}});
    assert.equal((await get(shopA,'anonymous')).statusCode,401);
    assert.equal((await get(shopA,'cashier')).statusCode,403);
    assert.equal((await get(shopB,'owner')).statusCode,403);
    const ok=await get(shopA,'owner');
    assert.equal(ok.statusCode,200,ok.body);
    const body=ok.json();
    assert.equal(body.total,2);
    assert.equal(body.scope,'ACTIVE_TRACKED_ONLY');
    assert.equal(body.products.find((x:{productId:string})=>x.productId===productA)?.netSoldBase,'3',
      'tracked 2 delivered - 1 physical return + 2 immediate, excluding 99 void and 98 refund');
    const unsold=body.products.find((x:{productId:string})=>x.productId===productNoSale);
    assert.equal(unsold.classification,'UNSOLD');
    assert.equal(unsold.daysOfCover,null);
    const pageOne=await get(shopA,'owner','?pageSize=1&page=1');
    const pageTwo=await get(shopA,'owner','?pageSize=1&page=2');
    assert.equal(pageOne.json().total,2);
    assert.equal(pageTwo.json().total,2);
    assert.notEqual(pageOne.json().products[0].productId,pageTwo.json().products[0].productId);
    const filtered=await get(shopA,'owner','?view=UNSOLD');
    assert.equal(filtered.statusCode,200,filtered.body);
    assert.equal(filtered.json().total,1);
    const invalid=await get(shopA,'owner','?windowDays=7');
    assert.equal(invalid.statusCode,422);
    await owner.query('UPDATE invoice_lines SET delivered_quantity=3 WHERE shop_id=$1 AND id=$2',
      [shopA,tracked.line]);
    const mismatched=await get(shopA,'owner','?view=UNKNOWN');
    assert.equal(mismatched.statusCode,200,mismatched.body);
    assert.equal(mismatched.json().products[0].productId,productA);
    assert.equal(mismatched.json().products[0].reorder,null,
      'Partial physical sale evidence cannot trigger suggested reorder');
    await owner.query('UPDATE invoice_lines SET delivered_quantity=2 WHERE shop_id=$1 AND id=$2',
      [shopA,tracked.line]);
    await owner.query(`UPDATE catalog_products SET created_at=now()-interval '120 days'
      WHERE shop_id=$1 AND id=$2`,[shopA,productNoSale]);
    const dead=await get(shopA,'owner','?windowDays=90&view=DEAD_STOCK');
    assert.equal(dead.statusCode,200,dead.body);
    assert.equal(dead.json().total,1);
    assert.equal(dead.json().products[0].classification,'DEAD_STOCK');
    const missing=await invoice(shopA,cashierA,'POSTED','1',productNoSale,false);
    assert.ok(missing.line);
    const gap=await get(shopA,'owner','?windowDays=90&view=UNKNOWN');
    assert.equal(gap.statusCode,200,gap.body);
    assert.equal(gap.json().products.some((x:{productId:string})=>x.productId===productNoSale),true,
      'Legacy physical sale missing despite posted invoice must be UNKNOWN');
    const massProduct=randomUUID();
    await owner.query(`INSERT INTO catalog_products
      (id,shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code,created_at)
      VALUES($1,$2,'RI02 measured sale','MASS-UNIT-TEST',100,true,true,1000,'KG',
        now()-interval '90 days')`,[massProduct,shopA]);
    const massInvoice=await invoice(shopA,cashierA,'POSTED','0.250',massProduct,false);
    await owner.query('UPDATE invoice_lines SET unit_code=\'KG\' WHERE shop_id=$1 AND id=$2',
      [shopA,massInvoice.line]);
    await owner.query(`INSERT INTO stock_movements
      (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,
        reason,invoice_line_id)
      VALUES($1,$2,$3,'SALE',-250,1000,750,'Actual 250 gram measured stock exit',$4)`,
      [shopA,massProduct,cashierA,massInvoice.line]);
    const massReport=await get(shopA,'owner','?search=MASS-UNIT-TEST');
    assert.equal(massReport.statusCode,200,massReport.body);
    assert.equal(massReport.json().total,1);
    assert.equal(massReport.json().products[0].netSoldBase,'250');
    assert.equal(massReport.json().products[0].netSoldQuantity,'0.25',
      'Physical 250 grams must display exactly as 0.25 KG without float drift');
    assert.equal(massReport.json().products[0].classification,'SLOW');
    const other=await get(shopB,'other');
    assert.equal(other.statusCode,200,other.body);
    assert.equal(other.json().total,1);
    // Direct RLS defense-in-depth: A scoped transaction cannot see B's product
    const cross=await database.scopedTx(shopA,async tx=>tx.query(
      'SELECT id FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopB,productOther]),
      {isolation:'REPEATABLE READ',readOnly:true});
    assert.equal(cross.rowCount,0);
  });
