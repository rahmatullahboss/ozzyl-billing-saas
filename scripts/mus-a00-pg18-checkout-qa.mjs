/**
 * A00 multi-unit authenticated checkout QA, *disposable PG18 only*.
 * Run only against the dedicated, newly created local 127.0.0.1:55499
 * disposable PostgreSQL container. NEVER point at existing/local-live databases.
 */
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

if(process.env.MUS_A00_PG18!=='1'||process.env.NODE_ENV==='production')
  throw Error('MUS_A00_QA_NOT_OPTED_IN');
const own=new URL(process.env.DATABASE_OWNER_URL??'');
const appUrl=new URL(process.env.DATABASE_URL??'');
for(const u of [own,appUrl]){
  if(u.hostname!=='127.0.0.1'||u.port!=='55499'||u.pathname!=='/postgres'||
     u.password||u.search||u.hash)
    throw Error('MUS_A00_QA_DISPOSABLE_LOCAL_ONLY');
}
if(own.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app')
  throw Error('MUS_A00_QA_ROLE_INVALID');

const {buildApp}=await import('../src/app.js');
const owner=new pg.Client({connectionString:own.toString()});
const client=new pg.Client({connectionString:appUrl.toString()});
const checks=[];
let server;
function verify(value,label){if(!value)throw Error('QA_FAILED '+label);}
function pass(label){checks.push(label);console.log('PASS '+label);}
async function query(sql,args=[]){return owner.query(sql,args);}
async function newShop(label){
  const email='mus-a00-'+label+'-'+randomBytes(7).toString('hex')+'@example.invalid';
  const user=(await query(
    "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,'!QA_ONLY!',now()) RETURNING id",
    [email,'A00 '+label])).rows[0].id;
  const shop=(await query(
    "INSERT INTO shops(slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) VALUES($1,$2,$3,now()+interval '30 days',true) RETURNING id",
    ['mus-a00-'+label+'-'+randomBytes(7).toString('hex'),'MUS A00 '+label,user])).rows[0].id;
  await query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
  return {user,shop};
}
async function authCookie(user){
  const key=randomBytes(32).toString('base64url');
  await query(
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '45 minutes')",
    [createHash('sha256').update(key).digest('hex'),user]);
  return 'ozzyl_session='+key;
}
async function request(method,url,cookie,payload,headers={}){
  return server.inject({method,url,headers:{'x-ozzyl-client':'1',cookie,...headers},
    ...(payload===undefined?{}:{payload})});
}
try{
  await owner.connect();await client.connect();
  const v=await query('SHOW server_version_num');
  verify(Number(v.rows[0].server_version_num)>=180000,'native PG18');
  const migrated=await query("SELECT count(*)::int AS n FROM schema_migrations WHERE filename IN ('087_product_selling_unit_profiles.sql','088_invoice_selling_unit_snapshots.sql')");
  verify(migrated.rows[0].n===2,'both integrated migrations recorded');
  const roles=await query("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'");
  verify(roles.rows.length===1&&!roles.rows[0].rolsuper&&!roles.rows[0].rolbypassrls,'non-super app role');
  server=await buildApp();await server.ready();
  const a=await newShop('owner'),b=await newShop('foreign');
  const cashier=(await query(
    "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,'A00 Cashier','!QA_ONLY!',now()) RETURNING id",
    ['mus-cashier-'+randomBytes(8).toString('hex')+'@example.invalid'])).rows[0].id;
  await query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[a.shop,cashier]);
  const ownerCookie=await authCookie(a.user),cashierCookie=await authCookie(cashier),otherCookie=await authCookie(b.user);
  const product=(await query(
    "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'Soap','A00-SOAP',1500,'PCS',true,240) RETURNING id",
    [a.shop])).rows[0].id;
  const catalog='/api/shops/'+a.shop+'/retail/products/'+product+'/selling-units';
  const addUnit=async(code,label,factor,price,parent,barcode)=>{
    const result=await request('POST',catalog,ownerCookie,{
      code,label,baseUnitsPerUnit:factor,retailPriceMinor:price,
      wholesalePriceMinor:'12000',wholesaleMinQuantity:'5',
      parentCode:parent,barcode,active:true});
    verify(result.statusCode===201,'add '+code+' HTTP '+result.statusCode+' '+result.body);
    return result.json().unit.id;
  };
  const boxId=await addUnit('BOX','Box','12','13000','PCS','MUS_A00_BOX');
  const cartonId=await addUnit('CARTON','Carton','120','125000','BOX','MUS_A00_CARTON');
  const quote=await request('GET','/api/shops/'+a.shop+'/selling-units/quote?'+
    new URLSearchParams({productId:product,unitId:boxId,quantity:'1',priceMode:'RETAIL'}),
    ownerCookie);
  verify(quote.statusCode===200,'authoritative quote '+quote.statusCode+' '+quote.body);
  verify(quote.json().sellingUnitPriceMinor==='13000'&&quote.json().baseStockUnits==='12',
    'server quote base 12 and independent price');
  pass('authenticated_server_unit_quote');
  const payload={customer:null,lines:[
    {description:'Soap',quantity:'1',unitPriceMinor:125000,productId:product,sellingUnitId:cartonId},
    {description:'Soap',quantity:'1',unitPriceMinor:13000,productId:product,sellingUnitId:boxId},
    {description:'Soap',quantity:'3',unitPriceMinor:1500,productId:product}
  ],payments:[{method:'CASH',amountMinor:142500}]};
  const billUrl='/api/shops/'+a.shop+'/bills';
  const idemKey='MUSA00_'+randomBytes(18).toString('hex');
  const bill=await request('POST',billUrl,ownerCookie,payload,{'idempotency-key':idemKey});
  verify([200,201].includes(bill.statusCode),'actual invoice POST '+bill.statusCode+' '+bill.body);
  const invoiceId=bill.json().id;
  const stock=await query('SELECT stock_on_hand::int AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shop,product]);
  verify(stock.rows[0].stock===105,'135 deducted from 240');
  const lines=await query(
    'SELECT selling_unit_code,selling_factor::text AS factor,base_stock_units::text AS base,selling_unit_price_minor::text AS amount FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no',
    [a.shop,invoiceId]);
  verify(lines.rows.length===3&&
    lines.rows[0].selling_unit_code==='CARTON'&&lines.rows[0].base==='120'&&lines.rows[0].amount==='125000'&&
    lines.rows[1].selling_unit_code==='BOX'&&lines.rows[1].base==='12'&&lines.rows[1].amount==='13000'&&
    lines.rows[2].selling_unit_code===null,'immutable selected/legacy invoice snapshots');
  pass('pg18_checkout_135_base_units_and_exact_snapshots');
  const repeat=await request('POST',billUrl,ownerCookie,payload,{'idempotency-key':idemKey});
  verify(repeat.statusCode===200&&repeat.json().id===invoiceId,'idempotency response');
  const repeatStock=await query('SELECT stock_on_hand::int AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shop,product]);
  verify(repeatStock.rows[0].stock===105,'no duplicate stock movement');
  pass('idempotent_invoice_replay_stock_conservation');
  const receipt=await request('GET',billUrl+'/'+invoiceId+'/receipt',ownerCookie);
  verify(receipt.statusCode===200,'historical receipt '+receipt.statusCode+' '+receipt.body);
  verify(receipt.json().lines[0].sellingUnitCode==='CARTON'&&
    receipt.json().lines[0].sellingQuantity==='1.000'&&
    receipt.json().lines[0].sellingUnitPriceMinor==='125000','receipt keeps original selected UOM and price '+JSON.stringify(receipt.json().lines[0]));
  pass('immutable_receipt_snapshot_read');
  const denyPayload={customer:null,lines:[{description:'Soap',quantity:'5',unitPriceMinor:12000,
    productId:product,sellingUnitId:boxId,sellingPriceMode:'WHOLESALE'}],
    payments:[{method:'CASH',amountMinor:60000}]};
  const denied=await request('POST',billUrl,cashierCookie,denyPayload,
    {'idempotency-key':'MUSA00_DENY_'+randomBytes(18).toString('hex')});
  verify(denied.statusCode===403,'cashier wholesale forbidden '+denied.statusCode+' '+denied.body);
  const stale=await request('POST',billUrl,ownerCookie,{
    customer:null,lines:[{description:'Soap',quantity:'1',unitPriceMinor:1,
      productId:product,sellingUnitId:boxId}],payments:[{method:'CASH',amountMinor:1}]},
    {'idempotency-key':'MUSA00_STALE_'+randomBytes(18).toString('hex')});
  verify(stale.statusCode>=400,'client cannot force fake box price');
  const foreign=await request('GET','/api/shops/'+a.shop+'/selling-units/quote?'+
    new URLSearchParams({productId:product,unitId:boxId,quantity:'1'}),otherCookie);
  verify(foreign.statusCode===403,'foreign shop member blocked');
  const afterDenied=await query('SELECT stock_on_hand::int AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shop,product]);
  verify(afterDenied.rows[0].stock===105,'denied attempts have no stock effect');
  pass('no_unauthorized_wholesale_stale_price_or_cross_shop');
  const voided=await request('POST',billUrl+'/'+invoiceId+'/void',ownerCookie,{reason:'Local QA void'});
  verify(voided.statusCode===200,'owner void '+voided.statusCode+' '+voided.body);
  const restore=await query('SELECT stock_on_hand::int AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shop,product]);
  verify(restore.rows[0].stock===240,'void returns original base 135 exactly');
  pass('void_restores_original_135_units');
  // Native PG18 tracked-order reservation, partial handover, received return,
  // and replay must all use the ORIGINAL per-line selling factor.
  const day=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
  const future=new Date(Date.now()+14*86400_000).toISOString().slice(0,10);
  const orderCreate={
    customer:{name:'Local QA Buyer',phone:'01712345678',address:null,note:null},
    lines:[
      {description:'Soap',quantity:'1',unitPriceMinor:13000,productId:product,
        requiresDelivery:true,sellingUnitId:boxId},
      {description:'Soap',quantity:'1',unitPriceMinor:125000,productId:product,
        requiresDelivery:true,sellingUnitId:cartonId}
    ],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:future,
    initialPayments:[],deliveryNote:null
  };
  const orderUrl='/api/shops/'+a.shop+'/orders';
  const tracked=await request('POST',orderUrl,ownerCookie,orderCreate,
    {'idempotency-key':'MUSA00_ORDER_'+randomBytes(18).toString('hex')});
  verify(tracked.statusCode===201,'tracked-create '+tracked.statusCode+' '+tracked.body);
  const trackedId=tracked.json().order?.invoiceId;
  verify(trackedId,'returned tracked order identity');
  const reserved=await query(
    'SELECT stock_on_hand::int AS stock,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,product]);
  verify(reserved.rows[0].stock===240&&reserved.rows[0].reserved===132,
    'tracked box+carton reserve 12+120 base units');
  const trackedLines=await query(
    'SELECT id,selling_unit_code,base_stock_units::text AS base FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no',
    [a.shop,trackedId]);
  verify(trackedLines.rows.length===2&&trackedLines.rows[0].base==='12'&&
    trackedLines.rows[1].base==='120','tracked frozen UOM snapshots');
  pass('tracked_credit_reservation_132_base_units');
  const boxLine=trackedLines.rows[0].id;
  const h=await request('POST',orderUrl+'/'+trackedId+'/handovers',ownerCookie,
    {items:[{invoiceLineId:boxLine,quantity:'1'}],handedOverOn:day,recipientName:'Local QA Buyer'},
    {'idempotency-key':'MUSA00_HANDOVER_'+randomBytes(18).toString('hex')});
  verify([200,201].includes(h.statusCode),'tracked box handover '+h.statusCode+' '+h.body);
  const delivered=await query(
    'SELECT stock_on_hand::int AS stock,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,product]);
  verify(delivered.rows[0].stock===228&&delivered.rows[0].reserved===120,
    'handover consumes one box 12, keeps reserved carton 120');
  pass('tracked_partial_handover_12_base_units');
  const returnUrl=orderUrl+'/'+trackedId+'/returns';
  const returnedItem={invoiceLineId:boxLine,quantity:'1',receivedQuantity:'1',
    inspected:true,restockable:true};
  const preview=await request('POST',returnUrl+'/preview',ownerCookie,
    {scope:'PARTIAL_ITEMS',items:[returnedItem],refundAmountMinor:0});
  verify(preview.statusCode===200,'partial return preview '+preview.statusCode+' '+preview.body);
  verify(preview.json().expectedCreditMinor===13000,'return credits original box price');
  const returnPayload={scope:'PARTIAL_ITEMS',confirmed:true,
    reason:'Local QA inspected return',expectedCreditBeforeMinor:0,
    expectedCreditMinor:13000,refundAmountMinor:0,items:[returnedItem]};
  const returnKey='MUSA00_PARTIAL_'+randomBytes(18).toString('hex');
  const postedReturn=await request('POST',returnUrl,ownerCookie,returnPayload,
    {'idempotency-key':returnKey});
  verify(postedReturn.statusCode===201,'partial return POST '+postedReturn.statusCode+' '+postedReturn.body);
  const afterReturn=await query(
    'SELECT stock_on_hand::int AS stock,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,product]);
  verify(afterReturn.rows[0].stock===240&&afterReturn.rows[0].reserved===120,
    'received box return restores exactly 12 base, carton stays reserved');
  const returnReplay=await request('POST',returnUrl,ownerCookie,returnPayload,
    {'idempotency-key':returnKey});
  verify(returnReplay.statusCode===200,'partial return idempotency replay');
  const afterReplay=await query(
    'SELECT stock_on_hand::int AS stock,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,product]);
  verify(afterReplay.rows[0].stock===240&&afterReplay.rows[0].reserved===120,
    'return replay does not double restock');
  pass('tracked_partial_received_return_12_units_and_replay');


  // Two independent checkouts compete for the final sealed 12 base units.
  const lastProduct=(await query(
    "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'Last Twelve',$2,1500,'PCS',true,12) RETURNING id",
    [a.shop,'MUSA00-LAST-'+randomBytes(5).toString('hex')])).rows[0].id;
  const lastCatalog='/api/shops/'+a.shop+'/retail/products/'+lastProduct+'/selling-units';
  const createdLast=await request('POST',lastCatalog,ownerCookie,{
    code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'13000',
    wholesalePriceMinor:null,wholesaleMinQuantity:null,parentCode:'PCS',
    barcode:'MUSA00_LAST_'+randomBytes(8).toString('hex'),active:true});
  verify(createdLast.statusCode===201,'last unit setup '+createdLast.statusCode+' '+createdLast.body);
  const lastUnitId=createdLast.json().unit.id;
  const finalSale={customer:null,lines:[{description:'Last Twelve',quantity:'1',
    unitPriceMinor:13000,productId:lastProduct,sellingUnitId:lastUnitId}],
    payments:[{method:'CASH',amountMinor:13000}]};
  const compete=await Promise.all([0,1].map(()=>request('POST',billUrl,ownerCookie,finalSale,
    {'idempotency-key':'MUSA00_RACE_'+randomBytes(18).toString('hex')})));
  const codes=compete.map(r=>r.statusCode).sort((x,y)=>x-y);
  verify(codes[0]===201&&codes[1]===409,
    'exactly one 201 and one 409 at final carton: '+codes+' '+compete.map(r=>r.body.slice(0,180)));
  const finalStock=(await query('SELECT stock_on_hand::int AS physical FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,lastProduct])).rows[0].physical;
  verify(finalStock===0,'concurrent checkout cannot oversell');
  const finalInvoiceCount=(await query(
    'SELECT count(*)::int AS n FROM invoice_lines WHERE shop_id=$1 AND product_id=$2',
    [a.shop,lastProduct])).rows[0].n;
  verify(finalInvoiceCount===1,'only one durable final-pack invoice');
  pass('concurrent_last_pack_exactly_once_no_negative_stock');

  // An ordinary ozzyl_app login cannot rewrite an immutable posted snapshot.
  await client.query('BEGIN');
  let tamperDenied=false;
  try{
    await client.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
    await client.query(
      'UPDATE invoice_lines SET selling_factor=13 WHERE shop_id=$1 AND invoice_id=$2 AND selling_unit_id=$3',
      [a.shop,trackedId,boxId]);
  }catch(e){
    tamperDenied=['42501','23514'].includes(String(e.code));
  }finally{await client.query('ROLLBACK').catch(()=>{});}
  verify(tamperDenied,'app role direct posted factor edit must be refused');
  const retained=(await query(
    "SELECT selling_factor::text AS factor FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 AND selling_unit_id=$3",
    [a.shop,trackedId,boxId])).rows[0];
  verify(retained.factor==='12','posted factor remains 12');
  pass('post_invoice_snapshot_is_immutable_to_app_sql');

  console.log(JSON.stringify({status:'MUS_A00_PG18_PASS',passes:checks.length,container:'disposable'}));
}catch(error){
  console.error('MUS_A00_PG18_FAIL',String(error.code??'ERROR'),String(error.message??error).slice(0,950));
  process.exitCode=1;
}finally{
  await server?.close().catch(()=>{});
  await client.end().catch(()=>{});
  await owner.end().catch(()=>{});
}
