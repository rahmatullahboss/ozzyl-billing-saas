import {randomBytes,createHash} from 'node:crypto';
import pg from 'pg';
if(process.env.MUS_A00_PG18!=='1'||process.env.NODE_ENV==='production')
 throw Error('MUS03_BUNDLE_QA_DISABLED');
const o=new URL(process.env.DATABASE_OWNER_URL??''),p=new URL(process.env.DATABASE_URL??'');
for(const u of [o,p])if(u.hostname!=='127.0.0.1'||u.port!=='55499'||u.pathname!=='/postgres'||
  u.search||u.hash||u.password)throw Error('MUS03_BUNDLE_QA_DISPOSABLE_ONLY');
if(o.username!=='ozzyl_owner'||p.username!=='ozzyl_app')throw Error('MUS03_QA_ROLE_INVALID');
const {buildApp}=await import('../src/app.js');
const owner=new pg.Client({connectionString:o.toString()});
let server,checks=0;
const rnd=()=>randomBytes(8).toString('hex');
const ok=(value,note)=>{if(!value)throw Error('MUS03_BUNDLE_FAIL '+note);};
const pass=(note)=>{checks++;console.log('PASS '+note);};
async function tenant(label){
 const user=(await owner.query(
  "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,'!QA_ONLY!',now()) RETURNING id",
  [label+'-'+rnd()+'@example.invalid',label])).rows[0].id;
 const shop=(await owner.query(
  "INSERT INTO shops(slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) VALUES($1,$2,$3,now()+interval '30 days',true) RETURNING id",
  ['mus3bundle-'+rnd(),label,user])).rows[0].id;
 await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
 const token=randomBytes(32).toString('base64url');
 await owner.query(
  "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '40 minutes')",
  [createHash('sha256').update(token).digest('hex'),user]);
 return {shop,user,cookie:'ozzyl_session='+token};
}
async function req(method,path,cookie,body,idem){
 return server.inject({method,url:path,
  headers:{cookie,'x-ozzyl-client':'1',...(idem?{'idempotency-key':idem}:{})},
  ...(body===undefined?{}:{payload:body})});
}
async function physical(shop,id){
 const q=await owner.query("SELECT stock_on_hand::int AS n FROM catalog_products WHERE shop_id=$1 AND id=$2",
   [shop,id]);
 return q.rows[0]?.n;
}
try{
 await owner.connect();server=await buildApp();await server.ready();
 const a=await tenant('A'),b=await tenant('B');
 const x=(await owner.query(
   "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'Bundle Soap',$2,1500,'PCS',true,20) RETURNING id",
   [a.shop,'MUS3A'+rnd()])).rows[0].id;
 const y=(await owner.query(
   "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'Bundle Candy',$2,1000,'PCS',true,5) RETURNING id",
   [a.shop,'MUS3B'+rnd()])).rows[0].id;
 const defaultY=(await owner.query(
   "SELECT id FROM product_selling_units WHERE shop_id=$1 AND product_id=$2 AND is_default",
   [a.shop,y])).rows[0].id;
 const added=await req('POST','/api/shops/'+a.shop+'/retail/products/'+x+'/selling-units',
   a.cookie,{code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'13000',
    wholesalePriceMinor:null,wholesaleMinQuantity:null,parentCode:'PCS',
    barcode:'MUS3BOX'+rnd(),active:true});
 ok(added.statusCode===201,'box create '+added.statusCode+' '+added.body);
 const boxId=added.json().unit.id;
 const root='/api/shops/'+a.shop+'/mixed-bundles';
 const recipe={name:'Soap and Candy Deal',kind:'FIXED',unitPriceMinor:14500,
   components:[{productId:x,sellingUnitId:boxId,
    quantityPerBundle:'1',allocatedPriceMinorPerBundle:13000},
     {productId:y,sellingUnitId:defaultY,
      quantityPerBundle:'2',allocatedPriceMinorPerBundle:1500}],
   reason:'Customer bundle promotion creation'};
 const createKey='MUS3CREATE_'+rnd()+rnd();
 const created=await req('POST',root,a.cookie,recipe,createKey);
 ok(created.statusCode===201,'recipe create '+created.statusCode+' '+created.body);
 const recipeId=created.json().id,version=created.json().version;
 const replay=await req('POST',root,a.cookie,recipe,createKey);
 ok(replay.statusCode===200&&replay.json().id===recipeId,'idempotent recipe creation');
 const foreign=await req('GET',root,b.cookie);
 ok(foreign.statusCode===403,'cross tenant');
 pass('owner_recipe_and_tenant_idempotency');
 const quote=await req('GET',root+'/'+recipeId+'/quote?version='+version+'&bundleQuantity=1',a.cookie);
 ok(quote.statusCode===200,'quote HTTP '+quote.statusCode+' '+quote.body);
 ok(quote.json().snapshot.totalMinor==='14500'&&
  quote.json().snapshot.components[0].baseUnitsPerBundle==='12'&&
  quote.json().snapshot.components[1].baseUnitsPerBundle==='2',
   'quote two component stocks and authorized prices');
 pass('server_quoted_component_stock_and_exact_money');
 const invUrl='/api/shops/'+a.shop+'/bills';
 const bundleLine={description:'Soap and Candy Deal',quantity:'1',unitPriceMinor:14500,
   bundleRecipeId:recipeId,bundleRecipeVersion:version,bundleQuantity:'1'};
 const payload={customer:null,lines:[bundleLine],
    payments:[{method:'CASH',amountMinor:14500}]};
 const saleKey='MUS3SALE_'+rnd()+rnd();
 const sold=await req('POST',invUrl,a.cookie,payload,saleKey);
 ok(sold.statusCode===201,'bundle sale HTTP '+sold.statusCode+' '+sold.body);
 const invoiceId=sold.json().id;
 ok(await physical(a.shop,x)===8&&await physical(a.shop,y)===3,
   'genuine components debit 12 soap and 2 candy exactly once');
 const groups=await owner.query(
  'SELECT snapshot_json,bundle_total_minor::text AS minor FROM bundle_invoice_groups WHERE shop_id=$1 AND invoice_id=$2',
  [a.shop,invoiceId]);
 ok(groups.rows.length===1&&groups.rows[0].minor==='14500','immutable bundle group');
 const lines=await owner.query(
  'SELECT product_id,quantity::text,bundle_group_id,bundle_base_factor::text AS factor,bundle_base_units::text AS base,unit_price_minor::text AS amount FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no',
  [a.shop,invoiceId]);
 ok(lines.rows.length===2&&lines.rows[0].base==='12'&&lines.rows[1].base==='2'&&
    lines.rows[0].amount==='13000'&&lines.rows[1].amount==='1500'&&
    lines.rows[0].bundle_group_id===lines.rows[1].bundle_group_id,
    'frozen component invoice lines');
 pass('single_invoice_two_component_stock_and_snapshot');
 const duplicate=await req('POST',invUrl,a.cookie,payload,saleKey);
 ok(duplicate.statusCode===200&&duplicate.json().id===invoiceId,
   'same idempotency key replays immutable invoice');
 ok(await physical(a.shop,x)===8&&await physical(a.shop,y)===3,
   'no double consumption');
 const changed=await req('POST',invUrl,a.cookie,
  {customer:null,lines:[{...bundleLine,unitPriceMinor:1}],
   payments:[{method:'CASH',amountMinor:1}]},'MUS3FAKE_'+rnd()+rnd());
 ok(changed.statusCode>=400,'forged cheap bundle rejected');
 ok(await physical(a.shop,x)===8&&await physical(a.shop,y)===3,
   'invalid bill never changes stock');
 pass('idempotent_replay_and_stale_bundle_price_denied');
 const overdraw=await req('POST',invUrl,a.cookie,payload,'MUS3OVER_'+rnd()+rnd());
 ok(overdraw.statusCode===409,'oversell failed '+overdraw.statusCode+' '+overdraw.body);
 ok(await physical(a.shop,x)===8&&await physical(a.shop,y)===3,
  'bundle oversell no partial ingredient debit');
 pass('atomic_no_oversell');
 const invalidRecipe=await req('POST',root,a.cookie,
  {...recipe,name:'Counterfeit recipe',unitPriceMinor:14999},'MUS3BAD_'+rnd()+rnd());
 ok(invalidRecipe.statusCode===422,'sum mismatch rejected');
 const voided=await req('POST',invUrl+'/'+invoiceId+'/void',a.cookie,
  {reason:'Local bundle QA void'});
 ok(voided.statusCode===200,'void '+voided.statusCode+' '+voided.body);
 ok(await physical(a.shop,x)===20&&await physical(a.shop,y)===5,
   'bundle void returns exact original components');
 pass('bundle_void_returns_true_components');
 const upcoming=new Date(Date.now()+12*86400000).toISOString().slice(0,10);
 const buyer={name:'Bundle Local Buyer',phone:'01712345678',address:null,note:null};
 const tracked=await req('POST','/api/shops/'+a.shop+'/orders',a.cookie,{
   customer:buyer,lines:[{...bundleLine,requiresDelivery:true}],
   handoverMethod:'PICKUP_LATER',expectedDeliveryOn:upcoming,
   initialPayments:[],deliveryNote:null
 },'MUS3TRACK_'+rnd()+rnd());
 ok(tracked.statusCode===201,'tracked bundle POST '+tracked.statusCode+' '+tracked.body);
 const trackedId=tracked.json().order.invoiceId;
 const reserved=await owner.query('SELECT product_id,reserved_pieces::text FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no',
   [a.shop,trackedId]);
 ok(reserved.rows.length===2&&reserved.rows[0].reserved_pieces==='12'&&
   reserved.rows[1].reserved_pieces==='2','each true bundle component reserved');
 ok(await physical(a.shop,x)===20&&await physical(a.shop,y)===5,'reserve never debit physical');
 pass('tracked_bundle_canonical_component_reservations');
 const handDate=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
 const handed=await req('POST','/api/shops/'+a.shop+'/orders/'+trackedId+'/handovers',
   a.cookie,{items:[{invoiceLineId:reserved.rows[0].product_id===x
     ?(await owner.query('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 AND product_id=$3',
       [a.shop,trackedId,x])).rows[0].id
     :'bad',quantity:'1'}],handedOverOn:handDate,recipientName:'Bundle Buyer'},
    'MUS3HAND_'+rnd()+rnd());
 ok(handed.statusCode===200||handed.statusCode===201,
   'tracked bundle component handover '+handed.statusCode+' '+handed.body);
 ok(await physical(a.shop,x)===8&&await physical(a.shop,y)===5,
   'handover box debit 12 while candy stays reserved');
 const handLine=(await owner.query('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 AND product_id=$3',
   [a.shop,trackedId,x])).rows[0].id;
 const preview=await req('POST','/api/shops/'+a.shop+'/orders/'+trackedId+'/returns/preview',
   a.cookie,{scope:'PARTIAL_ITEMS',refundAmountMinor:0,items:[{
     invoiceLineId:handLine,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true
   }]});
 ok(preview.statusCode===200,'component return preview '+preview.statusCode+' '+preview.body);
 ok(preview.json().expectedCreditMinor===13000,
   'component return uses frozen price allocation');
 const returned=await req('POST','/api/shops/'+a.shop+'/orders/'+trackedId+'/returns',
   a.cookie,{scope:'PARTIAL_ITEMS',confirmed:true,reason:'Inspected component return',
     expectedCreditBeforeMinor:0,expectedCreditMinor:13000,refundAmountMinor:0,
     items:[{invoiceLineId:handLine,quantity:'1',receivedQuantity:'1',
       inspected:true,restockable:true}]},'MUS3RETURN_'+rnd()+rnd());
 ok(returned.statusCode===201,'component return POST '+returned.statusCode+' '+returned.body);
 ok(await physical(a.shop,x)===20&&await physical(a.shop,y)===5,
   'restock exact box factor without changing undelivered candy');
 pass('tracked_bundle_partial_handover_and_received_component_return');
 const refundable=await req('POST',invUrl,a.cookie,payload,'MUS3REFUNDABLE_'+rnd()+rnd());
 ok(refundable.statusCode===201,'second bundle sale for full refund');
 const refundId=refundable.json().id;
 ok(await physical(a.shop,x)===8&&await physical(a.shop,y)===3,
   'second true component sale debited once');
 const refunded=await req('POST',invUrl+'/'+refundId+'/refund',a.cookie,
   {confirmed:true,reason:'Inspected whole bundle customer return',
    method:'CASH',expectedAmountMinor:14500},crypto.randomUUID());
 ok(refunded.statusCode===201,'full bundle refund '+refunded.statusCode+' '+refunded.body);
 ok(await physical(a.shop,x)===20&&await physical(a.shop,y)===5,
   'full bundle refund returns both original components');
 const historicalRefund=(await owner.query(
  'SELECT status FROM invoices WHERE shop_id=$1 AND id=$2',
  [a.shop,refundId])).rows[0].status;
 ok(historicalRefund==='REFUNDED','full refund financial status recorded');
 pass('full_paid_bundle_refund_restores_exact_components');
 const archive=await req('POST',root+'/'+recipeId+'/archive',a.cookie,
  {version:1,reason:'Disable bundle after QA review'});
 ok(archive.statusCode===200,'archive '+archive.statusCode+' '+archive.body);
 const unavailable=await req('POST',invUrl,a.cookie,payload,'MUS3ARCHIVED_'+rnd()+rnd());
 ok(unavailable.statusCode>=400,'archived recipe fails closed');
 const historical=(await owner.query(
  'SELECT snapshot_json FROM bundle_invoice_groups WHERE shop_id=$1 AND invoice_id=$2',
  [a.shop,invoiceId])).rows[0].snapshot_json;
 ok(historical.recipeId===recipeId&&historical.components.length===2,
  'old immutable recipe identity survives archival');
 pass('archive_immutability_and_historical_snapshot');
 console.log(JSON.stringify({status:'MUS03_BUNDLE_PG18_PASS',checks}));
}catch(e){
 console.error('MUS03_BUNDLE_PG18_FAIL',String(e.code??'ERROR'),String(e.message??e).slice(0,1900));
 process.exitCode=1;
}finally{
 await server?.close().catch(()=>{});
 await owner.end().catch(()=>{});
}
