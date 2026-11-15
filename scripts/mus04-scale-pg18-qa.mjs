import {randomBytes,createHash} from 'node:crypto';
import pg from 'pg';
if(process.env.MUS_A00_PG18!=='1'||process.env.NODE_ENV==='production')
 throw Error('MUS04_SCALE_QA_DISABLED');
const ownerUri=new URL(process.env.DATABASE_OWNER_URL??'');
const appUri=new URL(process.env.DATABASE_URL??'');
for(const u of [ownerUri,appUri])
 if(u.hostname!=='127.0.0.1'||u.port!=='55499'||u.pathname!=='/postgres'||
 u.password||u.search||u.hash)throw Error('MUS04_QA_ONLY_DISPOSABLE_PG');
if(ownerUri.username!=='ozzyl_owner'||appUri.username!=='ozzyl_app')
 throw Error('MUS04_QA_ROLE_INVALID');
const {buildApp}=await import('../src/app.js');
const {scaleEan13CheckDigit}=await import('../shared/scale-plu-barcode.js');
const pgOwner=new pg.Client({connectionString:ownerUri.toString()});
const rnd=()=>randomBytes(8).toString('hex');
const code12='280012300250';
const barcode=code12+scaleEan13CheckDigit(code12);
let app,checks=0;
function ok(yes,msg){if(!yes)throw Error('MUS04_QA_FAIL '+msg);}
function pass(label){checks++;console.log('PASS '+label);}
async function tenant(label){
 const user=(await pgOwner.query(
   "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,'!QA_ONLY!',now()) RETURNING id",
   ['mus4-'+label+'-'+rnd()+'@example.invalid',label])).rows[0].id;
 const shop=(await pgOwner.query(
   "INSERT INTO shops(slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) VALUES($1,$2,$3,now()+interval '30 days',true) RETURNING id",
   ['mus4-'+label+'-'+rnd(),label,user])).rows[0].id;
 await pgOwner.query(
   "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
   [shop,user]);
 const token=randomBytes(32).toString('base64url');
 await pgOwner.query(
   "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '50 minutes')",
   [createHash('sha256').update(token).digest('hex'),user]);
 return {shop,user,cookie:'ozzyl_session='+token};
}
async function req(method,path,cookie,body,key){
 return app.inject({method,url:path,headers:{cookie,'x-ozzyl-client':'1',
   ...(key?{'idempotency-key':key}:{})},
   ...(body===undefined?{}:{payload:body})});
}
async function n(shop,product){
 return Number((await pgOwner.query(
   'SELECT stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2',
   [shop,product])).rows[0].stock_on_hand);
}
try{
 await pgOwner.connect();app=await buildApp();await app.ready();
 const a=await tenant('A'),b=await tenant('B');
 const product=(await pgOwner.query(
   "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'Weighted Rice',$2,20000,'KG',true,4000) RETURNING id",
   [a.shop,'MUS4-'+rnd()])).rows[0].id;
 const settings='/api/shops/'+a.shop+'/scale';
 const configured=await req('POST',settings+'/formats',a.cookie,{
   prefix:'28',pluDigits:5,valueDigits:5,valueKind:'WEIGHT',
   valueDecimals:3,unitCode:'KG',maxBaseUnits:'1000000000',
   reason:'Set calibrated weight barcode format'});
 ok(configured.statusCode===201,'format setup '+configured.statusCode+' '+configured.body);
 const conflict=await req('POST',settings+'/formats',a.cookie,{
   prefix:'280',pluDigits:4,valueDigits:5,valueKind:'WEIGHT',
   valueDecimals:3,unitCode:'KG',maxBaseUnits:'1000000000',
   reason:'Overlapping scale format must be rejected'});
 ok(conflict.statusCode===409,'prefix ambiguous reject');
 const linked=await req('POST',settings+'/formats/28/plu',a.cookie,{
   plu:'00123',productId:product,reason:'Link scale PLU to rice'});
 ok(linked.statusCode===201,'PLU link '+linked.statusCode+' '+linked.body);
 const wrong=await req('GET',settings+'/formats',b.cookie);
 ok(wrong.statusCode===403,'tenant cross-access denied');
 pass('owner_configuration_plu_tenant_and_prefix_collision');
 const scan=await req('GET',settings+'/scan/'+barcode,a.cookie);
 ok(scan.statusCode===200,'scan '+scan.statusCode+' '+scan.body);
 ok(scan.json().product.id===product&&scan.json().scale.quantity==='0.25'&&
    scan.json().scale.baseUnits==='250'&&scan.json().scale.unitCode==='KG'&&
    scan.json().scale.unitPriceMinor===20000,
    'exact server-authored 250g and price per KG');
 const invalid=await req('GET',settings+'/scan/'+barcode.slice(0,12)+
   ((Number(barcode[12])+1)%10),a.cookie);
 ok(invalid.statusCode===422,'altered checksum must reject');
 pass('authenticated_weight_scan_and_checksum');
 const bill='/api/shops/'+a.shop+'/bills';
 const line={description:'Weighted Rice',quantity:'0.25',unitPriceMinor:20000,
   productId:product,scaleBarcode:barcode};
 const sale={customer:null,lines:[line],payments:[{method:'CASH',amountMinor:5000}]};
 const key='MUS4SALE_'+rnd()+rnd();
 const sold=await req('POST',bill,a.cookie,sale,key);
 ok(sold.statusCode===201,'sale '+sold.statusCode+' '+sold.body);
 const inv=sold.json().id;
 ok(await n(a.shop,product)===3750,'250g stock debited once');
 const snap=(await pgOwner.query(
  'SELECT scale_barcode_hash,scale_base_units::text AS base,scale_plu,scale_format_prefix FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
   [a.shop,inv])).rows[0];
 ok(snap.base==='250'&&snap.scale_plu==='00123'&&snap.scale_format_prefix==='28'&&
   snap.scale_barcode_hash===createHash('sha256').update(barcode).digest('hex'),
  'sealed immutable invoice weight evidence');
 const replay=await req('POST',bill,a.cookie,sale,key);
 ok(replay.statusCode===200&&replay.json().id===inv&&
   await n(a.shop,product)===3750,'sale idempotent');
 pass('actual_250g_sale_canonical_stock_invoice_snapshot');
 for(const [description,payload] of [
   ['weight',{...sale,lines:[{...line,quantity:'0.50'}],
       payments:[{method:'CASH',amountMinor:10000}]}],
   ['price',{...sale,lines:[{...line,unitPriceMinor:100}],
       payments:[{method:'CASH',amountMinor:25}]}],
   ['product',{...sale,lines:[{...line,productId:b.shop}],
       payments:[{method:'CASH',amountMinor:5000}]}]
 ]){
   const bad=await req('POST',bill,a.cookie,payload,'MUS4FORGED_'+rnd()+rnd());
   ok(bad.statusCode>=400,description+' tampering rejected '+bad.statusCode);
   ok(await n(a.shop,product)===3750,'no stock impact '+description);
 }
 pass('forged_weight_price_product_rejected_atomically');
 const refund=await req('POST',bill+'/'+inv+'/refund',a.cookie,{
   confirmed:true,reason:'Inspected rice returned by buyer',
   method:'CASH',expectedAmountMinor:5000
 },crypto.randomUUID());
 ok(refund.statusCode===201,'refund '+refund.statusCode+' '+refund.body);
 ok(await n(a.shop,product)===4000,'refund exactly 250g');
 pass('weight_full_refund_same_stock_ledger');
 const expectedDay=new Date(Date.now()+12*86400000).toISOString().slice(0,10);
 const date=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
 const order=await req('POST','/api/shops/'+a.shop+'/orders',a.cookie,{
   customer:{name:'Rice Customer',phone:'01712345678',address:null,note:null},
   lines:[{...line,requiresDelivery:true}],
   handoverMethod:'PICKUP_LATER',expectedDeliveryOn:expectedDay,
   initialPayments:[],deliveryNote:null
 },'MUS4ORDER_'+rnd()+rnd());
 ok(order.statusCode===201,'tracked order '+order.statusCode+' '+order.body);
 const orderId=order.json().order.invoiceId;
 const component=(await pgOwner.query(
  'SELECT id,reserved_pieces::text AS reserved FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
  [a.shop,orderId])).rows[0];
 ok(component.reserved==='250'&&await n(a.shop,product)===4000,
   '250g reserved but not debited');
 const handed=await req('POST','/api/shops/'+a.shop+'/orders/'+orderId+'/handovers',
   a.cookie,{items:[{invoiceLineId:component.id,quantity:'0.25'}],
     handedOverOn:date,recipientName:'Rice Customer'},
   'MUS4HAND_'+rnd()+rnd());
 ok(handed.statusCode===201||handed.statusCode===200,
   'handover '+handed.statusCode+' '+handed.body);
 ok(await n(a.shop,product)===3750,'actual 250g delivery');
 pass('tracked_scale_weight_reservation_and_handover');
 const previousReceipt=await req('GET',bill+'/'+inv+'/receipt',a.cookie);
 ok(previousReceipt.statusCode===200,'old receipt readable');
 const disabled=await req('POST',settings+'/formats/28/disable',a.cookie,
   {reason:'Stop use for replacement scale'});
 ok(disabled.statusCode===200,'disable format');
 const rejected=await req('POST',bill,a.cookie,sale,'MUS4DISABLED_'+rnd()+rnd());
 ok(rejected.statusCode>=400,'no sales using disabled format');
 const receipt=await req('GET',bill+'/'+inv+'/receipt',a.cookie);
 ok(receipt.statusCode===200,'historical receipt remains');
 ok(await n(a.shop,product)===3750,'failed code cannot mutate stock');
 pass('disabled_format_fails_closed_historical_invoice_readable');
 console.log(JSON.stringify({status:'MUS04_SCALE_PG18_PASS',checks}));
}catch(e){
 console.error('MUS04_SCALE_PG18_FAIL',e.code||'ERROR',String(e.message||e).slice(0,1500));
 process.exitCode=1;
}finally{
 await app?.close().catch(()=>{});
 await pgOwner.end().catch(()=>{});
}
