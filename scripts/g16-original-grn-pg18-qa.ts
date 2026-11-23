/**
 * STOCK-P0 G16 original supplier GRN acceptance.
 * Disposable PostgreSQL 18 fixture ONLY, after scripts/g16-pg18-runtime-qa.ts
 * has migrated and staged the synthetic g16qa database on localhost:55580.
 * Refuses ANY supplied production database URL.
 */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg,{type PoolClient} from 'pg';

if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||
   process.env.DATABASE_OWNER_URL||process.env.G16_DATABASE_URL)
  throw new Error('STOCK_P0_REFUSE_EXISTING_DATABASE');
const port=process.env.G16_QA_PORT??'55580';
if(!/^\d{4,5}$/.test(port)||Number(port)<1024||Number(port)>65535)
  throw Error('STOCK_P0_INVALID_QA_PORT');
const target='127.0.0.1:'+port+'/g16qa';
process.env.DATABASE_OWNER_URL='postgres://postgres@'+target;
process.env.DATABASE_URL='postgres://ozzyl_app@'+target;
process.env.DATABASE_APP_PASSWORD='qa';
process.env.NODE_ENV='test';
const admin=new pg.Pool({connectionString:'postgres://postgres@'+target,max:5});
const app=new pg.Pool({connectionString:'postgres://ozzyl_app@'+target,max:5});
process.env.OZZYL_G16_RUNTIME_ENABLED='true';
const {resolveG16ReceivingTx,postG16CanonicalReceiptLineTx}=
  await import('../src/branch/g16-receiving.js');
