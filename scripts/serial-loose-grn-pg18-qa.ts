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
   process.env.GITHUB_ACTIONS) throw Error('SERIAL_LOOSE_QA_EXISTING_DATABASE_DENIED');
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
  await pass('sealed pack is refused and rolls back original GRN, serial and stock',async()=>{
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
    }),e=>e instanceof Error&&e.message.includes('SERIAL_PACK_SEALED_WRITER_NOT_CERTIFIED'));
    const outcome=await scoped(app,shop,tx=>tx.query(`SELECT p.stock_on_hand::integer physical,
      (SELECT count(*)::integer FROM purchase_receipt_lines WHERE shop_id=$1 AND product_id=$2) receipts,
      (SELECT count(*)::integer FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2) serials,
      (SELECT count(*)::integer FROM stock_movements WHERE shop_id=$1 AND product_id=$2) movements
      FROM catalog_products p WHERE p.shop_id=$1 AND p.id=$2`,[shop,sealedProduct]));
    assert.deepEqual(outcome.rows[0],{physical:0,receipts:0,serials:0,movements:0});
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
