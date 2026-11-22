/** Digital invoice pharmacy read/print parity. Synthetic data, fresh local PG18 only. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('DISPOSABLE_ONLY');
assert.equal(process.env.AGENT_E_DIGITAL_INVOICE_QA,'YES');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:'postgres://postgres@'+target,DATABASE_URL:'postgres://ozzyl_app@'+target,G16_DATABASE_URL:'postgres://g16_writer@'+target,DATABASE_APP_PASSWORD:'qa',APP_ORIGIN:'http://127.0.0.1:5175',OZZYL_G16_RUNTIME_ENABLED:'true',ENABLE_MUS04_PHARMACY:'true',OZZYL_MULTI_UNIT_SELLING_ENABLED:'true',OZZYL_CUSTOMER_INVOICE_ENABLED:'true'});
const admin=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL});
const [shop,owner,verifier,product,branch,loc,supplier]=Array.from({length:7},()=>randomUUID());
const token=randomUUID()+randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
const scope=async(fn:(tx:pg.PoolClient)=>Promise<void>)=>{const tx=await admin.connect();try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);await fn(tx);await tx.query('COMMIT');}catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}};
try{
 const db=(await admin.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regprocedure('public.g16_pharmacy_supplier_return_complete()') IS NOT NULL AS ready")).rows[0];
 assert.equal(db.db,'g16qa');assert.equal(Math.floor(db.v/10000),18);assert.equal(db.ledger,87);assert.equal(db.ready,true);
 await scope(async tx=>{
  for(const id of [owner,verifier])await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','synthetic',now())",[id,id+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic Pharmacy QA',$3,now()+interval '30 days')",[shop,'digitpharm-'+shop.slice(0,12),owner]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),owner]);
  await tx.query("INSERT INTO commerce_shop_capabilities(shop_id,capability,enabled,version,changed_by,change_reason) VALUES($1,'DIGITAL_INVOICE',true,1,$2,'Disposable invoice test')",[shop,owner]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,'Synthetic medicine',100,true,true,0,0,'PCS')",[shop,product]);
  await tx.query("UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1",[verifier]);
  await tx.query("INSERT INTO pharmacy_product_controls(shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,regulatory_verified_at,enabled,approved_by,approved_at) VALUES($1,$2,'OTC','SYNTHETIC-QA-ONLY',$3,now(),true,$3,now())",[shop,product,verifier]);
  const req=await tx.query("INSERT INTO pharmacy_operator_verification_requests(shop_id,operator_user_id,requested_by,credential_reference) VALUES($1,$2,$2,'SYNTHETIC QA CREDENTIAL') RETURNING id",[shop,owner]);
  await tx.query("UPDATE pharmacy_operator_verification_requests SET status='VERIFIED',verified_by=$3,verified_at=now(),authority_reference='SYNTHETIC QA REGULATOR' WHERE shop_id=$1 AND id=$2",[shop,req.rows[0].id,verifier]);
  await tx.query("INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$3,true)",[shop,owner,verifier]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'QA','QA branch',$3)",[shop,branch,owner]);
  await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'QA','QA shelf','SALEABLE',$4)",[shop,loc,branch,owner]);
  await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,loc,product]);
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'synthetic-zero-stock','qa-only')",[shop]);
  await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'Synthetic supplier',$3)",[shop,supplier,owner]);
 });
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 const send=(method:'GET'|'POST',path:string,payload?:object)=>app!.inject({method,url:'/api/shops/'+shop+path,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':randomUUID()},...(payload?{payload}:{})});
 const expectBatch=[];
 for(const [batch,pieces,days] of [['DIGITAL-LOT-A',3,90],['DIGITAL-LOT-B',5,180]] as const){
  const order=randomUUID(),line=randomUUID(),expiresOn=new Date(Date.now()+days*86400000).toISOString().slice(0,10);
  await scope(async tx=>{
   await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',$4,$5,$5,now())",[shop,order,supplier,pieces*75,owner]);
   await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'Synthetic medicine','PCS','Piece',1,$5::bigint,$5::bigint,75,$6)",[shop,line,order,product,pieces,pieces*75]);
  });
  const g=await send('POST','/purchases/'+order+'/receipts',{destinationLocationId:loc,reference:'Synthetic digital invoice lot',lines:[{purchaseOrderLineId:line,receivePacks:String(pieces),pharmacyBatch:{batchNumber:batch,expiresOn,manufacturer:'Maker '+batch,sourceReference:'QA-'+batch}}]});
  assert.equal(g.statusCode,201,g.body);expectBatch.push({batchNumber:batch,expiresOn,manufacturer:'Maker '+batch,soldBase:batch.endsWith('A')?'3':'1'});
 }
 const sale=await send('POST','/bills',{sourceLocationId:loc,customer:{name:'Synthetic customer',phone:'01700000000'},lines:[{description:'Synthetic medicine',quantity:'4',unitPriceMinor:100,productId:product}],payments:[{method:'MANUAL_BANK',amountMinor:400}]});
 assert.equal(sale.statusCode,201,sale.body);
 const invoice=sale.json().id;
 const receipt=await send('GET','/bills/'+invoice+'/receipt');assert.equal(receipt.statusCode,200,receipt.body);
 assert.deepEqual(receipt.json().lines[0].originalBatches.map(({handoverId,...b}:any)=>b).sort((a:any,b:any)=>a.batchNumber.localeCompare(b.batchNumber)),expectBatch);
 const issued=await send('POST','/bills/'+invoice+'/customer-link',{ttlDays:1});assert.equal(issued.statusCode,201,issued.body);
 const capability=new URL(issued.json().url).hash.slice(1);
 const viewed=await app.inject({method:'POST',url:'/api/public/customer-invoices/'+shop+'/view',headers:{'x-ozzyl-client':'1'},payload:{token:capability}});
 assert.equal(viewed.statusCode,200,'synthetic invoice link read');assert.match(String(viewed.headers['cache-control']),/no-store/);
 const doc=viewed.json();assert.deepEqual(doc.invoice.lines[0].originalBatches.sort((a:any,b:any)=>a.batchNumber.localeCompare(b.batchNumber)),expectBatch);
 assert.equal(doc.invoice.totalMinor,400);assert.equal(doc.current.outstandingMinor,0);
 const {customerInvoicePdfLines}=await import('../web/customer-invoice-pdf.js');
 for(const lang of ['bn','en'] as const){const output=customerInvoicePdfLines(doc,lang).map(v=>v.label).join(' ');assert.ok(output.includes('DIGITAL-LOT-A')&&output.includes('DIGITAL-LOT-B')&&output.includes('Maker DIGITAL-LOT-A'));}
 // Verify the public receipt cannot be reopened after the merchant revokes it.
 const revoke=await send('POST','/bills/'+invoice+'/customer-link/revoke',{});
 assert.equal(revoke.statusCode,200,revoke.body);
 assert.equal(revoke.json().revoked,true);
 const revoked=await app.inject({method:'POST',url:'/api/public/customer-invoices/'+shop+'/view',headers:{'x-ozzyl-client':'1'},payload:{token:capability}});
 assert.equal(revoked.statusCode,404);
 assert.equal(JSON.stringify(revoked.json()).includes('DIGITAL-LOT-A'),false);
 const merchant=await send('GET','/bills/'+invoice+'/receipt');
 assert.equal(merchant.statusCode,200,merchant.body);
 assert.deepEqual(merchant.json().lines[0].originalBatches.map(({handoverId,...b}:any)=>b).sort((a:any,b:any)=>a.batchNumber.localeCompare(b.batchNumber)),expectBatch);
 console.log('PHARMACY_DIGITAL_INVOICE_PG18_PASS original GRN + two-batch FEFO sale + authorized receipt + customer link + BN/EN PDF labels + revoke isolation, no internal identifiers');
}finally{await app?.close();await admin.end();const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();}