const key=(text:string)=>(e:unknown)=>e instanceof Error&&e.message.includes(text);
let count=0;
const pass=async(name:string,fn:()=>Promise<void>)=>{await fn();console.log('STOCK-P0 GRN PG18 PASS',++count,name);};
async function scoped<T>(pool:pg.Pool,shop:string,fn:(tx:PoolClient)=>Promise<T>):Promise<T>{
  const tx=await pool.connect();
  try{
    await tx.query('BEGIN');
    await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    const v=await fn(tx);
    await tx.query('COMMIT');
    return v;
  }catch(e){await tx.query('ROLLBACK').catch(()=>undefined);throw e;
  }finally{tx.release();}
}
let shop='',owner='',product='',location='',order='',purchaseLine='',supplier='';
let originalBalance=0,originalEvents=0;
async function receiptTx(receivedBase:number,session:string,sourceLocation:string,
  options:{beforeOverride?:number;forceRollback?:boolean;returnLine?:boolean}={}){
  return scoped(app,shop,async tx=>{
    const ctx=await resolveG16ReceivingTx(tx,shop,sourceLocation);
    assert.ok(ctx);
    const current=(await tx.query<{stock_on_hand:string}>(
      'SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$2',
      [shop,product])).rows[0];
    const before=options.beforeOverride??Number(current.stock_on_hand);
    const head=(await tx.query<{id:string}>(`
      INSERT INTO purchase_receipts(shop_id,order_id,received_by,reference,total_minor)
      VALUES($1,$2,$3,'Stock P0 synthetic GRN',100) RETURNING id`,
      [shop,order,owner])).rows[0].id;
    const line=(await tx.query<{id:string}>(`
      INSERT INTO purchase_receipt_lines(shop_id,receipt_id,order_id,
        purchase_order_line_id,product_id,received_pack_quantity,received_base_units,
        received_cost_minor,stock_before,stock_after)
      VALUES($1,$2,$3,$4,$5,$6::numeric,$7::bigint,100,$8::bigint,$9::bigint) RETURNING id`,
      [shop,head,order,purchaseLine,product,String(receivedBase),receivedBase,before,before+receivedBase])).rows[0].id;
    await postG16CanonicalReceiptLineTx(tx,shop,{id:owner,role:'OWNER'},session,ctx,line);
    if(options.forceRollback)throw Error('STOCK_P0_INTENTIONAL_ROLLBACK');
    return {line,head};
  });
}
async function balances(){
  const r=await scoped(admin,shop,async tx=>tx.query(`
    SELECT (SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$2) AS global,
      (SELECT COALESCE(SUM(physical_base),0)::int FROM location_stock
       WHERE shop_id=$1 AND product_id=$2) AS physical,
      (SELECT physical_base::int FROM location_stock
       WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) AS source,
      (SELECT COUNT(*)::int FROM location_stock_events
       WHERE shop_id=$1 AND product_id=$2 AND source_kind='GRN') AS events,
      (SELECT COUNT(*)::int FROM stock_movements
       WHERE shop_id=$1 AND product_id=$2 AND kind='PURCHASE') AS movements`,
    [shop,product,location]));
  return r.rows[0] as {global:number;physical:number;source:number;events:number;movements:number};
}
try{
  const db=await admin.query('SELECT current_database() AS name,version() AS version');
  assert.equal(db.rows[0].name,'g16qa');
  assert.match(db.rows[0].version,/PostgreSQL 18/);
  const ownerRows=await admin.query(`
    SELECT a.shop_id,s.owner_user_id FROM g16_shop_authority a
      JOIN shops s ON s.id=a.shop_id WHERE a.mode='ACTIVE' LIMIT 1`);
  assert.equal(ownerRows.rowCount,1,'Only existing synthetic fixture is supported');
  shop=ownerRows.rows[0].shop_id;
  owner=ownerRows.rows[0].owner_user_id;
  const source=await admin.query(`
    SELECT id FROM inventory_locations WHERE shop_id=$1 AND kind='SALEABLE'
    ORDER BY code LIMIT 1`,[shop]);
  assert.ok(source.rowCount);
  location=source.rows[0].id;

  await pass('stage original order and GRN candidates on disposable PG18 only',async()=>{
    // The negative tracked-order assertion below requires the original
    // order stock writer. A bare G16 runtime fixture does not install it.
    // These are QA proposals, never registered as production migrations.
    const orderSql=await readFile(new URL('../sql/candidates/g16_tracked_order_UNNUMBERED.sql',
      import.meta.url),'utf8');
    const sql=await readFile(new URL('../sql/candidates/g16_original_grn_UNNUMBERED.sql',
      import.meta.url),'utf8');
    await scoped(admin,shop,async tx=>{
      await tx.query(orderSql);
      await tx.query(sql);
    });
    const perm=await admin.query(`SELECT
      has_table_privilege('ozzyl_app','location_stock','UPDATE') AS app_update,
      has_function_privilege('ozzyl_app',
        'public.g16_post_canonical_grn(uuid,uuid,uuid,uuid,text,text,bigint)',
        'EXECUTE') AS app_execute`);
    assert.deepEqual(perm.rows[0],{app_update:false,app_execute:true});
  });
  product=randomUUID();
  await scoped(admin,shop,async tx=>{
    await tx.query(`INSERT INTO catalog_products(
      shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces)
      VALUES($1,$2,$3,100,true,true,0,0)`,
      [shop,product,'Stock P0 GRN PCS '+product.slice(0,8)]);
    await tx.query(`INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base)
      VALUES($1,$2,$3,0,0)`,[shop,location,product]);
    supplier=(await tx.query<{id:string}>(`INSERT INTO retail_suppliers
      (shop_id,name,created_by) VALUES($1,$2,$3) RETURNING id`,
      [shop,'G16 Stock P0 Supplier '+product.slice(0,5),owner])).rows[0].id;
    order=(await tx.query<{id:string}>(`INSERT INTO purchase_orders(shop_id,supplier_id,
      status,total_minor,created_by,confirmed_by,confirmed_at)
      VALUES($1,$2,'ORDERED',10000,$3,$3,now()) RETURNING id`,
      [shop,supplier,owner])).rows[0].id;
    purchaseLine=(await tx.query<{id:string}>(`INSERT INTO purchase_order_lines(
      shop_id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,
      package_label,base_units_per_pack,pack_quantity,ordered_base_units,
      unit_cost_minor,line_total_minor)
      VALUES($1,$2,$3,1,'Stock P0 GRN PCS','PCS','Piece',1,100,100,100,10000)
      RETURNING id`,[shop,order,product])).rows[0].id;
  });
  const session='fixture-'+owner;
  await pass('off flag and missing receiving location fail without mutation',async()=>{
    const prev=process.env.OZZYL_G16_RUNTIME_ENABLED;
    try{
      process.env.OZZYL_G16_RUNTIME_ENABLED='false';
      await assert.rejects(scoped(app,shop,tx=>resolveG16ReceivingTx(tx,shop,location)),
        key('G16_LOCATION_RUNTIME_DISABLED'));
    }finally{process.env.OZZYL_G16_RUNTIME_ENABLED=prev;}
    await assert.rejects(scoped(app,shop,tx=>resolveG16ReceivingTx(tx,shop,undefined)),
      key('G16_RECEIVING_LOCATION_REQUIRED'));
    const r=await balances();assert.deepEqual(r,{global:0,physical:0,source:0,events:0,movements:0});
  });
  await pass('original accepted GRN posts global stock + location + immutable event once',async()=>{
    const {line}=await receiptTx(6,session,location);
    const r=await balances();
    assert.deepEqual(r,{global:6,physical:6,source:6,events:1,movements:1});
    const provenance=await scoped(admin,shop,tx=>tx.query(`
      SELECT sm.location_id,sm.delta_pieces::text AS delta,
        e.source_id,e.delta_physical_base::text AS location_delta
      FROM stock_movements sm JOIN location_stock_events e
        ON e.shop_id=sm.shop_id AND e.source_id=sm.purchase_receipt_line_id
       AND e.source_kind='GRN'
      WHERE sm.shop_id=$1 AND sm.purchase_receipt_line_id=$2`,[shop,line]));
    assert.equal(provenance.rowCount,1);
    assert.deepEqual([provenance.rows[0].location_id,provenance.rows[0].delta,
      provenance.rows[0].source_id,provenance.rows[0].location_delta],
      [location,'6',line,'6']);
    originalBalance=r.global;originalEvents=r.events;
    await assert.rejects(scoped(app,shop,async tx=>{
      const ctx=await resolveG16ReceivingTx(tx,shop,location);
      await postG16CanonicalReceiptLineTx(tx,shop,{id:owner,role:'OWNER'},
        session,ctx!,line);
    }),key('G16_GRN_ORIGINAL_SOURCE_UNPROVEN'));
    assert.equal((await balances()).events,originalEvents);
  });
  await pass('invalid/revoked session denies GRN and rolls back parent receipt and line',async()=>{
    await assert.rejects(receiptTx(1,'invalid-session-hash-000',location),
      key('G16_SESSION_REVOKED') /* restricted role must not commit */);
    assert.deepEqual(await balances(),{global:6,physical:6,source:6,events:1,movements:1});
  });
  await pass('cross-shop or missing opening location cannot receive stock',async()=>{
    const other=(await admin.query(`SELECT l.id FROM inventory_locations l
      WHERE l.shop_id<>$1 LIMIT 1`,[shop])).rows[0];
    if(other)await assert.rejects(receiptTx(1,session,other.id),key('G16_GRN_LOCATION_NOT_ACTIVE'));
    const missing=randomUUID();
    await assert.rejects(receiptTx(1,session,missing),key('G16_GRN_LOCATION_NOT_ACTIVE'));
    assert.equal((await balances()).global,6);
  });
  await pass('stock event, original GRN and stock mutation roll back together',async()=>{
    await assert.rejects(receiptTx(2,session,location,{forceRollback:true}),
      key('STOCK_P0_INTENTIONAL_ROLLBACK'));
    assert.deepEqual(await balances(),{global:6,physical:6,source:6,events:1,movements:1});
  });
  await pass('unproven location conservation cannot mint new original purchase stock',async()=>{
    await scoped(admin,shop,tx=>tx.query(`UPDATE location_stock SET physical_base=physical_base-1
      WHERE shop_id=$1 AND location_id=$2 AND product_id=$3`,[shop,location,product]));
    try{
      await assert.rejects(receiptTx(1,session,location),key('G16_GRN_OPENING_OR_RESERVATION_UNPROVEN'));
      assert.equal((await balances()).global,6);
    }finally{
      await scoped(admin,shop,tx=>tx.query(`UPDATE location_stock
        SET physical_base=physical_base+1 WHERE shop_id=$1 AND location_id=$2 AND product_id=$3`,
        [shop,location,product]));
    }
  });
  await pass('unconfirmed original supplier purchase cannot mint location stock',async()=>{
    await scoped(admin,shop,tx=>tx.query(`
      UPDATE purchase_orders SET status='DRAFT',
        confirmed_by=NULL,confirmed_at=NULL
      WHERE shop_id=$1 AND id=$2`,[shop,order]));
    try{
      await assert.rejects(receiptTx(1,session,location),
        key('G16_GRN_ORIGINAL_SOURCE_UNPROVEN'));
      assert.deepEqual(await balances(),
        {global:6,physical:6,source:6,events:1,movements:1});
    }finally{
      await scoped(admin,shop,tx=>tx.query(`
        UPDATE purchase_orders SET status='ORDERED',
          confirmed_by=$3,confirmed_at=now()
        WHERE shop_id=$1 AND id=$2`,[shop,order,owner]));
    }
  });
  await pass('two concurrent original receipts with stale global balance cannot double post',async()=>{
    const outcomes=await Promise.allSettled([
      receiptTx(3,session,location,{beforeOverride:6}),
      receiptTx(3,session,location,{beforeOverride:6})
    ]);
    assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(outcomes.filter(x=>x.status==='rejected').length,1);
    const r=await balances();
    assert.deepEqual(r,{global:9,physical:9,source:9,events:2,movements:2});
  });
  await pass('authenticated Fastify purchase HTTP: GRN, idempotent replay, owner and location gates',async()=>{
    const token=randomUUID()+randomUUID();
    await scoped(admin,shop,async tx=>{
      await tx.query('UPDATE users SET email_verified_at=now() WHERE id=$1',[owner]);
      await tx.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
        VALUES($1,$2,now()+interval '1 day')`,
        [createHash('sha256').update(token).digest('hex'),owner]);
    });
    const {buildApp}=await import('../src/app.js');
    const fastify=await buildApp();
    try{
      await fastify.ready();
      const body={
        reference:'Stock P0 synthetic HTTP GRN',
        destinationLocationId:location,
        lines:[{purchaseOrderLineId:purchaseLine,receivePacks:'2'}]
      };
      const idem=randomUUID().replaceAll('-','');
      const post=(payload:object,key:string,session=token)=>fastify.inject({
        method:'POST',url:'/api/shops/'+shop+'/purchases/'+order+'/receipts',
        headers:{cookie:'ozzyl_session='+session,'x-ozzyl-client':'1',
          'idempotency-key':key},payload
      });
      const original=await post(body,idem);
      assert.equal(original.statusCode,201,'Original purchase HTTP must succeed: '+original.body);
      const id=original.json().receiptId;
      assert.ok(id);
      const replay=await post(body,idem);
      assert.equal(replay.statusCode,200,'G16 GRN replay: '+replay.body);
      assert.equal(replay.json().receiptId,id);
      const changed=await post({...body,destinationLocationId:randomUUID()},idem);
      assert.equal(changed.statusCode,409,'GRN same-key changed location must reject');
      const missing=await post({...body,destinationLocationId:undefined},
        randomUUID().replaceAll('-',''));
      assert.equal(missing.statusCode,422,'ACTIVE GRN missing location must fail: '+missing.body);
      const anonymous=await post(body,randomUUID().replaceAll('-',''),'no-session');
      assert.equal(anonymous.statusCode,401,'Unauthenticated GRN must reject');
      assert.deepEqual(await balances(),
        {global:11,physical:11,source:11,events:3,movements:3});
      const persisted=await scoped(admin,shop,tx=>tx.query(`
        SELECT p.id,pr.id AS receipt_id,rl.id AS receipt_line_id,
          sm.location_id,sm.delta_pieces::text AS qty
        FROM purchase_payables p JOIN purchase_receipts pr
          ON pr.shop_id=p.shop_id AND pr.id=p.receipt_id
        JOIN purchase_receipt_lines rl
          ON rl.shop_id=pr.shop_id AND rl.receipt_id=pr.id
        JOIN stock_movements sm
          ON sm.shop_id=rl.shop_id AND sm.purchase_receipt_line_id=rl.id
        WHERE pr.shop_id=$1 AND pr.id=$2`,[shop,id]));
      assert.equal(persisted.rowCount,1,'Original AP and PURCHASE movement persist together');
      assert.equal(persisted.rows[0].location_id,location);
      assert.equal(persisted.rows[0].qty,'2');
      const blockedOrder=await fastify.inject({
        method:'POST',url:'/api/shops/'+shop+'/orders',
        headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1',
          'idempotency-key':randomUUID().replaceAll('-','')},
        payload:{customer:{name:'Stock P0 Guard',phone:'01712345678'},
          lines:[{description:'Stock P0 Guard',quantity:'1',
            unitPriceMinor:100,requiresDelivery:true}],
          handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-11-20',
          initialPayments:[]}
      });
      assert.equal(blockedOrder.statusCode,422,
        'ACTIVE tracked order must reject missing explicit source location: '+blockedOrder.body);
      assert.equal(blockedOrder.json().error?.code??blockedOrder.json().code,
        'G16_ORDER_LOCATION_REQUIRED');
      const {assertG16OriginalStockFlowSupportedTx}=
        await import('../src/branch/g16-stock-compatibility.js');
      await assert.rejects(scoped(app,shop,tx=>
        assertG16OriginalStockFlowSupportedTx(tx,shop,'STOCK_CYCLE_COUNT')),
        (e:unknown)=>(e as {code?:string}).code==='G16_LOCATION_CYCLE_COUNT_REQUIRED');
      const supplierReturn=await fastify.inject({
        method:'POST',url:'/api/shops/'+shop+'/purchase-payables/'+
          persisted.rows[0].id+'/returns',
        headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1',
          'idempotency-key':randomUUID().replaceAll('-','')},
        payload:{purchaseReceiptLineId:persisted.rows[0].receipt_line_id,
          returnBaseUnits:'1',reason:'G16 origin permission safety test',
          reference:'Synthetic guard'}
      });
      assert.equal(supplierReturn.statusCode,409,
        'ACTIVE supplier return must preserve location custody: '+supplierReturn.body);
      assert.deepEqual(await balances(),
        {global:11,physical:11,source:11,events:3,movements:3});
    }finally{await fastify.close();}
  });
  await pass('legacy shop remains unaffected when G16 runtime is OFF',async()=>{
    const otherShop=await admin.query(`SELECT id FROM shops WHERE id<>$1 LIMIT 1`,[shop]);
    assert.ok(otherShop.rowCount);
    process.env.OZZYL_G16_RUNTIME_ENABLED='false';
    const candidate=await scoped(app,otherShop.rows[0].id,tx=>
      resolveG16ReceivingTx(tx,otherShop.rows[0].id,undefined));
    assert.equal(candidate,null);
  });
  console.log('STOCK-P0 GRN PG18: '+count+'/'+count+' PASS');
}catch(error){
  console.error('STOCK-P0 GRN PG18 FAILED',error);
  process.exitCode=1;
}finally{await Promise.all([admin.end(),app.end()]);}
