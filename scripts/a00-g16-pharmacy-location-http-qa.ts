/** Original ACTIVE pharmacy GRN and immediate-sale FEFO, disposable PG18 only. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg,{type PoolClient} from 'pg';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('QA_ONLY');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:'postgres://postgres@'+target,DATABASE_URL:'postgres://ozzyl_app@'+target,G16_DATABASE_URL:'postgres://g16_writer@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true',OZZYL_MULTI_UNIT_SELLING_ENABLED:'true',ENABLE_MUS04_PHARMACY:'true'});
const admin=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL}),appDb=new pg.Pool({connectionString:process.env.DATABASE_URL});
const [shop,owner,product,branchA,branchB,locA,locB,supplier,cashier]=Array.from({length:9},()=>randomUUID());
const token=randomUUID()+randomUUID(),cashierToken=randomUUID()+randomUUID(),hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const name='Synthetic location pharmacy QA',key=()=>randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined,passed=0;
const pass=(s:string)=>console.log('PHARMACY_LOCATION_PASS',++passed,s);
async function scope<T>(pool:pg.Pool,f:(tx:PoolClient)=>Promise<T>){const tx=await pool.connect();try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);const v=await f(tx);await tx.query('COMMIT');return v;}catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}}
const send=(method:'POST'|'GET',path:string,payload?:object,idem=key(),auth=token)=>app!.inject({method,url:'/api/shops/'+shop+path,headers:{cookie:'ozzyl_session='+auth,'x-ozzyl-client':'1','idempotency-key':idem},...(payload?{payload}:{})});
const facts=()=>scope(admin,async tx=>(await tx.query(`SELECT
 (SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$2) global,
 (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) a,
 (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$4) b,
 (SELECT count(*)::int FROM invoices WHERE shop_id=$1) invoices,
 (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
 (SELECT count(*)::int FROM pharmacy_batch_events WHERE shop_id=$1) events`,[shop,product,locA,locB])).rows[0]);
try{
 const check=await admin.query("SELECT current_database() db,(SELECT count(*)::int FROM schema_migrations) ledger,current_setting('server_version_num')::int version");assert.equal(check.rows[0].db,'g16qa');assert.equal(check.rows[0].ledger,87);assert.equal(Math.floor(check.rows[0].version/10000),18);
 await scope(admin,async tx=>{
   for(const id of [owner,cashier])await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA','synthetic',now())",[id,id+'@example.invalid']);
   await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Pharmacy QA',$3,now()+interval '30 days')",[shop,'pharmqa-'+shop.slice(0,12),owner]);
   await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true)",[shop,owner,cashier]);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day')",[hash(token),owner,hash(cashierToken),cashier]);
   await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,$3,100,true,true,0,0,'PCS')",[shop,product,name]);
   await tx.query("UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1",[owner]);
   await tx.query("INSERT INTO pharmacy_product_controls(shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,regulatory_verified_at,enabled,approved_by,approved_at) VALUES($1,$2,'OTC','SYNTHETIC-QA-NOT-REGULATORY-APPROVAL',$3,now(),true,$3,now())",[shop,product,owner]);
   await tx.query("INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$2,true)",[shop,owner]);
   for(const [id,loc,code] of [[branchA,locA,'BR-A'],[branchB,locB,'BR-B']]){
    await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,$3,$3,$4)",[shop,id,code,owner]);
    await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$4,'SALEABLE',$5)",[shop,loc,id,code,owner]);
    await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,loc,product]);
   }
   await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'synthetic-zero-stock','qa-only')",[shop]);
   await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'QA Supplier',$3)",[shop,supplier,owner]);
 });
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 const grn=async(loc:string,batch:string,days:number,pieces:number)=>{
  const order=randomUUID(),line=randomUUID();
  await scope(admin,async tx=>{
   await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',$4,$5,$5,now())",[shop,order,supplier,pieces*100,owner]);
   await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,$6::bigint,$6::bigint,100,$7)",[shop,line,order,product,name,pieces,pieces*100]);
  });
  const expiresOn=new Date(Date.now()+days*86400000).toISOString().slice(0,10);
  const r=await send('POST','/purchases/'+order+'/receipts',{destinationLocationId:loc,reference:'Synthetic exact local pharmacy GRN',lines:[{purchaseOrderLineId:line,receivePacks:String(pieces),pharmacyBatch:{batchNumber:batch,expiresOn,sourceReference:'QA-LOT-'+batch+'-'+randomUUID()}}]});
  assert.equal(r.statusCode,201,r.body);
 };
 await grn(locB,'B-EARLIEST',100,6);await grn(locA,'A-EARLY',200,3);await grn(locA,'A-LATE',300,5);
 const read=await send('GET','/pharmacy/batches?productId='+product);assert.equal(read.statusCode,200,read.body);assert.equal(read.json().locationScoped,true);
 assert.deepEqual(read.json().batches.map((x:any)=>[x.batch_number,x.source_location_id,x.location_proven]),[['B-EARLIEST',locB,true],['A-EARLY',locA,true],['A-LATE',locA,true]]);
 assert.deepEqual(await facts(),{global:14,a:8,b:6,invoices:0,movements:3,events:3});pass('three immutable GRN lot+location sources, exact local and global stock, owner API');
 const bill=(loc:string,n:number)=>({sourceLocationId:loc,customer:{name:'Synthetic QA',phone:'01712345678'},lines:[{description:name,quantity:String(n),unitPriceMinor:100,productId:product}],payments:[{method:'MANUAL_BANK',amountMinor:100*n}]});
 const id=key(),r=await send('POST','/bills',bill(locA,4),id);assert.equal(r.statusCode,201,r.body);
 const beforeReplay=await facts();const replay=await send('POST','/bills',bill(locA,4),id);assert.equal(replay.statusCode,200,replay.body);assert.deepEqual(await facts(),beforeReplay);
 const evidence=await scope(appDb,tx=>tx.query("SELECT b.batch_number,e.pieces::int,m.location_id FROM pharmacy_batch_events e JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND e.kind='SALE' ORDER BY b.expires_on",[shop]));
 assert.deepEqual(evidence.rows,[{batch_number:'A-EARLY',pieces:3,location_id:locA},{batch_number:'A-LATE',pieces:1,location_id:locA}]);
 assert.deepEqual(beforeReplay,{global:10,a:4,b:6,invoices:1,movements:4,events:5});pass('location FEFO ignores earlier foreign lot, split lot evidence, canonical single sale and replay');
 const bad=await send('POST','/bills',bill(locA,5));assert.equal(bad.statusCode,409,bad.body);assert.deepEqual(await facts(),beforeReplay);pass('global stock cannot cover local shortage');
 await scope(admin,tx=>tx.query("UPDATE pharmacy_batches SET recalled=true WHERE shop_id=$1 AND batch_number='A-LATE'",[shop]));
 const held=await send('POST','/bills',bill(locA,1));assert.equal(held.statusCode,409,held.body);assert.deepEqual(await facts(),beforeReplay);
 const other=await send('POST','/bills',bill(locB,2));assert.equal(other.statusCode,201,other.body);assert.equal((await facts()).b,4);pass('recalled local batch blocked; approved separate location remains valid');
 const strip=randomUUID();
 await scope(admin,tx=>tx.query("INSERT INTO product_selling_units(id,shop_id,product_id,code,label,base_units_per_unit,retail_price_minor) VALUES($1,$2,$3,'STRIP','Strip',4,400)",[strip,shop,product]));
 await grn(locA,'A-SMALL1',350,3);await grn(locA,'A-SMALL2',360,3);
 const stripBill=(n:string,total:number)=>({sourceLocationId:locA,customer:{name:'Synthetic QA',phone:'01712345678'},lines:[{description:name,quantity:n,unitPriceMinor:400,productId:product,sellingUnitId:strip}],payments:[{method:'MANUAL_BANK',amountMinor:total}]});
 const prePack=await facts();
 const split=await send('POST','/bills',stripBill('1',400));assert.equal(split.statusCode,409,split.body);assert.deepEqual(await facts(),prePack);
 await grn(locA,'A-COMPLETE',400,8);
 const preFraction=await facts();
 const fraction=await send('POST','/bills',stripBill('0.5',200));assert.ok(fraction.statusCode>=400&&fraction.statusCode<500,fraction.body);assert.deepEqual(await facts(),preFraction);
 const whole=await send('POST','/bills',stripBill('2',800));assert.equal(whole.statusCode,201,whole.body);
 const packEvidence=await scope(appDb,tx=>tx.query("SELECT b.batch_number,e.pieces::int FROM pharmacy_batch_events e JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id WHERE e.shop_id=$1 AND e.kind='SALE' AND l.invoice_id=$2",[shop,whole.json().id]));
 assert.deepEqual(packEvidence.rows,[{batch_number:'A-COMPLETE',pieces:8}]);const postPack=await facts();assert.equal(postPack.a,preFraction.a-8);assert.equal(postPack.global,preFraction.global-8);pass('whole-unit FEFO skips incomplete lots, denies mixed and fractional packs, preserves exact original unit snapshot');
 const denied=await send('GET','/pharmacy/batches?productId='+product,undefined,key(),cashierToken);assert.equal(denied.statusCode,403,denied.body);
 const acl=await admin.query("SELECT has_function_privilege('ozzyl_app','g16_pharmacy_location_complete()','EXECUTE') app_exec,has_table_privilege('ozzyl_app','g16_pharmacy_lot_location','INSERT,UPDATE,DELETE') view_dml");
 assert.deepEqual(acl.rows[0],{app_exec:false,view_dml:false});
 await assert.rejects(scope(appDb,tx=>tx.query("UPDATE pharmacy_batches SET saleable_pieces=999 WHERE shop_id=$1 AND product_id=$2",[shop,product])));
 const count=await appDb.query("SELECT count(*)::int n FROM g16_pharmacy_lot_location");assert.equal(count.rows[0].n,0);
 pass('owner-only read, tenant RLS, no app stock or proof writer grant');
 console.log('PHARMACY_LOCATION_SUMMARY '+passed+'/'+passed+' PASS');
}finally{if(app)await app.close();await admin.end();await appDb.end();const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();}
