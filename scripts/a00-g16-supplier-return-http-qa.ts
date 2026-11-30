/** Real original HTTP writes on the existing isolated combined candidate PG18. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;
if(!port||!/^55\d{3}$/.test(port))throw Error('DISPOSABLE_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_OWNER_URL:'postgres://postgres@'+target,
 G16_DATABASE_URL:'postgres://g16_writer@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,branch,location,product]=Array.from({length:5},()=>randomUUID());
const token=randomUUID()+randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('public.electronics_serial_pack_memberships') pack")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);assert.ok(proof.pack);
 if(process.env.A00_FINAL_COMBINED_QA==='YES'){
   assert.ok((await db.query("SELECT to_regprocedure('public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint)') IS NOT NULL AS ready")).rows[0].ready);
 }else await db.query(await readFile(new URL('../sql/candidates/g16_original_supplier_return_UNNUMBERED.sql',import.meta.url),'utf8'));
 // Explicit synthetic initial stock provenance; not a claim of production opening certification.
 const tx=await db.connect();
 try{
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Order QA','synthetic',now())",[owner,owner+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Order QA',$3,now()+interval '30 days')",[shop,'orderqa-'+shop.slice(0,13),owner]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),owner]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3)",[shop,branch,owner]);
  await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Sale shelf','SALEABLE',$4)",[shop,location,branch,owner]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,10,0)",[shop,product]);
  await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,10,0)",[shop,location,product]);
  await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,10,10,0,0,0,$5)",[shop,location,product,randomUUID(),owner]);
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-opening','qa-opening')",[shop]);
  await tx.query('COMMIT');
 }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 const {buildApp}=await import('../src/app.js');app=await buildApp();const http=app;await http.ready();
 const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
 let seq=0;
 const send=(path:string,body?:object,key=randomUUID())=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.232.0.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const ok=(r:{statusCode:number;body:string;json:()=>any})=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 const supplier=ok(await send('/suppliers',{name:'Return QA Supplier'})).supplier;
 const draft=ok(await send('/purchases',{supplierId:supplier.id,reference:'QA return',lines:[{productId:product,packageLabel:'Box',packQuantity:'5',contentQuantity:'2',unitCostMinor:100}]}));
 const po=draft.orderId;
 ok(await send('/purchases/'+po+'/confirm',{}));
 const poDetail=ok(await send('/purchases/'+po)).order;
 const grn=ok(await send('/purchases/'+po+'/receipts',{destinationLocationId:location,lines:[{purchaseOrderLineId:poDetail.lines[0].purchaseOrderLineId,receivePacks:'5'}]}));
 const ap=grn.payableId;
 const payables=ok(await send('/purchases/'+po+'/payables')).payables;
 const receiptLine=payables.find((p:any)=>p.payableId===ap).lines[0].receiptLineId;
 const path='/purchase-payables/'+ap+'/returns';
 const body={purchaseReceiptLineId:receiptLine,returnBaseUnits:'2',reason:'Synthetic original return'};
 const key=randomUUID();
 const [x,y]=await Promise.all([send(path,body,key),send(path,body,key)]);
 const a=ok(x),b=ok(y);
 assert.deepEqual([x.statusCode,y.statusCode].sort(),[200,201]);assert.equal(a.returnId,b.returnId);
 assert.equal(a.returnedLocationId,location);assert.equal(a.apOffsetMinor,'100');assert.equal(a.refundReceivableMinor,'0');
 assert.equal((await send(path,{...body,returnBaseUnits:'1'},key)).statusCode,409);
 console.log('PASS G16 supplier return: unreserved original location, AP offset, concurrent replay');
 ok(await send('/purchase-payables/'+ap+'/payments',{amountMinor:400,method:'MANUAL_BANK',reference:'Manual QA'}));
 const paid=ok(await send(path,{...body,returnBaseUnits:'4'}));
 assert.equal(paid.apOffsetMinor,'0');assert.equal(paid.refundReceivableMinor,'200');assert.equal(paid.receivedMoney,false);
 assert.ok(paid.refundReceivableId);assert.equal(paid.returnedLocationId,location);
 console.log('PASS G16 paid supplier return: exact receivable, no bank/drawer claim');
 const excess=await send(path,{...body,returnBaseUnits:'5'});assert.ok(excess.statusCode>=400,excess.body);
 const evidence=(await db.query(`SELECT p.stock_on_hand::int global,l.physical_base::int local,l.reserved_base::int reserved,
 (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind='SUPPLIER_RETURN') movements,
 (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1 AND product_id=$2 AND source_kind='RETURN') events
 FROM catalog_products p JOIN location_stock l ON l.shop_id=p.shop_id AND l.product_id=p.id WHERE p.shop_id=$1 AND p.id=$2`,[shop,product])).rows[0];
 assert.deepEqual(evidence,{global:14,local:14,reserved:0,movements:2,events:2});
 console.log('PASS over-return rollback and stock/AP conservation');
 const acl=(await db.query("SELECT has_table_privilege('ozzyl_app','location_stock','UPDATE') app_write,has_function_privilege('ozzyl_app','g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint)','EXECUTE') app_exec")).rows[0];
 assert.deepEqual(acl,{app_write:false,app_exec:true});
 console.log('PASS no broad stock grant');
 const bearer=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
 try{
   const c=await bearer.connect();
   try{
     await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     await assert.rejects(c.query("SELECT public.g16_post_canonical_supplier_return($1,$2,$3,$4,'OWNER',1)",[shop,a.returnId,owner,createHash('sha256').update(token).digest('hex')]),/G16_SUPPLIER_RETURN_ORIGINAL_UNPROVEN/);
     await c.query('ROLLBACK');
     await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[randomUUID()]);
     await assert.rejects(c.query("SELECT public.g16_post_canonical_supplier_return($1,$2,$3,$4,'OWNER',1)",[shop,a.returnId,owner,createHash('sha256').update(token).digest('hex')]),/G16_SUPPLIER_RETURN_PRINCIPAL_DENIED/);
     await c.query('ROLLBACK');
   }finally{c.release();}
 }finally{await bearer.end();}
 console.log('PASS old return and cross-tenant definer replay denied');
 const reserved=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Synthetic QA',phone:'01712345678'},
   lines:[{description:'Synthetic PCS',quantity:'13',unitPriceMinor:100,productId:product,requiresDelivery:true}],
   handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[]}));
 assert.equal(reserved.order.lineItems[0].reservedPieces,13);
 const denied=await send(path,body);
 assert.equal(denied.statusCode,422,denied.body);assert.match(denied.body,/RETURN_RESERVED_STOCK/);
 const count=(await db.query('SELECT count(*)::int n FROM purchase_supplier_returns WHERE shop_id=$1 AND payable_id=$2',[shop,ap])).rows[0].n;
 assert.equal(count,2);
 console.log('PASS reserved stock rejection creates no return or payable effect');
}finally{if(app)await app.close();await db.end();}
