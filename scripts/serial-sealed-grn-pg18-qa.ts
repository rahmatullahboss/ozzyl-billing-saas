/**
 * SERIAL-P0-S2 real disposable PG18-only sealed GRN integration.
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
const port=process.env.G16_QA_PORT;
if(!port||!/^55\d{3}$/.test(port))throw Error('EXPLICIT_DISPOSABLE_PORT_REQUIRED');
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
const supplier=randomUUID(),order=randomUUID(),poLine=randomUUID(),branch=randomUUID();
const serials=['IMEI-LOOSE-P0-0001','IMEI-LOOSE-P0-0002'];
const sessionHash='fixture-'+owner;
let passed=0;
const pass=async(label:string,fn:()=>Promise<void>)=>{
  await fn();console.log('SERIAL_PACK_PG18_PASS',++passed,label);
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
    await admin.query(await readFile(new URL('../sql/candidates/serial_p0_original_sealed_grn_UNNUMBERED.sql',import.meta.url),'utf8'));
    await admin.query(await readFile(new URL('../sql/candidates/serial_p0_pack_operations_UNNUMBERED.sql',import.meta.url),'utf8'));
    const grants=await admin.query(`SELECT has_function_privilege(
      'ozzyl_app','public.electronics_pack_post_original_loose_grn(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb)','EXECUTE') run,
      has_table_privilege('ozzyl_app','electronics_serial_pack_events','INSERT') app_event,
      has_table_privilege('ozzyl_app','electronics_serial_pack_memberships','INSERT') app_member,
      has_table_privilege('ozzyl_g16_bill_poster','electronics_serial_pack_events','INSERT') poster_event,
      has_table_privilege('ozzyl_g16_bill_poster','electronics_serial_pack_memberships','INSERT') poster_member`);
    assert.deepEqual(grants.rows[0],{run:true,app_event:false,app_member:false,
      poster_event:true,poster_member:true});
    const acl=await admin.query(`SELECT rolcanlogin,rolsuper,rolbypassrls,rolinherit FROM pg_roles WHERE rolname='ozzyl_g16_bill_poster'`);
    assert.deepEqual(acl.rows[0],{rolcanlogin:false,rolsuper:false,rolbypassrls:false,rolinherit:false});
    const security=await admin.query(`SELECT relname,relforcerowsecurity,
      has_table_privilege('ozzyl_app',oid,'INSERT') ins,
      has_table_privilege('ozzyl_app',oid,'UPDATE') upd,
      has_table_privilege('ozzyl_app',oid,'DELETE') del
      FROM pg_class WHERE relname IN('electronics_serial_pack_events','electronics_serial_pack_containers','electronics_serial_pack_memberships')`);
    assert.equal(security.rowCount,3);assert.ok(security.rows.every(x=>x.relforcerowsecurity&&!x.ins&&!x.upd&&!x.del));
    const limits=await admin.query(`SELECT
      has_column_privilege('ozzyl_g16_bill_poster','electronics_serial_units','state','UPDATE') serial_state,
      has_column_privilege('ozzyl_g16_bill_poster','electronics_serial_units','invoice_line_id','UPDATE') serial_invoice,
      has_function_privilege('ozzyl_app','public.electronics_pack_location_snapshot(uuid,uuid,uuid)','EXECUTE') internal_snapshot`);
    assert.deepEqual(limits.rows[0],{serial_state:false,serial_invoice:false,internal_snapshot:false});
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
      await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','QA branch',$3)",[shop,branch,owner]);
      await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'MAIN','Loose location','SALEABLE',$4)",[shop,location,branch,owner]);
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
  await pass('partial sealed membership is refused and rolls back original GRN, serial and stock',async()=>{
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
        cartons:[{id:randomUUID(),boxes:[{id:randomUUID(),serialNumbers:['FOREIGN-NOT-RECEIVED']}]}],
        boxes:[],looseSerialNumbers:[]
      },owner,{sessionHash,authorityEpoch:'1'});
    }),e=>e instanceof Error&&e.message.includes('SERIAL_PACK_GRN_EXACT_MEMBERSHIP_REQUIRED'));
    const outcome=await scoped(app,shop,tx=>tx.query(`SELECT p.stock_on_hand::integer physical,
      (SELECT count(*)::integer FROM purchase_receipt_lines WHERE shop_id=$1 AND product_id=$2) receipts,
      (SELECT count(*)::integer FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2) serials,
      (SELECT count(*)::integer FROM stock_movements WHERE shop_id=$1 AND product_id=$2) movements
      FROM catalog_products p WHERE p.shop_id=$1 AND p.id=$2`,[shop,sealedProduct]));
    assert.deepEqual(outcome.rows[0],{physical:0,receipts:0,serials:0,movements:0});
  });
  const foreignShop=randomUUID(),foreignOwner=randomUUID(),foreignProduct=randomUUID(),foreignLocation=randomUUID();
  let foreignUnit='';
  await pass('independent real foreign-shop serial provenance fixture',async()=>{
    const foreignSupplier=randomUUID(),foreignOrder=randomUUID(),foreignLine=randomUUID(),foreignSession='fixture-'+foreignOwner;
    await scoped(admin,foreignShop,async tx=>{
      await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Foreign QA','synthetic',now())",[foreignOwner,foreignOwner+'@example.invalid']);
      await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Foreign QA Site',$3,now()+interval '30 days')",[foreignShop,'foreign-'+foreignShop.slice(0,12),foreignOwner]);
      await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[foreignShop,foreignOwner]);
      await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[foreignSession,foreignOwner]);
      await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,'Foreign units',100,true,true,0,0,'PCS')",[foreignShop,foreignProduct]);
      await tx.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,updated_by) VALUES($1,$2,true,$3)",[foreignShop,foreignProduct,foreignOwner]);
      await tx.query("INSERT INTO inventory_locations(shop_id,id,code,name,kind,created_by) VALUES($1,$2,'MAIN','Foreign location','SALEABLE',$3)",[foreignShop,foreignLocation,foreignOwner]);
      await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-origin-empty','qa-origin-evidence')",[foreignShop]);
      await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,0,0)",[foreignShop,foreignLocation,foreignProduct]);
      await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'Foreign Supplier',$3)",[foreignShop,foreignSupplier,foreignOwner]);
      await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',100,$4,$4,now())",[foreignShop,foreignOrder,foreignSupplier,foreignOwner]);
      await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'Foreign QA','PCS','Piece',1,1,1,100,100)",[foreignShop,foreignLine,foreignOrder,foreignProduct]);
    });
    await scoped(app,foreignShop,async tx=>{
      const receipt=(await tx.query("INSERT INTO purchase_receipts(shop_id,order_id,received_by,total_minor) VALUES($1,$2,$3,100) RETURNING id",[foreignShop,foreignOrder,foreignOwner])).rows[0].id;
      const line=(await tx.query("INSERT INTO purchase_receipt_lines(shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,1,1,100,0,1) RETURNING id",[foreignShop,receipt,foreignOrder,foreignLine,foreignProduct])).rows[0].id;
      await tx.query('SELECT public.g16_post_canonical_grn($1,$2,$3,$4,$5,$6,$7::bigint)',[foreignShop,line,foreignLocation,foreignOwner,foreignSession,'OWNER',1]);
      const foreignSerial='FOREIGN-ACTUAL-'+foreignShop;
      await captureSerialsInReceipt(tx,foreignShop,foreignProduct,line,'1',[foreignSerial],foreignOwner);
      await capturePhysicalSerialPackReceiptTx(tx,foreignShop,foreignProduct,line,[foreignSerial],{locationId:foreignLocation,cartons:[],boxes:[],looseSerialNumbers:[foreignSerial]},foreignOwner,{sessionHash:foreignSession,authorityEpoch:'1'});
      foreignUnit=(await tx.query('SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND receipt_line_id=$2',[foreignShop,line])).rows[0].id;
    });
    assert.ok(foreignUnit);
    const denied=await scoped(app,shop,tx=>tx.query('SELECT id FROM electronics_serial_units WHERE id=$1',[foreignUnit]));
    assert.equal(denied.rowCount,0);
  });
  await pass('authenticated HTTP mixed receipt, OPEN/REPACK lifecycle, AP, concurrency and rollback',async()=>{
    const httpProduct=randomUUID(),httpOrder=randomUUID(),httpLine=randomUUID();
    const token=randomUUID()+randomUUID(),hash=createHash('sha256').update(token).digest('hex');
    const httpSerials=['IMEI-HTTP-LOOSE-'+randomUUID(),'IMEI-HTTP-LOOSE-'+randomUUID()];
    await scoped(admin,shop,async tx=>{
      await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash,owner]);
      // Explicit synthetic opt-in fixture only; no production capability activation.
      await tx.query("INSERT INTO commerce_shop_capabilities(shop_id,capability,enabled,version,changed_by,change_reason) VALUES($1,'SERIAL_TRACKING',true,1,$2,'Disposable HTTP acceptance fixture')",[shop,owner]);
      await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,'HTTP loose QA',100,true,true,0,0,'PCS')",[shop,httpProduct]);
      await tx.query('INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,updated_by) VALUES($1,$2,true,$3)',[shop,httpProduct,owner]);
      await tx.query("INSERT INTO product_selling_units(shop_id,product_id,code,label,base_units_per_unit,retail_price_minor) VALUES($1,$2,'BOX','Box',2,200),($1,$2,'CARTON','Carton',4,400)",[shop,httpProduct]);
      await tx.query('INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,0,0)',[shop,location,httpProduct]);
      await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',900,$4,$4,now())",[shop,httpOrder,supplier,owner]);
      await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'HTTP loose QA','PCS','Piece',1,9,9,100,900)",[shop,httpLine,httpOrder,httpProduct]);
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
      const authHeaders={cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'};
      const orderRead=await fastify.inject({method:'GET',url:'/api/shops/'+shop+'/purchases/'+httpOrder,headers:authHeaders});
      assert.equal(orderRead.statusCode,200,orderRead.body);
      assert.equal(orderRead.json().order.receiving.packReady,true);
      assert.equal(orderRead.json().order.lines[0].serialPackRequired,true);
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
      const packSerials=Array.from({length:5},()=> 'IMEI-HTTP-SEALED-'+randomUUID());
      const carton=randomUUID(),boxA=randomUUID(),boxB=randomUUID();
      const packedBody={...body,lines:[{purchaseOrderLineId:httpLine,receivePacks:'5',
        serialNumbers:packSerials,physicalPack:{locationId:location,batchKey:'PACK-LOT-B',expiryDate:'2031-01-01',
          cartons:[{id:carton,boxes:[{id:boxA,serialNumbers:packSerials.slice(0,2)},
            {id:boxB,serialNumbers:packSerials.slice(2,4)}]}],boxes:[],looseSerialNumbers:[packSerials[4]]}}]};
      const shortSerial='SHORT-BOX-'+randomUUID();
      const short=await post({...body,lines:[{purchaseOrderLineId:httpLine,receivePacks:'1',
        serialNumbers:[shortSerial],physicalPack:{locationId:location,cartons:[],
          boxes:[{id:randomUUID(),serialNumbers:[shortSerial]}],looseSerialNumbers:[]}}]},randomUUID().replaceAll('-',''));
      assert.equal(short.statusCode,409,'configured BOX capacity mismatch must roll back: '+short.body);
      const noMap=await post({...body,lines:[{purchaseOrderLineId:httpLine,receivePacks:'1',
        serialNumbers:['NO-MAP-'+randomUUID()]}]},randomUUID().replaceAll('-',''));
      assert.equal(noMap.statusCode,409,'ACTIVE serial GRN requires explicit pack map');
      const packedKey=randomUUID().replaceAll('-','');
      const sealed=await post(packedBody,packedKey);
      assert.equal(sealed.statusCode,201,'mixed sealed intake must commit: '+sealed.body);
      assert.equal((await post(packedBody,packedKey)).statusCode,200);
      const command=(kind:string,containerId:string,extra:object={},key=randomUUID().replaceAll('-',''),session=token)=>fastify.inject({
        method:'POST',url:'/api/shops/'+shop+'/products/'+httpProduct+'/physical-packs/operations',
        headers:{cookie:'ozzyl_session='+session,'x-ozzyl-client':'1','idempotency-key':key},
        payload:{kind,containerId,locationId:location,reason:'Synthetic pack operation',...extra}
      });
      const route='/api/shops/'+shop+'/products/'+httpProduct+'/physical-packs';
      const read=await fastify.inject({method:'GET',url:route+'?locationId='+location,headers:authHeaders});
      assert.equal(read.statusCode,200,read.body);
      assert.equal(read.json().serialPack.snapshot.containers.length,3);
      assert.equal(read.json().serialPack.history.length,2);
      const wrongRead=await fastify.inject({method:'GET',url:route+'?locationId='+randomUUID(),headers:authHeaders});
      assert.equal(wrongRead.statusCode,404);
      const callSql=(epoch:number,otherShop=shop,session=hash)=>scoped(app,shop,tx=>tx.query(
        'SELECT public.electronics_pack_apply_operation($1,$2,$3,$4,$5,$6,$7,$8,$9::uuid[],$10,$11)',
        [otherShop,httpProduct,location,owner,session,epoch,'OPEN_CARTON',carton,[],randomUUID().replaceAll('-',''),'Direct SQL adversarial test']));
      await assert.rejects(callSql(99),e=>(e as {code?:string}).code==='42501');
      await assert.rejects(callSql(1,foreignShop),e=>(e as {code?:string}).code==='23514');
      await assert.rejects(callSql(1,shop,'invalid-session-hash'),e=>(e as {code?:string}).code==='42501');
      assert.equal((await command('OPEN_BOX',boxA)).statusCode,409);
      // Restrict a real owner operation to an active source branch.
      await scoped(admin,shop,tx=>tx.query('UPDATE branches SET active=false WHERE shop_id=$1 AND id=$2',[shop,branch]));
      try{assert.equal((await command('OPEN_CARTON',carton)).statusCode,409);}
      finally{await scoped(admin,shop,tx=>tx.query('UPDATE branches SET active=true WHERE shop_id=$1 AND id=$2',[shop,branch]));}
      // Force outer transaction abort after a successful restricted command.
      await assert.rejects(scoped(app,shop,async tx=>{
        await tx.query('SELECT public.electronics_pack_apply_operation($1,$2,$3,$4,$5,1,$6,$7,$8::uuid[],$9,$10)',
          [shop,httpProduct,location,owner,hash,'OPEN_CARTON',carton,[],randomUUID().replaceAll('-',''),'Forced rollback test']);
        throw Error('FORCED_OUTER_ROLLBACK');
      }),/FORCED_OUTER_ROLLBACK/);
      const rolled=await scoped(admin,shop,tx=>tx.query('SELECT state FROM electronics_serial_pack_containers WHERE shop_id=$1 AND id=$2',[shop,carton]));
      assert.equal(rolled.rows[0].state,'SEALED');
      const openKey=randomUUID().replaceAll('-','');
      const pair=await Promise.all([command('OPEN_CARTON',carton,{},openKey),command('OPEN_CARTON',carton,{},openKey)]);
      assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join('\n'));
      assert.equal(pair[0].json().eventId,pair[1].json().eventId);
      assert.equal((await command('OPEN_BOX',boxA,{},openKey)).statusCode,409);
      assert.equal((await command('OPEN_CARTON',carton)).statusCode,409);
      const opened=await command('OPEN_BOX',boxA);
      assert.equal(opened.statusCode,201,opened.body);
      const selected=opened.json().plan.affectedUnitIds as string[];
      assert.equal(selected.length,2);
      assert.equal((await command('REPACK_BOX',boxA,{unitIds:[selected[0]]})).statusCode,409);
      assert.equal((await command('REPACK_BOX',boxA,{unitIds:[selected[0],randomUUID()]})).statusCode,409);
      assert.equal((await command('REPACK_BOX',boxA,{unitIds:[selected[0],foreignUnit]})).statusCode,409);
      const otherLot=opened.json().plan.after.pieces.find((p:any)=>httpSerials.map(v=>v.toUpperCase()).includes(p.serialKey));
      assert.ok(otherLot);assert.equal((await command('REPACK_BOX',boxA,{unitIds:[selected[0],otherLot.unitId]})).statusCode,409);
      assert.equal((await command('REPACK_BOX',boxA,{unitIds:[selected[0],selected[0]]})).statusCode,409);
      const reboxed=await command('REPACK_BOX',boxA,{unitIds:selected});
      assert.equal(reboxed.statusCode,201,reboxed.body);
      const repacked=await command('REPACK_CARTON',carton,{boxIds:[boxA,boxB]});
      assert.equal(repacked.statusCode,201,repacked.body);
      assert.equal(repacked.json().plan.canonicalStockDelta,'0');
      const final=repacked.json().plan.after;
      assert.equal(final.containers.length,3);
      assert.equal(final.pieces.length,7);
      assert.equal(final.pieces.filter((x:any)=>x.boxId===null).length,3);
      assert.ok(final.containers.every((x:any)=>x.state==='SEALED'));
      const readAfter=await fastify.inject({method:'GET',url:route+'?locationId='+location,headers:authHeaders});
      assert.equal(readAfter.statusCode,200);assert.equal(readAfter.json().serialPack.history.length,6);
      assert.deepEqual(readAfter.json().serialPack.snapshot,final);
      console.log('SERIAL_PACK_HTTP_LIFECYCLE_PASS mixed carton, concurrent replay, open, repack, exact membership');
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
      assert.deepEqual(state.rows[0],{physical:7,location:7,serials:7,members:7,metadata_events:6,stock_events:2,payables:2,payable_total:700,receipts:2});
      await scoped(admin,shop,tx=>tx.query('DELETE FROM sessions WHERE token_hash=$1',[hash]));
      const revoked=await post(body,randomUUID().replaceAll('-',''));
      assert.equal(revoked.statusCode,401,'revoked HTTP session cannot receive again');
      assert.equal((await command('OPEN_CARTON',carton,{},randomUUID().replaceAll('-',''),token)).statusCode,401);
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
  console.log('SERIAL_PACK_PG18_SUMMARY '+passed+'/'+passed+' PASS (SEALED GRN AND OPEN/REPACK CANDIDATE; RELEASE HOLD)');
} finally {await admin.end();await app.end();}
