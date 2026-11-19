/**
 * SERIAL-P0 transactional physical custody acceptance.
 * Run ONLY against a dedicated disposable PG18 database named serialqa on
 * loopback 55444, after local canonical migration + unnumbered G16/serial SQL.
 * Never accepts production credentials or arbitrary database targets.
 */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg,{type PoolClient} from 'pg';

if(process.env.NODE_ENV!=='test' ||
   process.env.OZZYL_SERIAL_P0_DISPOSABLE_QA!=='YES' ||
   process.env.DATABASE_URL!=='postgres://ozzyl_app@127.0.0.1:55444/serialqa' ||
   process.env.DATABASE_OWNER_URL!=='postgres://postgres@127.0.0.1:55444/serialqa')
  throw Error('SERIAL_P0_REFUSE_NON_DISPOSABLE_DB');
process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED='true';
const admin=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:2});
const app=new pg.Pool({connectionString:process.env.DATABASE_URL,max:3});
const {captureSerialsInReceipt}=await import('../src/electronics-serial-domain.js');
const {capturePhysicalSerialPackReceiptTx,executePersistedSerialPackOperationTx,
  loadPhysicalSerialPackSnapshotTx}=await import('../src/commerce/serial-physical-pack-persistence.js');
const shop=randomUUID(), otherShop=randomUUID(), owner=randomUUID(), otherOwner=randomUUID();
const product=randomUUID(), location=randomUUID(), orderId=randomUUID();
const supplier=randomUUID(), poLine=randomUUID(), carton=randomUUID(), box=randomUUID();
const serials=['IMEI-981000000001','IMEI-981000000002','IMEI-981000000003'];
const sessionHash=createHash('sha256').update(randomUUID()+randomUUID()).digest('hex');
const asActor={shopId:shop,id:owner,role:'OWNER'} as any;
const key=()=>randomUUID().replaceAll('-','');
let count=0;
const step=async(label:string,f:()=>Promise<void>)=>{await f();console.log('SERIAL_P0_PG18_PASS',++count,label);};
async function scoped<T>(pool:pg.Pool,s:string,fn:(c:PoolClient)=>Promise<T>):Promise<T>{
 const c=await pool.connect();
 try{
   await c.query('BEGIN');
   await c.query("SELECT set_config('app.shop_id',$1,true)",[s]);
   const result=await fn(c);
   await c.query('COMMIT');return result;
 }catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e;}
 finally{c.release();}
}
const assertCode=(code:string)=>(e:unknown)=>e instanceof Error&&e.message.includes(code);
let receiptLine='';
try {
  const v=await admin.query('SELECT current_database() AS db,current_setting($1) AS version',['server_version']);
  assert.equal(v.rows[0].db,'serialqa');assert.match(v.rows[0].version,/^18/);
  for(const table of ['electronics_serial_pack_events','electronics_serial_pack_containers','electronics_serial_pack_memberships']){
    const r=await admin.query('SELECT relrowsecurity AS rls,relforcerowsecurity AS forced FROM pg_class WHERE relname=$1',[table]);
    assert.deepEqual(r.rows[0],{rls:true,forced:true});
  }
  await step('synthetic two-tenant original-source fixture',async()=>{
    await scoped(admin,shop,async tx=>{
      for(const [id,s] of [[owner,shop],[otherOwner,otherShop]]){
        await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'SERIAL-P0 QA','QA-NOT-A-PASSWORD',now())",
          [id,id+'@example.invalid']);
        await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Serial PG18 QA',$3,now()+interval '30 days')",
          [s,'qa-'+s.slice(0,13),id]);
        await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[s,id]);
        if(s===shop)await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[sessionHash,id]);
      }
      await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,'Serial P0 QA TV',10000,true,true,0,0,'PCS')",[shop,product]);
      await tx.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,updated_by) VALUES($1,$2,true,$3)",[shop,product,owner]);
      await tx.query("INSERT INTO inventory_locations(shop_id,id,code,name,kind,created_by) VALUES($1,$2,'QA-SOURCE','Exact source','SALEABLE',$3)",[shop,location,owner]);
      await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'synthetic-initial-zero','source-verified-empty')",[shop]);
      await tx.query('INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,0,0)',[shop,location,product]);
      await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'Serial QA Supplier',$3)",[shop,supplier,owner]);
      await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',30000,$4,$4,now())",[shop,orderId,supplier,owner]);
      await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'Serial QA TV','PCS','Piece',1,3,3,10000,30000)",
       [shop,poLine,orderId,product]);
    });
  });
  await step('canonical purchase receipt and original serials + explicit exact pack membership commit together',async()=>{
    await scoped(app,shop,async tx=>{
      const grn=(await tx.query("INSERT INTO purchase_receipts(shop_id,order_id,received_by,reference,total_minor) VALUES($1,$2,$3,'Serial QA 1',30000) RETURNING id",[shop,orderId,owner])).rows[0].id;
      receiptLine=(await tx.query("INSERT INTO purchase_receipt_lines(shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,3,3,30000,0,3) RETURNING id",[shop,grn,orderId,poLine,product])).rows[0].id;
      // Post stock through the original restricted G16 GRN authority exactly
      // once in THIS receipt transaction; no test-only shadow stock writer.
      await tx.query("SELECT public.g16_post_canonical_grn($1,$2,$3,$4,$5,$6,$7::bigint)",
        [shop,receiptLine,location,owner,sessionHash,'OWNER',1]);
      await captureSerialsInReceipt(tx,shop,product,receiptLine,'3',serials,owner);
      const result=await capturePhysicalSerialPackReceiptTx(tx,shop,product,receiptLine,serials,{
        locationId:location,batchKey:'B-1',expiryDate:'2027-11-19',
        cartons:[{id:carton,boxes:[{id:box,serialNumbers:serials.slice(0,2)}]}],
        boxes:[],looseSerialNumbers:[serials[2]]
      },owner);
      assert.deepEqual({containers:result.containers,pieces:result.pieces},{containers:2,pieces:3});
    });
    const balance=await scoped(app,shop,async tx=>tx.query("SELECT stock_on_hand::int n,(SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1) AS serials,(SELECT count(*)::int FROM electronics_serial_pack_memberships WHERE shop_id=$1) AS mapped,(SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) AS stock_writes FROM catalog_products WHERE shop_id=$1 AND id=$2",[shop,product]));
    assert.deepEqual(balance.rows[0],{n:3,serials:3,mapped:3,stock_writes:1});
  });
  await step('sealed unit cannot supplier-return or sell before physically opening box',async()=>{
    await assert.rejects(scoped(app,shop,async tx=>{
      const x=await tx.query('SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',[shop,serials[0]]);
      await tx.query("UPDATE electronics_serial_units SET state='SUPPLIER_RETURNED' WHERE shop_id=$1 AND id=$2",[shop,x.rows[0].id]);
    }),assertCode('SERIAL_SEALED_PIECE_NOT_SALEABLE'));
    await assert.rejects(scoped(app,shop,tx=>executePersistedSerialPackOperationTx(tx,asActor,product,{
      kind:'OPEN_BOX',containerId:box,locationId:location,idempotencyKey:key()
    })),assertCode('SERIAL_PACK_BOX_NOT_ACCESSIBLE'));
  });
  // G16 ACTIVE remains fail-closed until STOCK-01/STOCK-02 integrate the
  // original MUS aggregate writer. This synthetic QA-only transition tests
  // the otherwise isolated metadata planner, not G16 ACTIVE authorization.
  await step('G16 ACTIVE refuses unintegrated pack reclassification',async()=>{
    await assert.rejects(scoped(app,shop,tx=>executePersistedSerialPackOperationTx(tx,asActor,product,{
      kind:'OPEN_CARTON',containerId:carton,locationId:location,idempotencyKey:key()
    })),assertCode('PACK_G16_LOCATION_WRITER_REQUIRED'));
    await scoped(admin,shop,tx=>tx.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1",[shop]));
  });
  const run=(kind:'OPEN_CARTON'|'OPEN_BOX'|'REPACK_BOX'|'REPACK_CARTON',id:string,extra:object={})=>
    scoped(app,shop,tx=>executePersistedSerialPackOperationTx(tx,asActor,product,{
      kind,containerId:id,locationId:location,idempotencyKey:key(),...extra
    } as any));
  await step('open original carton and box with zero stock movement',async()=>{
    await run('OPEN_CARTON',carton);
    await run('OPEN_BOX',box);
    const state=await scoped(app,shop,tx=>loadPhysicalSerialPackSnapshotTx(tx,shop,product,location));
    assert.equal(state.pieces.filter(p=>p.boxId===null).length,3);
    assert.equal(state.containers.find(c=>c.id===box)?.state,'OPEN');
  });
  await step('repack only exact original pieces and original box/carton',async()=>{
    const pieces=await scoped(app,shop,tx=>loadPhysicalSerialPackSnapshotTx(tx,shop,product,location));
    const bound=pieces.pieces.filter(p=>p.serialKey!==serials[2]).map(p=>p.unitId);
    await assert.rejects(run('REPACK_BOX',box,{unitIds:[bound[0]]}),assertCode('SERIAL_PACK_REPACK_PIECE_COUNT'));
    await run('REPACK_BOX',box,{unitIds:bound});
    await run('REPACK_CARTON',carton,{boxIds:[box]});
  });
  await step('same operation idempotency does not duplicate custody events',async()=>{
    const idem=key(),req={kind:'OPEN_CARTON' as const,containerId:carton,locationId:location,idempotencyKey:idem};
    const first=await scoped(app,shop,tx=>executePersistedSerialPackOperationTx(tx,asActor,product,req));
    const again=await scoped(app,shop,tx=>executePersistedSerialPackOperationTx(tx,asActor,product,req));
    assert.equal(first.eventId,again.eventId);assert.equal(again.replayed,true);
    await assert.rejects(scoped(app,shop,tx=>executePersistedSerialPackOperationTx(tx,asActor,product,
      {...req,kind:'OPEN_BOX',containerId:box})),assertCode('SERIAL_PACK_IDEMPOTENCY_MISMATCH'));
  });
  await step('concurrent same-box opening commits exactly once',async()=>{
    const outcomes=await Promise.allSettled([run('OPEN_BOX',box),run('OPEN_BOX',box)]);
    assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(outcomes.filter(x=>x.status==='rejected').length,1);
  });
  await step('other shop cannot see or change custody; physical stock remains conserved',async()=>{
    const hidden=await scoped(app,otherShop,tx=>tx.query('SELECT count(*)::int n FROM electronics_serial_pack_memberships WHERE shop_id=$1',[shop]));
    assert.equal(hidden.rows[0].n,0);
    await assert.rejects(scoped(app,otherShop,tx=>executePersistedSerialPackOperationTx(tx,asActor,product,{
      kind:'REPACK_BOX',containerId:box,locationId:location,idempotencyKey:key(),unitIds:[]
    })),assertCode('SERIAL_PACK_OWNER_REQUIRED'));
    const qty=await scoped(app,shop,tx=>tx.query("SELECT p.stock_on_hand::int physical,(SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movement_count,(SELECT count(*)::int FROM electronics_serial_pack_events WHERE shop_id=$1) events FROM catalog_products p WHERE p.shop_id=$1 AND p.id=$2",[shop,product]));
    assert.equal(qty.rows[0].physical,3);assert.equal(qty.rows[0].movement_count,1);
  });
  console.log('SERIAL_P0_PG18_ORIGINAL_GRN_OPEN_REPACK_RLS_CONCURRENCY_PASS');
}finally{await app.end();await admin.end();}
