import pg from 'pg';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
if(process.env.MUS_A00_PG18!=='1'||process.env.NODE_ENV==='production')
 throw Error('MUS04_PHARMACY_API_QA_DISABLED');
const ownerUrl=new URL(process.env.DATABASE_OWNER_URL??'');
const appUrl=new URL(process.env.DATABASE_URL??'');
for(const u of [ownerUrl,appUrl])
 if(u.hostname!=='127.0.0.1'||u.port!=='55519'||u.pathname!=='/mus04_pharm_cert_20261115'||
 u.password||u.search||u.hash)throw Error('MUS04_PHARMACY_API_DISPOSABLE_ONLY');
if(ownerUrl.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app')
 throw Error('MUS04_QA_ROLES_INVALID');
const {buildApp}=await import('../src/app.js');
const owner=new pg.Client({connectionString:ownerUrl.toString()});
const rnd=()=>randomBytes(8).toString('hex');
const check=(v,msg)=>{if(!v)throw Error('PHARMACY_API_QA_FAIL '+msg);};
let app,count=0;
const pass=msg=>{count++;console.log('PASS '+msg);};
async function tenant(label){
 const u=(await owner.query(
  "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,'!QA_ONLY!',now()) RETURNING id",
  [label+'-'+rnd()+'@example.invalid',label])).rows[0].id;
 const s=(await owner.query(
  "INSERT INTO shops(slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) VALUES($1,$2,$3,now()+interval '30 days',true) RETURNING id",
  ['pharm-'+rnd(),label,u])).rows[0].id;
 await owner.query(
  "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
  [s,u]);
 const token=randomBytes(32).toString('base64url');
 await owner.query(
  "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '45 minutes')",
  [createHash('sha256').update(token).digest('hex'),u]);
 return {shop:s,user:u,cookie:'ozzyl_session='+token};
}
async function call(method,url,cookie,payload,idem){
 return app.inject({method,url,headers:{cookie,'x-ozzyl-client':'1',
  ...(idem?{'idempotency-key':idem}:{})},
  ...(payload===undefined?{}:{payload})});
}
async function stock(shop,product){
 const p=await owner.query(
   'SELECT stock_on_hand::int AS n FROM catalog_products WHERE shop_id=$1 AND id=$2',
   [shop,product]);
 return p.rows[0].n;
}
try{
 await owner.connect();await owner.query('BEGIN');
 const a=await tenant('Pharmacy A'),b=await tenant('Pharmacy B');
 await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
 const product=(await owner.query(
   "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'QA Synthetic OTC Tablets',$2,300,'PCS',true,0) RETURNING id",
   [a.shop,'PHARMA-'+rnd()])).rows[0].id;
 await owner.query('UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1',[a.user]);
 await owner.query(
   `INSERT INTO pharmacy_product_controls
    (shop_id,product_id,legal_class,regulatory_reference,
     regulatory_verified_by,regulatory_verified_at,enabled,approved_by,approved_at)
    VALUES($1,$2,'OTC','DISPOSABLE-PG18-QA-NO-REAL-DGDA',$3,now(),true,$3,now())`,
   [a.shop,product,a.user]);
 await owner.query(
   'INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$2,true)',
   [a.shop,a.user]);
 const unverified=(await owner.query(
   "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'QA Unverified Medicine',$2,500,'PCS',true,5) RETURNING id",
   [a.shop,'NOT-APPROVED-'+rnd()])).rows[0].id;
 await owner.query(
   'INSERT INTO pharmacy_product_controls(shop_id,product_id) VALUES($1,$2)',
   [a.shop,unverified]);
 await owner.query('COMMIT');
 app=await buildApp();await app.ready();
 const base='/api/shops/'+a.shop+'/pharmacy';
 const future=new Date(Date.now()+180*86400000).toISOString().slice(0,10);
 const future2=new Date(Date.now()+360*86400000).toISOString().slice(0,10);
 async function receive(batch,expires,pieces,key,reference='VERIFIED-SOURCE-QA-'+batch+'-'+rnd()){
  return call('POST',base+'/products/'+product+'/batches/receive',a.cookie,{
    batchNumber:batch,expiresOn:expires,receivedPieces:pieces,
    receiptEvidenceReference:reference,
    reason:'Synthetic owner verified receiving'
  },key);
 }
 const k='MUS4RECEIVE_'+rnd()+rnd();
 const oldEvidence='VERIFIED-SOURCE-QA-LOT-OLD-'+rnd();
 const old=await receive('LOT-OLD',future,12,k,oldEvidence);
 check(old.statusCode===201,'old lot receipt '+old.statusCode+' '+old.body);
 const oldReplay=await receive('LOT-OLD',future,12,k,oldEvidence);
 check(oldReplay.statusCode===200&&oldReplay.json().batchId===old.json().batchId,
  'exact same batch receipt idempotent replay');
 const replay=await call('POST',base+'/products/'+product+'/batches/receive',a.cookie,{
   batchNumber:'LOT-OLD',expiresOn:future,receivedPieces:12,
   receiptEvidenceReference:'DUPLICATE-OTHER-EVIDENCE',reason:'New conflict'
 },k);
 check(replay.statusCode===409,'idempotency key tamper blocked');
 const newer=await receive('LOT-NEW',future2,6,'MUS4RECEIVE_'+rnd()+rnd());
 check(newer.statusCode===201,'new lot receipt '+newer.statusCode+' '+newer.body);
 check(await stock(a.shop,product)===18,'two original lots canonical increase');
 const rows=await call('GET',base+'/batches?productId='+product,a.cookie);
 check(rows.statusCode===200&&rows.json().batches.length===2,'owner read two batches');
 const denied=await call('GET',base+'/batches',b.cookie);
 check(denied.statusCode===403,'other merchant denied');
 pass('authenticated_batch_receipt_and_owner_tenant_control');
 const billed=await call('POST','/api/shops/'+a.shop+'/bills',a.cookie,{
  customer:null,lines:[{description:'QA Synthetic OTC Tablets',quantity:'15',
    unitPriceMinor:300,productId:product}],
  payments:[{method:'CASH',amountMinor:4500}]
 },'MUS4PHARMASALE_'+rnd()+rnd());
 check(billed.statusCode===201,'OTC sale '+billed.statusCode+' '+billed.body);
 check(await stock(a.shop,product)===3,'sale debits 15 original pieces');
 const snapshots=await owner.query(
  `SELECT batch_number,saleable_pieces::int AS onhand
   FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2 ORDER BY expires_on,id`,
  [a.shop,product]);
 check(snapshots.rows[0].onhand===0&&snapshots.rows[1].onhand===3,
  '12 old lot plus 3 new lot; no blending');
 pass('real_HTTP_invoice_transaction_FEFO_across_two_lots');
 const forged=await call('POST','/api/shops/'+a.shop+'/bills',a.cookie,{
  customer:null,lines:[{description:'QA Unverified Medicine',quantity:'1',
    unitPriceMinor:500,productId:unverified}],
  payments:[{method:'CASH',amountMinor:500}]
 },'MUS4UNVERIFIED_'+rnd()+rnd());
 check(forged.statusCode===403&&forged.json().code==='PHARMACY_REGULATORY_APPROVAL_MISSING',
  'unapproved medicine denied with accurate 403, not a server error');
 check(await stock(a.shop,unverified)===5,'unapproved medicine no stock mutation');
 pass('unverified_medicine_standard_POS_checkout_fails_closed');
 const receipt=await call('POST','/api/shops/'+a.shop+'/bills/'+billed.json().id+
   '/refund',a.cookie,{
  confirmed:true,reason:'Inspected synthetic OTC return',
  method:'CASH',expectedAmountMinor:4500
 },randomUUID());
 check(receipt.statusCode===201,'pharmacy full refund '+receipt.statusCode+' '+receipt.body);
 check(await stock(a.shop,product)===18,'return restores physical stock');
 const returned=await owner.query(
  `SELECT saleable_pieces::int AS saleable,
    quarantined_pieces::int AS quarantined
   FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2 ORDER BY expires_on,id`,
  [a.shop,product]);
 check(returned.rows[0].quarantined===12&&returned.rows[1].quarantined===3&&
  returned.rows[1].saleable===3,'original lot source mapped into quarantine');
 pass('real_HTTP_refund_original_batch_quarantine_no_resell');
 console.log(JSON.stringify({status:'MUS04_PHARMACY_HTTP_PG18_PASS',checks:count}));
}catch(e){
 console.error('MUS04_PHARMACY_HTTP_PG18_FAIL',
  String(e.code??'ERROR'),String(e.message??e).slice(0,2300));process.exitCode=1;
}finally{
 await app?.close().catch(()=>{});
 await owner.query('ROLLBACK').catch(()=>{});
 await owner.end().catch(()=>{});
}
