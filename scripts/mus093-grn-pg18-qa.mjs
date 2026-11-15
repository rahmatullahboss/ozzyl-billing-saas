import pg from 'pg';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
if(process.env.MUS_A00_PG18!=='1'||process.env.NODE_ENV==='production')
 throw Error('MUS093_GRN_QA_DISABLED');
const ownerUrl=new URL(process.env.DATABASE_OWNER_URL??'');
const appUrl=new URL(process.env.DATABASE_URL??'');
for(const uri of [ownerUrl,appUrl])
 if(uri.hostname!=='127.0.0.1'||uri.port!=='55558'||uri.pathname!=='/postgres'||
    uri.password||uri.search||uri.hash)throw Error('MUS093_DISPOSABLE_PG18_ONLY');
if(ownerUrl.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app')
 throw Error('MUS093_ROLE_INVALID');
const {buildApp}=await import('../src/app.js');
const owner=new pg.Client({connectionString:ownerUrl.toString()});
const rnd=()=>randomBytes(7).toString('hex');
const ok=(condition,msg)=>{if(!condition)throw Error('MUS093_FAIL '+msg);};
let app,passes=0;const pass=s=>{passes++;console.log('PASS '+s);};
async function tenant(label){
 const id=(await owner.query(
   "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,'!QA_ONLY!',now()) RETURNING id",
   [label+rnd()+'@example.invalid',label])).rows[0].id;
 const shop=(await owner.query(
   "INSERT INTO shops(slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) VALUES($1,$2,$3,now()+interval '30 days',true) RETURNING id",
   ['mus093-'+rnd(),label,id])).rows[0].id;
 await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,id]);
 const token=randomBytes(32).toString('base64url');
 await owner.query(
   "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
   [createHash('sha256').update(token).digest('hex'),id]);
 return {shop,id,cookie:'ozzyl_session='+token};
}
async function api(method,url,cookie,payload,key){
 return app.inject({method,url,headers:{cookie,'x-ozzyl-client':'1',
  ...(key?{'idempotency-key':key}:{})},
  ...(payload===undefined?{}:{payload})});
}
async function send(t,method,route,payload,key){
 return api(method,'/api/shops/'+t.shop+route,t.cookie,payload,key);
}
const dateFromNow=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
try{
 await owner.connect();app=await buildApp();await app.ready();
 const a=await tenant('GRN A'),b=await tenant('GRN B');
 const medicine=(await owner.query(
  "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,track_stock,stock_on_hand,unit_code) VALUES($1,'Synthetic QA tablets',$2,1000,true,0,'PCS') RETURNING id",
  [a.shop,'LOT-'+rnd()])).rows[0].id;
 const ordinary=(await owner.query(
  "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,track_stock,stock_on_hand,unit_code) VALUES($1,'Regular SKU',$2,1000,true,0,'PCS') RETURNING id",
  [a.shop,'REG-'+rnd()])).rows[0].id;
 await owner.query('UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1',[a.id]);
 await owner.query(
   `INSERT INTO pharmacy_product_controls
     (shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,
      regulatory_verified_at,enabled,approved_by,approved_at)
     VALUES($1,$2,'OTC','SYNTHETIC-QA-NOT-DGDA',$3,now(),true,$3,now())`,
   [a.shop,medicine,a.id]);
 await owner.query(
   "INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$2,true)",
   [a.shop,a.id]);
  // Legacy batch receiving must never manufacture original GRN provenance.
  const oldStockIn=await send(a,'POST','/pharmacy/products/'+medicine+'/batches/receive',{
    batchNumber:'NO-SUPPLIER-GRN',expiresOn:dateFromNow(180),receivedPieces:9,
    receiptEvidenceReference:'MERCHANT-NON-GRN-EVIDENCE',
    reason:'Must require original supplier GRN'
  },randomUUID());
  ok(oldStockIn.statusCode===409&&oldStockIn.json().code==='PHARMACY_SUPPLIER_GRN_REQUIRED',
    'standalone pharmacy stock-in rejected '+oldStockIn.statusCode+' '+oldStockIn.body);
  const blockedLot=await owner.query(
    'SELECT count(*)::int AS n FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2',
    [a.shop,medicine]);
  ok(blockedLot.rows[0].n===0,'unprovenanced original batch was not created');
  pass('legacy_stock_in_does_not_bypass_supplier_grn');

 const supp=await send(a,'POST','/suppliers',{
  name:'Supplier '+rnd(),phone:'01712345678',contact:null,address:null});
 ok(supp.statusCode===201,'supplier registration '+supp.statusCode+' '+supp.body);
 const supplierId=supp.json().supplier.id;
 const po=await send(a,'POST','/purchases',{
  supplierId,reference:'MUS093-TEST-PO',note:null,
  lines:[{productId:medicine,packageLabel:'12 Tablet Strip',packQuantity:'2',
    contentQuantity:'12',unitCostMinor:12000}]
 },randomUUID());
 ok(po.statusCode===201,'create pharmacy PO '+po.statusCode+' '+po.body);
 const orderId=po.json().orderId;
 const details=await send(a,'GET','/purchases/'+orderId);
 ok(details.statusCode===200,'PO read');
 const poLine=details.json().order.lines[0].purchaseOrderLineId;
 const confirmed=await send(a,'POST','/purchases/'+orderId+'/confirm',{});
 ok(confirmed.statusCode===200,'PO confirmation '+confirmed.body);
 pass('original_supplier_purchase_order');
 const root='/purchases/'+orderId+'/receipts';
 const without=await send(a,'POST',root,{
   reference:'MUS093-MISSING',lines:[{purchaseOrderLineId:poLine,receivePacks:'1'}]
 },randomUUID());
 ok(without.statusCode===422&&without.json().code==='PHARMACY_GRN_ORIGINAL_BATCH_REQUIRED',
   'mandatory original pharmacy lot missing '+without.statusCode+' '+without.body);
 const today=new Date().toISOString().slice(0,10);
 const expired=await send(a,'POST',root,{
  reference:'MUS093-EXPIRED',lines:[{purchaseOrderLineId:poLine,receivePacks:'1',
    pharmacyBatch:{batchNumber:'OLD-LOT',expiresOn:today,sourceReference:'EXPIRY-QA-'+rnd()}}]
 },randomUUID());
 ok(expired.statusCode===422,'expired medicine receipt rejected');
 const afterReject=(await owner.query('SELECT stock_on_hand::int AS n FROM catalog_products WHERE id=$1',[medicine])).rows[0].n;
 ok(afterReject===0,'no stock on rejected receiving');
 pass('GRN_mandatory_expiry_failure_atomic');
 const firstBody={reference:'MUS093-GRN-LOT-ONE',lines:[{
  purchaseOrderLineId:poLine,receivePacks:'1',
  pharmacyBatch:{batchNumber:'LOT-OLDER',expiresOn:dateFromNow(180),
    sourceReference:'SUPPLIER-LOT-OLD-'+rnd()}}]};
 const key=randomUUID();
 const first=await send(a,'POST',root,firstBody,key);
 ok(first.statusCode===201,'first GRN '+first.statusCode+' '+first.body);
 const replay=await send(a,'POST',root,firstBody,key);
 ok(replay.statusCode===200&&replay.json().receiptId===first.json().receiptId,
   'same supplier GRN replay once');
 const second=await send(a,'POST',root,{
  reference:'MUS093-GRN-LOT-TWO',lines:[{purchaseOrderLineId:poLine,receivePacks:'1',
   pharmacyBatch:{batchNumber:'LOT-NEWER',expiresOn:dateFromNow(360),
    sourceReference:'SUPPLIER-LOT-NEW-'+rnd()}}]
 },randomUUID());
 ok(second.statusCode===201,'second GRN '+second.statusCode+' '+second.body);
 const balances=await owner.query(
  `SELECT b.id,b.batch_number,b.saleable_pieces::int AS pieces,
    b.purchase_receipt_line_id AS receipt_source
   FROM pharmacy_batches b WHERE b.shop_id=$1 AND b.product_id=$2
   ORDER BY expires_on,id`,[a.shop,medicine]);
 ok(balances.rows.length===2&&balances.rows.every(x=>x.pieces===12&&x.receipt_source),
   'two original supplier GRN-bound lot rows');
 const grn=await owner.query(
  `SELECT count(*)::int AS n FROM pharmacy_batch_events e
   JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
   WHERE e.shop_id=$1 AND e.product_id=$2 AND e.kind='RECEIVE'
    AND m.kind='PURCHASE' AND m.purchase_receipt_line_id IS NOT NULL`,
   [a.shop,medicine]);
 ok(grn.rows[0].n===2,'exact parent purchase movement and lot event identity');
 pass('two_real_GRNs_one_stock_ledger_idempotent_and_source_locked');
 const sale=await send(a,'POST','/bills',{
   customer:null,lines:[{description:'Synthetic QA tablets',quantity:'15',
     unitPriceMinor:1000,productId:medicine}],
   payments:[{method:'CASH',amountMinor:15000}]
 },randomUUID());
 ok(sale.statusCode===201,'FEFO sale after PO receiving '+sale.statusCode+' '+sale.body);
 const sold=await owner.query(
  `SELECT batch_number,saleable_pieces::int AS n FROM pharmacy_batches
   WHERE shop_id=$1 AND product_id=$2 ORDER BY expires_on,id`,[a.shop,medicine]);
 ok(sold.rows[0].n===0&&sold.rows[1].n===9,
  'FEFO debited 12 oldest and 3 newest from 24');
 pass('GRN_original_batches_support_real_invoice_FEFO');
 const unrelated=await owner.query(
  'SELECT count(*)::int AS n FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2',
  [a.shop,ordinary]);
 ok(unrelated.rows[0].n===0,'ordinary catalog unaffected');
 const foreign=await send(b,'POST',root,firstBody,randomUUID());
 ok([403,404].includes(foreign.statusCode),'foreign-shop stock purchase denied '+foreign.statusCode+' '+foreign.body);
 pass('foreign_tenant_denied_normal_SKU_untouched');
 console.log(JSON.stringify({status:'MUS093_GRN_HTTP_PG18_PASS',groups:passes}));
}catch(e){console.error('MUS093_GRN_HTTP_PG18_FAIL',String(e.code||'ERROR'),
 String(e.message||e).slice(0,2600));process.exitCode=1;}
finally{await app?.close().catch(()=>{});await owner.end().catch(()=>{});}
