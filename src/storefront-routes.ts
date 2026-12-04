import {createHash} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import type {ShopActor} from './auth.js';
import {scopedTx,pool} from './db.js';
import {HttpError} from './http-error.js';
import {checkoutCustomer} from './customer-schema.js';
import {orderDate} from './order-delivery-schema.js';
import {orderRead,orderWrite,createOrder,type OrderStockPort} from './order-delivery-repository.js';
import {configuredMediaStore} from './retail/media-store.js';
import {binaryDigest} from './retail/media-schema.js';
import {queueCourierAfterAcceptance,dispatchQueuedCourier} from './storefront-courier.js';
import {storefrontAvailability,storefrontQuoteMinor} from '../shared/storefront-policy.js';
import {setProductStorefrontPublication} from './storefront-publication.js';

// Public routes disclose ONLY merchant-published items. POS catalog and
// canonical tracked-order stock/payment services remain the single authority.
const uuid=z.string().uuid();
const slugSchema=z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
const shopParams=z.strictObject({shopId:uuid});
const productParams=shopParams.extend({productId:uuid});
const requestParams=shopParams.extend({requestId:uuid});
const publicParams=z.strictObject({slug:slugSchema});
const publicImageParams=publicParams.extend({productId:uuid});
const listInput=z.strictObject({
  search:z.string().trim().max(80).default(''),
  page:z.coerce.number().int().min(1).max(1000).default(1),
  categoryId:uuid.optional()
});
const publishInput=z.strictObject({published:z.boolean()});
const settingsInput=z.strictObject({
  enabled:z.boolean(),tagline:z.string().trim().max(220),autoPublish:z.boolean().optional()
});
const intentInput=z.strictObject({
  customer:checkoutCustomer.omit({id:true}).extend({address:z.string().trim().min(8).max(260)}),
  items:z.array(z.strictObject({
    productId:uuid,quantity:z.number().int().min(1).max(25)
  })).min(1).max(20),
  note:z.string().trim().max(500).nullable().optional()
}).refine(data=>new Set(data.items.map(item=>item.productId)).size===data.items.length,
  {message:'Duplicate products in cart',path:['items']})
  .refine(data=>data.items.reduce((sum,item)=>sum+item.quantity,0)<=50,
    {message:'Cart contains too many items',path:['items']});
type IntentInput=z.infer<typeof intentInput>;
const rejectInput=z.strictObject({reason:z.string().trim().min(8).max(300)});
const acceptInput=z.strictObject({
  expectedDeliveryOn:orderDate,
  // An owner must declare the ACTUAL packed weight for Pathao. Never guess
  // parcel weight from POS item count or insert a misleading default.
  courierPackageWeightKg:z.number().min(0.5).max(10)
    .refine(n=>Math.abs(Math.round(n*100)-n*100)<1e-7).optional()
});
const storedItem=z.strictObject({
  productId:uuid,name:z.string().min(1).max(160),
  quantity:z.number().int().min(1).max(25),unitPriceMinor:z.number().int().min(0).safe()
});
type StoredItem=z.infer<typeof storedItem>;

