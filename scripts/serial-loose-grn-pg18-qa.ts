/**
 * SERIAL-P0-S1 real disposable PG18-only loose GRN integration.
 * Run after G16 runtime, tracked order and A00 combined unnumbered candidates
 * have been installed in a fresh `g16qa` database. Never use live DB.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import pg,{type PoolClient} from 'pg';
if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||
   process.env.DATABASE_OWNER_URL||process.env.G16_DATABASE_URL||
   process.env.PGHOST||process.env.PGPORT||process.env.PGDATABASE||
   process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS) throw Error('SERIAL_LOOSE_QA_EXISTING_DATABASE_DENIED');
const port=process.env.G16_QA_PORT??'55891';
if(!/^[0-9]{4,5}$/.test(port)||Number(port)<1024||Number(port)>65535)
  throw Error('SERIAL_LOOSE_QA_PORT_INVALID');
const target='127.0.0.1:'+port+'/g16qa';
process.env.NODE_ENV='test';
process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED='true';
const admin=new pg.Pool({connectionString:'postgres://postgres@'+target,max:3});
const app=new pg.Pool({connectionString:'postgres://ozzyl_app@'+target,max:3});
const {captureSerialsInReceipt}=await import('../src/electronics-serial-domain.js');
const {capturePhysicalSerialPackReceiptTx}=await import('../src/commerce/serial-physical-pack-persistence.js');
const shop=randomUUID(),owner=randomUUID(),product=randomUUID(),location=randomUUID();
const supplier=randomUUID(),order=randomUUID(),poLine=randomUUID();
const serials=['IMEI-LOOSE-P0-0001','IMEI-LOOSE-P0-0002'];
const sessionHash='fixture-'+owner;
let passed=0;
const pass=async(label:string,fn:()=>Promise<void>)=>{
  await fn();console.log('SERIAL_LOOSE_GRN_PG18_PASS',++passed,label);
};
async function scoped<T>(pool:pg.Pool,shopId:string,fn:(tx:PoolClient)=>Promise<T>):Promise<T>{
  const tx=await pool.connect();
  try{
    await tx.query('BEGIN');
    await tx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    const result=await fn(tx);await tx.query('COMMIT');return result;
  }catch(e){await tx.query('ROLLBACK').catch(()=>undefined);throw e;}
  finally{tx.release();}
}
let receiptLine='';
try{
  await pass('disposable PG18 and preserved 87-entry migration ledger',async()=>{
    const r=await admin.query("SELECT current_database() AS db,current_setting('server_version_num')::integer n");
    assert.equal(r.rows[0].db,'g16qa');
    assert.equal(Math.floor(r.rows[0].n/10000),18);
    const q=await admin.query('SELECT count(*)::integer n FROM schema_migrations');
    assert.equal(q.rows[0].n,87);
  });
  await pass('candidate narrow NOLOGIN loose-GRN writer and package ACL apply',async()=>{
    await admin.query(await readFile(new URL('../sql/candidates/serial_p0_original_loose_grn_UNNUMBERED.sql',import.meta.url),'utf8'));
    const grants=await admin.query(`SELECT has_function_privilege(
      'ozzyl_app','public.electronics_pack_post_original_loose_grn(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb)','EXECUTE') run,
      has_table_privilege('ozzyl_app','electronics_serial_pack_events','INSERT') app_event,
      has_table_privilege('ozzyl_app','electronics_serial_pack_memberships','INSERT') app_member,
      has_table_privilege('ozzyl_g16_bill_poster','electronics_serial_pack_events','INSERT') poster_event,
      has_table_privilege('ozzyl_g16_bill_poster','electronics_serial_pack_memberships','INSERT') poster_member`);
    assert.deepEqual(grants.rows[0],{run:true,app_event:false,app_member:false,
      poster_event:true,poster_member:true});
  });
  await pass('synthetic original owner and catalog/receipt source setup',async()=>{
    await scoped(admin,shop,async tx=>{
      await tx.query('INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',
        [owner,owner+'@example.invalid','Loose PG18','synthetic']);
      await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Loose QA',$3,now()+interval '30 days')",
        [shop,'loose-'+shop.slice(0,13),owner]);
      await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
      await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[sessionHash,owner]);
      await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,'Loose units',100,true,true,0,0,'PCS')",[shop,product]);
      await tx.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,updated_by) VALUES($1,$2,true,$3)",[shop,product,owner]);
      await tx.query("INSERT INTO inventory_locations(shop_id,id,code,name,kind,created_by) VALUES($1,$2,'MAIN','Loose location','SALEABLE',$3)",[shop,location,owner]);
      await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-origin-empty','qa-origin-evidence')",[shop]);
      await tx.query('INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,0,0)',[shop,location,product]);
      await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'Loose Supplier',$3)",[shop,supplier,owner]);
      await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',200,$4,$4,now())",[shop,order,supplier,owner]);
      await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'Loose QA','PCS','Piece',1,2,2,100,200)",[shop,poLine,order,product]);
    });
  });
  await pass('original single transaction GRN, movement, serials and secure loose membership',async()=>{
    await scoped(app,shop,async tx=>{
      const receipt=(await tx.query("INSERT INTO purchase_receipts(shop_id,order_id,received_by,total_minor) VALUES($1,$2,$3,200) RETURNING id",[shop,order,owner])).rows[0].id;
      receiptLine=(await tx.query("INSERT INTO purchase_receipt_lines(shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,2,2,200,0,2) RETURNING id",[shop,receipt,order,poLine,product])).rows[0].id;
      await tx.query('SELECT public.g16_post_canonical_grn($1,$2,$3,$4,$5,$6,$7::bigint)',[shop,receiptLine,location,owner,sessionHash,'OWNER',1]);
      await captureSerialsInReceipt(tx,shop,product,receiptLine,'2',serials,owner);
      const posted=await capturePhysicalSerialPackReceiptTx(tx,shop,product,receiptLine,serials,{
        locationId:location,cartons:[],boxes:[],looseSerialNumbers:[...serials]
      },owner,{sessionHash,authorityEpoch:'1'});
      assert.equal(posted.containers,0);
      assert.equal(posted.pieces,2);
    });
    const q=await scoped(app,shop,tx=>tx.query(`SELECT p.stock_on_hand::integer physical,
      (SELECT count(*)::integer FROM electronics_serial_units WHERE shop_id=$1) serials,
      (SELECT count(*)::integer FROM electronics_serial_pack_memberships WHERE shop_id=$1) members,
      (SELECT count(*)::integer FROM electronics_serial_pack_events WHERE shop_id=$1) metadata_events,
      (SELECT count(*)::integer FROM stock_movements WHERE shop_id=$1) stock_events
      FROM catalog_products p WHERE p.shop_id=$1 AND p.id=$2`,[shop,product]));
    assert.deepEqual(q.rows[0],{physical:2,serials:2,members:2,metadata_events:1,stock_events:1});
  });
  await pass('without the sealed candidate, sealed pack is refused and rolls back original GRN, serial and stock',async()=>{
    const sealedProduct=randomUUID(),sealedOrder=randomUUID(),sealedLine=randomUUID();
    const sealedSerial='IMEI-SEALED-UNSUPPORTED-0001';
    await scoped(admin,shop,async tx=>{
      await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,'Sealed blocked',100,true,true,0,0,'PCS')",[shop,sealedProduct]);
      await tx.query('INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,updated_by) VALUES($1,$2,true,$3)',[shop,sealedProduct,owner]);
      await tx.query('INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,0,0)',[shop,location,sealedProduct]);
      await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',100,$4,$4,now())",[shop,sealedOrder,supplier,owner]);
      await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'Sealed blocked','PCS','Piece',1,1,1,100,100)",[shop,sealedLine,sealedOrder,sealedProduct]);
    });
    await assert.rejects(scoped(app,shop,async tx=>{
      const receipt=(await tx.query('INSERT INTO purchase_receipts(shop_id,order_id,received_by,total_minor) VALUES($1,$2,$3,100) RETURNING id',[shop,sealedOrder,owner])).rows[0].id;
      const line=(await tx.query('INSERT INTO purchase_receipt_lines(shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,1,1,100,0,1) RETURNING id',[shop,receipt,sealedOrder,sealedLine,sealedProduct])).rows[0].id;
      await tx.query('SELECT public.g16_post_canonical_grn($1,$2,$3,$4,$5,$6,$7::bigint)',[shop,line,location,owner,sessionHash,'OWNER',1]);
      await captureSerialsInReceipt(tx,shop,sealedProduct,line,'1',[sealedSerial],owner);
      await capturePhysicalSerialPackReceiptTx(tx,shop,sealedProduct,line,[sealedSerial],{
        locationId:location,
        cartons:[{id:randomUUID(),boxes:[{id:randomUUID(),serialNumbers:[sealedSerial]}]}],
        boxes:[],looseSerialNumbers:[]
      },owner,{sessionHash,authorityEpoch:'1'});
    }),e=>e instanceof Error&&e.message.includes('SERIAL_PACK_TRUSTED_WRITER_REQUIRED'));
    const outcome=await scoped(app,shop,tx=>tx.query(`SELECT p.stock_on_hand::integer physical,
      (SELECT count(*)::integer FROM purchase_receipt_lines WHERE shop_id=$1 AND product_id=$2) receipts,
      (SELECT count(*)::integer FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2) serials,
      (SELECT count(*)::integer FROM stock_movements WHERE shop_id=$1 AND product_id=$2) movements
      FROM catalog_products p WHERE p.shop_id=$1 AND p.id=$2`,[shop,sealedProduct]));
    assert.deepEqual(outcome.rows[0],{physical:0,receipts:0,serials:0,movements:0});
  });
  await pass('authenticated HTTP loose serial GRN, AP, replay and rejected request rollback',async()=>{
    const httpProduct=randomUUID(),httpOrder=randomUUID(),httpLine=randomUUID();
    const token=randomUUID()+randomUUID(),hash=createHash('sha256').update(token).digest('hex');
    const httpSerials=['IMEI-HTTP-LOOSE-'+randomUUID(),'IMEI-HTTP-LOOSE-'+randomUUID()];
    await scoped(admin,shop,async tx=>{
      await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash,owner]);
      // Explicit synthetic opt-in fixture only; no production capability activation.
      await tx.query("INSERT INTO commerce_shop_capabilities(shop_id,capability,enabled,version,changed_by,change_reason) VALUES($1,'SERIAL_TRACKING',true,1,$2,'Disposable HTTP acceptance fixture')",[shop,owner]);
      await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,'HTTP loose QA',100,true,true,0,0,'PCS')",[shop,httpProduct]);
      await tx.query('INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,updated_by) VALUES($1,$2,true,$3)',[shop,httpProduct,owner]);
      await tx.query('INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,0,0)',[shop,location,httpProduct]);
      await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',400,$4,$4,now())",[shop,httpOrder,supplier,owner]);
      await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'HTTP loose QA','PCS','Piece',1,4,4,100,400)",[shop,httpLine,httpOrder,httpProduct]);
    });
    process.env.DATABASE_OWNER_URL='postgres://postgres@'+target;
    process.env.DATABASE_URL='postgres://ozzyl_app@'+target;
    process.env.DATABASE_APP_PASSWORD='qa';
    process.env.OZZYL_G16_RUNTIME_ENABLED='true';
    process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='1';
    const {buildApp}=await import('../src/app.js');
    const fastify=await buildApp();
    try{
      await fastify.ready();
      const idem=randomUUID().replaceAll('-','');
      const body={destinationLocationId:location,reference:'Synthetic serial HTTP receipt',
        lines:[{purchaseOrderLineId:httpLine,receivePacks:'2',serialNumbers:httpSerials,
          physicalPack:{locationId:location,cartons:[],boxes:[],looseSerialNumbers:httpSerials}}]};
      const post=(payload:object,key:string,session=token)=>fastify.inject({
        method:'POST',url:'/api/shops/'+shop+'/purchases/'+httpOrder+'/receipts',
        headers:{cookie:'ozzyl_session='+session,'x-ozzyl-client':'1','idempotency-key':key},payload
      });
      const first=await post(body,idem);
      assert.equal(first.statusCode,201,'authenticated loose receipt must commit: '+first.body);
      const receiptId=first.json().receiptId;
      assert.ok(receiptId);
      const replay=await post(body,idem);
      assert.equal(replay.statusCode,200,'replay must reuse receipt: '+replay.body);
      assert.equal(replay.json().receiptId,receiptId);
      const changed=await post({...body,reference:'Different idempotency body'},idem);
      assert.equal(changed.statusCode,409,'same key different body must deny');
      const anonymous=await post(body,randomUUID().replaceAll('-',''),'no-session');
      assert.equal(anonymous.statusCode,401);
      const nextSerial='IMEI-HTTP-SEALED-'+randomUUID();
      const sealed=await post({...body,lines:[{purchaseOrderLineId:httpLine,receivePacks:'1',
        serialNumbers:[nextSerial],physicalPack:{locationId:location,cartons:[],
          boxes:[{id:randomUUID(),serialNumbers:[nextSerial]}],looseSerialNumbers:[]}}]},randomUUID().replaceAll('-',''));
      assert.equal(sealed.statusCode,409,'unsupported sealed intake must fail closed: '+sealed.body);
      const wrongSource=await post({...body,lines:[{...body.lines[0],
        physicalPack:{...body.lines[0].physicalPack,locationId:randomUUID()}}]},randomUUID().replaceAll('-',''));
      assert.equal(wrongSource.statusCode,409,'wrong physical source must reject');
      const state=await scoped(admin,shop,tx=>tx.query(`SELECT
        (SELECT stock_on_hand::integer FROM catalog_products WHERE shop_id=$1 AND id=$2) physical,
        (SELECT physical_base::integer FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$4) location,
        (SELECT count(*)::integer FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2) serials,
        (SELECT count(*)::integer FROM electronics_serial_pack_memberships WHERE shop_id=$1 AND product_id=$2) members,
        (SELECT count(*)::integer FROM electronics_serial_pack_events WHERE shop_id=$1 AND product_id=$2) metadata_events,
        (SELECT count(*)::integer FROM stock_movements WHERE shop_id=$1 AND product_id=$2) stock_events,
        (SELECT count(*)::integer FROM purchase_payables WHERE shop_id=$1 AND order_id=$3) payables,
        (SELECT COALESCE(sum(original_amount_minor),0)::integer FROM purchase_payables WHERE shop_id=$1 AND order_id=$3) payable_total,
        (SELECT count(*)::integer FROM purchase_receipts WHERE shop_id=$1 AND order_id=$3) receipts`,[shop,httpProduct,httpOrder,location]));
      assert.deepEqual(state.rows[0],{physical:2,location:2,serials:2,members:2,metadata_events:1,stock_events:1,payables:1,payable_total:200,receipts:1});
      await scoped(admin,shop,tx=>tx.query('DELETE FROM sessions WHERE token_hash=$1',[hash]));
      const revoked=await post(body,randomUUID().replaceAll('-',''));
      assert.equal(revoked.statusCode,401,'revoked HTTP session cannot receive again');
    }finally{await fastify.close();}
  });
  await pass('replay source and revoked session cannot forge new original-custody event',async()=>{
    await assert.rejects(scoped(app,shop,tx=>tx.query(
      `SELECT public.electronics_pack_post_original_loose_grn(
        $1,$2,$3,$4,$5,$6,1,$7,$8,$9::jsonb)`,
      [shop,product,receiptLine,location,owner,sessionHash,randomUUID(),
        createHash('sha256').update('replay').digest('hex'),JSON.stringify({
          shopId:shop,productId:product,locationId:location,containers:[],pieces:[]})]
    )),e=>(e as {code?:string}).code==='23514');
    await scoped(admin,shop,tx=>tx.query('DELETE FROM sessions WHERE token_hash=$1',[sessionHash]));
    await assert.rejects(scoped(app,shop,tx=>tx.query(
      `SELECT public.electronics_pack_post_original_loose_grn(
        $1,$2,$3,$4,$5,$6,1,$7,$8,$9::jsonb)`,
      [shop,product,receiptLine,location,owner,sessionHash,randomUUID(),
        createHash('sha256').update('revoked').digest('hex'),'{}']
    )),e=>(e as {code?:string}).code==='42501');
  });
  await pass('app role cannot forge pack metadata directly after authenticated GRN',async()=>{
    await assert.rejects(scoped(app,shop,tx=>tx.query(
      `INSERT INTO electronics_serial_pack_events
        (shop_id,product_id,actor_user_id,kind,idempotency_key,
         request_hash,receipt_line_id,before_state,after_state)
        VALUES($1,$2,$3,'GRN',$4,$5,$6,'{}'::jsonb,'{}'::jsonb)`,
      [shop,product,owner,'forgery-'+randomUUID(),
        createHash('sha256').update('forgery').digest('hex'),receiptLine]
    )),e=>(e as {code?:string}).code==='42501');
    const q=await admin.query('SELECT count(*)::integer n FROM schema_migrations');
    assert.equal(q.rows[0].n,87);
  });
  console.log('SERIAL_LOOSE_GRN_PG18_SUMMARY '+passed+'/'+passed+' PASS (SEALED PACK HOLD)');
} finally {await admin.end();await app.end();}