function fail(status:number,code:string,message:string):never{
  throw new HttpError(status,code,message);
}
function keyFrom(request:FastifyRequest):string{
  const key=request.headers['idempotency-key'];
  if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
    fail(422,'IDEMPOTENCY_REQUIRED','অর্ডারের নিরাপদ রিকোয়েস্ট কী প্রয়োজন');
  return key;
}
const safeMinor=(value:unknown):number=>{
  const n=Number(value);
  if(!Number.isSafeInteger(n)||n<0)fail(409,'AMOUNT_OVERFLOW','মূল্য যাচাই করা যাচ্ছে না');
  return n;
};
function dhakaDate():string{
  return new Date(Date.now()+21600000).toISOString().slice(0,10);
}
async function publicShop(slug:string):Promise<string>{
  // shops.slug is a pre-existing globally UNIQUE public identifier. No new
  // tenant lookup table or bypass-RLS SECURITY DEFINER function is needed.
  const row=await pool.query('SELECT id FROM shops WHERE slug=$1',[slug]);
  if(!row.rowCount)fail(404,'STORE_NOT_FOUND','এই অনলাইন দোকানটি পাওয়া যায়নি');
  return String(row.rows[0].id);
}
async function onlineShop(tx:PoolClient,shopId:string){
  const result=await tx.query(
    'SELECT id,slug,name,receipt_phone,receipt_logo_data_url,storefront_enabled,storefront_tagline,active_until,subscription_mode,subscription_disabled_at FROM shops WHERE id=$1',
    [shopId]
  );
  const shop=result.rows[0];
  if(!shop||!shop.storefront_enabled||shop.subscription_disabled_at||
     (shop.subscription_mode!=='ONGOING'&&new Date(shop.active_until).getTime()<=Date.now()))
    fail(404,'STORE_UNAVAILABLE','এই দোকানে অনলাইন অর্ডার এখন বন্ধ');
  return shop;
}
async function currentItems(tx:PoolClient,shopId:string,items:IntentInput['items']){
  const ids=items.map(i=>i.productId).sort();
  const result=await tx.query(
    "SELECT id,name,unit_price_minor,unit_code,active,storefront_published,track_stock,stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE",
    [shopId,ids]
  );
  const byId=new Map<string,any>(result.rows.map(row=>[row.id,row]));
  const selected:StoredItem[]=[];
  for(const item of items){
    const product=byId.get(item.productId);
    if(!product)fail(409,'PRODUCT_UNAVAILABLE','কার্টের একটি পণ্য আর অনলাইনে নেই');
    const eligibility=storefrontAvailability({
      active:product.active,published:product.storefront_published,
      unitCode:product.unit_code,trackStock:product.track_stock,
      stockOnHand:Number(product.stock_on_hand),reservedPieces:Number(product.reserved_pieces)
    },item.quantity);
    if(eligibility==='PRODUCT_UNAVAILABLE')
      fail(409,'PRODUCT_UNAVAILABLE','কার্টের একটি পণ্য আর অনলাইনে বিক্রির জন্য নেই');
    if(eligibility==='INSUFFICIENT_STOCK')
      fail(409,'INSUFFICIENT_STOCK','কার্টের একটি পণ্যের যথেষ্ট স্টক নেই');
    if(eligibility)fail(422,'INVALID_CART','কার্টের পরিমাণ সঠিক নয়');
    const unitPriceMinor=safeMinor(product.unit_price_minor);
    selected.push({productId:item.productId,name:product.name,quantity:item.quantity,unitPriceMinor});
  }
  let totalMinor:number;
  try{totalMinor=storefrontQuoteMinor(selected);}
  catch{fail(422,'INVALID_TOTAL','অনলাইন অর্ডারের মোট মূল্য সঠিক নয়');}
  return {selected,totalMinor};
}
function normalizedIntent(body:IntentInput){
  return {customer:body.customer,items:[...body.items].sort((a,b)=>a.productId.localeCompare(b.productId)),note:body.note??null};
}
async function owner(request:FastifyRequest,shopId:string,requireShop:
  (request:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>,
  requireActive?:(actor:ShopActor)=>void){
  const actor=await requireShop(request,shopId,true);
  if(actor.shopId!==shopId||actor.role!=='OWNER')fail(403,'OWNER_ONLY','শুধু দোকানের মালিক পারবেন');
  if(requireActive)requireActive(actor);
  return actor;
}
export function registerStorefrontRoutes(app:FastifyInstance,deps:{
  requireShop:(request:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
  requireActive:(actor:ShopActor)=>void;
  stock:OrderStockPort;
}):void{
  app.get('/api/storefront/:slug',async(request,reply)=>{
    const {slug}=publicParams.parse(request.params);
    const {search,page,categoryId}=listInput.parse(request.query);
    const shopId=await publicShop(slug);
    const data=await scopedTx(shopId,async tx=>{
      const shop=await onlineShop(tx,shopId);
      const [rows,categoryRows]=await Promise.all([
        tx.query(
          "SELECT p.id,p.name,p.sku,p.unit_price_minor,p.track_stock,p.stock_on_hand,p.reserved_pieces, p.category_id,c.name AS category_name,(pm.object_key IS NOT NULL) AS has_image FROM catalog_products p LEFT JOIN catalog_categories c ON c.shop_id=p.shop_id AND c.id=p.category_id AND c.archived_at IS NULL LEFT JOIN product_media pm ON pm.shop_id=p.shop_id AND pm.product_id=p.id WHERE p.shop_id=$1 AND p.active=true AND p.storefront_published=true AND p.unit_code='PCS' AND ($2::text='' OR p.name ILIKE '%'||$2||'%' OR p.sku ILIKE '%'||$2||'%') AND ($4::uuid IS NULL OR p.category_id=$4) ORDER BY p.name,p.id LIMIT 25 OFFSET $3",
          [shopId,search,(page-1)*24,categoryId??null]
        ),
        tx.query(
          "SELECT c.id,c.name FROM catalog_categories c WHERE c.shop_id=$1 AND c.archived_at IS NULL AND EXISTS(SELECT 1 FROM catalog_products p WHERE p.shop_id=c.shop_id AND p.category_id=c.id AND p.active=true AND p.storefront_published=true AND p.unit_code='PCS') ORDER BY c.name,c.id LIMIT 100",
          [shopId]
        )
      ]);
      const products=rows.rows.slice(0,24).map(p=>({
        id:p.id,name:p.name,sku:p.sku??'',
        unitPriceMinor:safeMinor(p.unit_price_minor),
        availablePieces:p.track_stock?Math.max(0,Number(p.stock_on_hand)-Number(p.reserved_pieces)):null,
        categoryName:p.category_name??null,categoryId:p.category_id??null,
        imageUrl:p.has_image?'/api/storefront/'+encodeURIComponent(slug)+'/products/'+p.id+'/image':null
      }));
      return {shop:{id:shop.id,slug:shop.slug,name:shop.name,phone:shop.receipt_phone??'',
        tagline:shop.storefront_tagline??'',logoDataUrl:shop.receipt_logo_data_url??null},
        products,categories:categoryRows.rows.map(c=>({id:c.id,name:c.name})),hasMore:(rows.rowCount??0)>24,page};
    },{isolation:'REPEATABLE READ',readOnly:true});
    return reply.header('cache-control','no-store').send(data);
  });

  app.get('/api/storefront/:slug/products/:productId/image',async(request,reply)=>{
    const {slug,productId}=publicImageParams.parse(request.params);
    const shopId=await publicShop(slug);
    const info=await scopedTx(shopId,async tx=>{
      await onlineShop(tx,shopId);
      const row=await tx.query(
        "SELECT m.object_key,m.content_sha256 FROM product_media m JOIN catalog_products p ON p.shop_id=m.shop_id AND p.id=m.product_id WHERE m.shop_id=$1 AND m.product_id=$2 AND p.active=true AND p.storefront_published=true AND p.unit_code='PCS'",
        [shopId,productId]
      );
      if(!row.rowCount)fail(404,'IMAGE_NOT_FOUND','ছবি পাওয়া যায়নি');
      return row.rows[0] as {object_key:string;content_sha256:string};
    },{isolation:'REPEATABLE READ',readOnly:true});
    // A published WebP can be cached briefly. ETag enables cheap conditional
    // responses without reopening the media object; access scope is rechecked
    // on every revalidation and unpublished products still return 404.
    const etag='"'+info.content_sha256+'"';
    reply.header('etag',etag).header('cache-control','public, max-age=60, must-revalidate')
      .header('x-content-type-options','nosniff');
    if(request.headers['if-none-match']===etag)return reply.code(304).send();
    let bytes:Buffer;
    try{bytes=await (await configuredMediaStore()).read(info.object_key);}
    catch{fail(503,'MEDIA_UNAVAILABLE','ছবিটি এখন পাওয়া যাচ্ছে না');}
    if(bytes.length<16||bytes.length>524288||binaryDigest(bytes)!==info.content_sha256)
      fail(503,'MEDIA_UNAVAILABLE','ছবিটি যাচাই করা যায়নি');
    return reply.type('image/webp').send(bytes);
  });

  app.post('/api/storefront/:slug/orders',
    {config:{rateLimit:{max:8,timeWindow:'1 hour'}}},
    async(request,reply)=>{
      const {slug}=publicParams.parse(request.params);
      const body=intentInput.parse(request.body);
      const idemKey=keyFrom(request);
      const shopId=await publicShop(slug);
      const normalized=normalizedIntent(body);
      const hash=createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
      const result=await scopedTx(shopId,async tx=>{
        // Duplicate submission returns its previous reference even if a product
        // later changed. This does not create a second order or reserve stock.
        const prior=await tx.query(
          'SELECT id,request_hash,status FROM storefront_order_requests WHERE shop_id=$1 AND idem_key=$2 FOR UPDATE',
          [shopId,idemKey]
        );
        if(prior.rowCount){
          if(prior.rows[0].request_hash!==hash)
            fail(409,'IDEMPOTENCY_MISMATCH','একই রিকোয়েস্ট আইডিতে আলাদা অর্ডার পাঠানো যাবে না');
          return {reference:prior.rows[0].id,status:prior.rows[0].status,replayed:true};
        }
        await onlineShop(tx,shopId);
        const {selected,totalMinor}=await currentItems(tx,shopId,body.items);
        const inserted=await tx.query(
          'INSERT INTO storefront_order_requests(shop_id,idem_key,request_hash,customer_name,customer_phone,customer_address,buyer_note,items,quoted_total_minor) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) ON CONFLICT (shop_id,idem_key) DO NOTHING RETURNING id,status',
          [shopId,idemKey,hash,body.customer.name,body.customer.phone,
            body.customer.address??null,body.note??null,JSON.stringify(selected),totalMinor]
        );
        if(!inserted.rowCount){
          const replay=await tx.query(
            'SELECT id,status,request_hash FROM storefront_order_requests WHERE shop_id=$1 AND idem_key=$2 FOR UPDATE',
            [shopId,idemKey]);
          if(!replay.rowCount||replay.rows[0].request_hash!==hash)
            fail(409,'IDEMPOTENCY_MISMATCH','একই রিকোয়েস্ট আইডিতে আলাদা অর্ডার পাঠানো যাবে না');
          return {reference:replay.rows[0].id,status:replay.rows[0].status,replayed:true};
        }
        return {reference:inserted.rows[0].id,status:'REQUESTED' as const,replayed:false};
      });
      return reply.code(result.replayed?200:202).header('cache-control','no-store')
        .send({...result,message:'দোকানদার নিশ্চিত করলে অর্ডার গ্রহণ হবে। এখনো স্টক রিজার্ভ বা পেমেন্ট হয়নি।'});
    }
  );

  app.get('/api/shops/:shopId/storefront/products',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,deps.requireShop);
    const query=z.strictObject({
      search:z.string().trim().max(100).default(''),
      page:z.coerce.number().int().min(1).max(100000).default(1)
    }).parse(request.query);
    return orderRead(actor,async tx=>{
      const rows=await tx.query(
        "SELECT id,name,sku,active,unit_code,storefront_published,track_stock,stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND ($2::text='' OR name ILIKE '%'||$2||'%' OR sku ILIKE '%'||$2||'%') ORDER BY name,id LIMIT 61 OFFSET $3",
        [shopId,query.search,(query.page-1)*60]
      );
      const totals=await tx.query(
        "SELECT count(*)::int AS total, count(*) FILTER(WHERE storefront_published=true)::int AS published FROM catalog_products WHERE shop_id=$1",
        [shopId]
      );
      return {products:rows.rows.slice(0,60).map(p=>({
        id:p.id,name:p.name,sku:p.sku??'',active:p.active,
        unitCode:p.unit_code,published:p.storefront_published,
        availablePieces:p.track_stock?Math.max(0,Number(p.stock_on_hand)-Number(p.reserved_pieces)):null
      })),page:query.page,hasMore:rows.rows.length>60,
        totalCount:Number(totals.rows[0].total),publishedCount:Number(totals.rows[0].published)};
    });
  });
  app.get('/api/shops/:shopId/storefront/settings',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,deps.requireShop);
    return orderRead(actor,async tx=>{
      const row=await tx.query('SELECT slug,storefront_enabled,storefront_tagline,storefront_auto_publish FROM shops WHERE id=$1',[shopId]);
      return {slug:row.rows[0].slug,enabled:row.rows[0].storefront_enabled,tagline:row.rows[0].storefront_tagline,autoPublish:row.rows[0].storefront_auto_publish};
    });
  });
  app.put('/api/shops/:shopId/storefront/settings',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,deps.requireShop,deps.requireActive);
    const body=settingsInput.parse(request.body);
    return orderWrite(actor,true,async tx=>{
      const old=await tx.query('SELECT storefront_enabled,storefront_tagline,storefront_auto_publish FROM shops WHERE id=$1 FOR UPDATE',[shopId]);
      const autoPublish=body.autoPublish??old.rows[0].storefront_auto_publish;
      await tx.query('UPDATE shops SET storefront_enabled=$2,storefront_tagline=$3,storefront_auto_publish=$4 WHERE id=$1',[shopId,body.enabled,body.tagline,autoPublish]);
      await tx.query("INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'STOREFRONT_SETTINGS_CHANGED',$3::jsonb)",
        [shopId,actor.id,JSON.stringify({wasEnabled:old.rows[0]?.storefront_enabled,enabled:body.enabled,wasAutoPublish:old.rows[0]?.storefront_auto_publish,autoPublish})]);
      return {enabled:body.enabled,tagline:body.tagline,autoPublish};
    });
  });
  app.post('/api/shops/:shopId/storefront/products/publish-all',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,deps.requireShop,deps.requireActive);
    z.strictObject({}).parse(request.body??{});
    return orderWrite(actor,true,async tx=>{
      const updated=await tx.query(
        "UPDATE catalog_products SET storefront_published=true,updated_at=now() WHERE shop_id=$1 AND active=true AND unit_code='PCS' AND storefront_published=false RETURNING id",
        [shopId]);
      if(updated.rows.length){
        await tx.query("INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'STOREFRONT_PRODUCTS_BULK_PUBLISHED',$3::jsonb)",
          [shopId,actor.id,JSON.stringify({count:updated.rows.length})]);
      }
      return {publishedCount:updated.rows.length};
    });
  });
  app.patch('/api/shops/:shopId/storefront/products/:productId',async request=>{
    const {shopId,productId}=productParams.parse(request.params);
    const actor=await owner(request,shopId,deps.requireShop,deps.requireActive);
    const {published}=publishInput.parse(request.body);
    return orderWrite(actor,true,async tx=>{
      await setProductStorefrontPublication(tx,shopId,actor.id,productId,published);
      return {productId,published};
    });
  });
  app.get('/api/shops/:shopId/storefront/requests',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,deps.requireShop);
    return orderRead(actor,async tx=>{
      const rows=await tx.query(
        'SELECT id,customer_name,customer_phone,customer_address,buyer_note,items,quoted_total_minor,status,invoice_id,created_at FROM storefront_order_requests WHERE shop_id=$1 ORDER BY created_at DESC,id DESC LIMIT 60',
        [shopId]
      );
      return {requests:rows.rows.map(r=>({
        id:r.id,customerName:r.customer_name,customerPhone:r.customer_phone,
        customerAddress:r.customer_address??null,note:r.buyer_note??null,
        items:r.items,totalMinor:safeMinor(r.quoted_total_minor),
        status:r.status,invoiceId:r.invoice_id,createdAt:r.created_at
      }))};
    });
  });
  app.post('/api/shops/:shopId/storefront/requests/:requestId/accept',async request=>{
    const {shopId,requestId}=requestParams.parse(request.params);
    const actor=await owner(request,shopId,deps.requireShop,deps.requireActive);
    const input=acceptInput.parse(request.body);
    if(input.expectedDeliveryOn<dhakaDate())fail(422,'DELIVERY_DATE_PAST','অতীতের ডেলিভারি তারিখ দেওয়া যাবে না');
    const accepted=await orderWrite(actor,true,async tx=>{
      const existing=await tx.query(
        'SELECT * FROM storefront_order_requests WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,requestId]
      );
      if(!existing.rowCount)fail(404,'REQUEST_NOT_FOUND','অর্ডার রিকোয়েস্ট পাওয়া যায়নি');
      const row=existing.rows[0];
      if(row.status==='ACCEPTED')return {status:'ACCEPTED' as const,invoiceId:row.invoice_id,replayed:true,courierQueued:false};
      if(row.status!=='REQUESTED')fail(409,'REQUEST_CLOSED','অর্ডার রিকোয়েস্ট ইতিমধ্যে বন্ধ হয়েছে');
      const items=z.array(storedItem).min(1).max(20).parse(row.items);
      // Serialize same-shop/same-phone customer upserts before the canonical
      // tracked-order writer to avoid concurrent unique-key insertion deadlocks.
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',
        ['storefront-customer:'+shopId,row.customer_phone]);
      // Lock catalog rows in a stable ID order before customer/stock/invoice
      // writes. Two simultaneous last-stock accepts cannot both reserve stock.
      const {selected,totalMinor}=await currentItems(tx,shopId,items.map(i=>({
        productId:i.productId,quantity:i.quantity
      })));
      const unchanged=totalMinor===safeMinor(row.quoted_total_minor)&&selected.every((item,i)=>
        item.name===items[i].name&&item.unitPriceMinor===items[i].unitPriceMinor&&item.productId===items[i].productId);
      if(!unchanged)fail(409,'PRICE_CHANGED','পণ্যের মূল্য বদলেছে; পুরোনো অনুরোধ গ্রহণ না করে ক্রেতাকে নতুন অর্ডার দিতে বলুন');
      const order=await createOrder(tx,shopId,actor.id,{
        customer:{name:row.customer_name,phone:row.customer_phone,
          address:row.customer_address??null,note:row.buyer_note??null},
        lines:items.map(i=>({description:i.name,quantity:String(i.quantity),
          unitPriceMinor:i.unitPriceMinor,productId:i.productId,requiresDelivery:true})),
        handoverMethod:'SHIP_LATER',expectedDeliveryOn:input.expectedDeliveryOn,
        paymentDueOn:null,initialPayments:[],deliveryNote:'Online storefront — COD / pending fulfillment'
      },deps.stock);
      await tx.query(
        "UPDATE storefront_order_requests SET status='ACCEPTED',invoice_id=$3,updated_at=clock_timestamp() WHERE shop_id=$1 AND id=$2",
        [shopId,requestId,order.order.invoiceId]
      );
      const courierQueued=await queueCourierAfterAcceptance(
        tx,shopId,requestId,order.order.invoiceId,{
          packageWeightKg:input.courierPackageWeightKg,
          packageQuantity:items.reduce((sum,item)=>sum+item.quantity,0),
          deliveryAddress:row.customer_address??''
        }
      );
      await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'STOREFRONT_REQUEST_ACCEPTED',$3,$4::jsonb)",
        [shopId,actor.id,order.order.invoiceId,JSON.stringify({requestId,channel:'ONLINE_STOREFRONT',courierQueued})]
      );
      return {status:'ACCEPTED' as const,invoiceId:order.order.invoiceId,
        invoiceNumber:order.order.invoiceNumber,replayed:false,courierQueued};
    });
    // Important: provider HTTP is NEVER called inside the financial/stock TX.
    // Canonical invoice acceptance has committed even when courier fails.
    if(accepted.courierQueued&&!accepted.replayed){
      try{
        const courier=await dispatchQueuedCourier(shopId,accepted.invoiceId);
        return {...accepted,courier};
      }catch{
        return {...accepted,courier:{status:'RECONCILE_REQUIRED',invoiceId:accepted.invoiceId}};
      }
    }
    return accepted;
  });
  app.post('/api/shops/:shopId/storefront/requests/:requestId/reject',async request=>{
    const {shopId,requestId}=requestParams.parse(request.params);
    const actor=await owner(request,shopId,deps.requireShop,deps.requireActive);
    const {reason}=rejectInput.parse(request.body);
    return orderWrite(actor,true,async tx=>{
      const row=await tx.query(
        'SELECT status FROM storefront_order_requests WHERE shop_id=$1 AND id=$2 FOR UPDATE',
        [shopId,requestId]
      );
      if(!row.rowCount)fail(404,'REQUEST_NOT_FOUND','অর্ডার রিকোয়েস্ট পাওয়া যায়নি');
      if(row.rows[0].status==='REJECTED')return {status:'REJECTED',replayed:true};
      if(row.rows[0].status!=='REQUESTED')fail(409,'REQUEST_CLOSED','গৃহীত অর্ডার এখানে বাতিল করা যাবে না; বিদ্যমান Order Cancellation ব্যবহার করুন');
      await tx.query(
        "UPDATE storefront_order_requests SET status='REJECTED',updated_at=clock_timestamp() WHERE shop_id=$1 AND id=$2",
        [shopId,requestId]
      );
      await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'STOREFRONT_REQUEST_REJECTED',$3,$4::jsonb)",
        [shopId,actor.id,requestId,JSON.stringify({reason})]
      );
      return {status:'REJECTED',replayed:false};
    });
  });
}
