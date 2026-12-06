import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {requireInventoryPilotShop} from './inventory-pilot-authorization.js';
import {requireInventoryOwnerEnabled,requireInventoryOwnerEnabledScoped}
  from './inventory-owner-preference.js';
import {HttpError} from '../http-error.js';
import {setProductStorefrontPublication} from '../storefront-publication.js';
import {defineVariant} from '../../shared/product-variant-contract.js';
import {quantityToBaseUnits,type UnitCode} from '../../shared/quantity-units.js';

const uuid=z.string().uuid(),params=z.object({shopId:uuid});
const groupParams=params.extend({parentId:uuid});
const pageQuery=z.object({limit:z.coerce.number().int().min(1).max(50).default(20),
  cursor:z.string().max(1024).optional()}).strict();
const GROUP_PREVIEW_LIMIT=20;
const cursor=(fields:[string,string])=>Buffer.from(JSON.stringify(fields),'utf8').toString('base64url');
function decodeCursor(raw:string|undefined,kind:'group'|'variant'):[string,string]|null{
  if(!raw)return null;
  if(!/^[A-Za-z0-9_-]{6,1024}$/.test(raw))
    fail(422,'INVALID_VARIANT_CURSOR','Invalid pagination cursor');
  try{
    const bytes=Buffer.from(raw,'base64url');
    if(bytes.toString('base64url')!==raw)throw Error('noncanonical');
    const obj:unknown=JSON.parse(bytes.toString('utf8'));
    if(!Array.isArray(obj)||obj.length!==2||typeof obj[0]!=='string'||
      typeof obj[1]!=='string'||!uuid.safeParse(obj[1]).success)
      throw Error('format');
    if(kind==='group'&&(!obj[0]||obj[0].length>160))throw Error('name');
    if(kind==='variant'&&(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(obj[0])||
      Number.isNaN(Date.parse(obj[0]))))throw Error('time');
    return [obj[0],obj[1]];
  }catch{return fail(422,'INVALID_VARIANT_CURSOR','Invalid pagination cursor');}
}
type VariantRow={productId:string;createdAt:Date;cursorTimestamp:string;[key:string]:unknown};
async function listVariantPage(tx:PoolClient,shopId:string,parentId:string,
  isOwner:boolean,limit:number,after:[string,string]|null){
  const r=await tx.query<VariantRow>(
    'SELECT v.parent_product_id AS "parentId",v.product_id AS "productId",v.size,v.color,'+
    'v.combination_key AS "combinationKey",v.created_at AS "createdAt",'+
    'to_char(v.created_at AT TIME ZONE \'UTC\',\'YYYY-MM-DD"T"HH24:MI:SS.US"Z"\') AS "cursorTimestamp",'+
    'p.name,p.sku,p.barcode_code AS "barcodeCode",p.unit_price_minor AS "unitPriceMinor",'+
    'p.active,p.track_stock AS "trackStock",p.unit_code AS "unitCode",'+
    'p.stock_on_hand::text AS "stockBaseUnits",p.reserved_pieces::text AS "reservedBaseUnits" '+
    'FROM catalog_product_variants v JOIN catalog_products p ON p.shop_id=v.shop_id AND p.id=v.product_id '+
    'WHERE v.shop_id=$1 AND v.parent_product_id=$2 AND ($3::boolean OR p.active=true) '+
    'AND ($4::timestamptz IS NULL OR (v.created_at,v.product_id)>($4::timestamptz,$5::uuid)) '+
    'ORDER BY v.created_at,v.product_id LIMIT $6',
    [shopId,parentId,isOwner,after?.[0]??null,after?.[1]??null,limit+1]);
  const page=r.rows.slice(0,limit),last=page.at(-1);
  return {variants:page,nextCursor:r.rows.length>limit&&last?
    cursor([last.cursorTimestamp,last.productId]):null};
}
async function getVariantGroup(tx:PoolClient,shopId:string,parentId:string,isOwner:boolean){
  const result=await tx.query('SELECT id,name,unit_code AS "unitCode",category_id AS "categoryId" '+
    'FROM catalog_products WHERE shop_id=$1 AND id=$2 AND variant_parent=true',
    [shopId,parentId]);
  if(!result.rowCount)fail(404,'VARIANT_GROUP_NOT_FOUND','এই দোকানে Variant group পাওয়া যায়নি');
  return {...result.rows[0],...await listVariantPage(tx,shopId,parentId,isOwner,GROUP_PREVIEW_LIMIT,null)};
}

const groupBody=z.object({name:z.string().trim().min(2).max(120),
  unitCode:z.enum(['PCS','KG','G','L','ML','M','CM']),
  categoryId:uuid.nullable().default(null)}).strict();
const variantBody=z.object({
  size:z.string().trim().max(60).nullable().default(null),
  color:z.string().trim().max(60).nullable().default(null),
  sku:z.string().trim().min(1).max(48),
  unitPriceMinor:z.number().int().safe().min(0).max(10_000_000_000),
  costPriceMinor:z.number().int().safe().min(0).max(10_000_000_000).nullable().default(null),
  initialStockQuantity:z.string().regex(/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/),
  active:z.boolean().default(true)
}).strict();
const fail=(status:number,code:string,message:string):never=>{throw new HttpError(status,code,message);};
async function member(request:FastifyRequest,shopId:string,write=false):Promise<ShopActor>{
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const actor=await shopActor(request,shopId);
  if(!actor)fail(403,'FORBIDDEN','এই দোকানে অনুমতি নেই');
  requireInventoryPilotShop(shopId,'G08');
  await requireInventoryOwnerEnabledScoped(shopId,'G08');
  if(write&&actor!.role!=='OWNER')fail(403,'FORBIDDEN','শুধু OWNER Variant তৈরি করতে পারবেন');
  if(write&&!activeSubscription(actor!))fail(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ');
  return actor!;
}
async function lockOwner(tx:PoolClient,shopId:string,id:string){
  await requireInventoryOwnerEnabled(tx,shopId,'G08',true);
  const r=await tx.query("SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR UPDATE OF s FOR SHARE OF m",
    [shopId,id]);
  const row=r.rows[0];
  if(!row||row.role!=='OWNER'||!row.active||row.invite_revoked_at)
    fail(403,'FORBIDDEN','OWNER অনুমতি পরিবর্তিত');
  if(row.subscription_disabled_at||(row.subscription_mode!=='ONGOING'&&new Date(row.active_until).getTime()<=Date.now()))
    fail(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ');
}
function requestId(request:FastifyRequest):string{
  const raw=request.headers['idempotency-key'];
  if(typeof raw!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(raw))
    fail(422,'IDEMPOTENCY_REQUIRED','Variant request ID দিন');
  return raw as string;
}
async function claim(tx:PoolClient,shop:string,action:string,id:string,body:unknown){
  const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
  await tx.query("INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    [shop,action,id,hash]);
  const result=await tx.query("SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE",
    [shop,action,id]);
  if(!result.rowCount||result.rows[0].request_hash!==hash)
    fail(409,'IDEMPOTENCY_MISMATCH','একই অনুরোধে ভিন্ন Variant তথ্য');
  return result.rows[0].response_json??null;
}
async function complete(tx:PoolClient,shop:string,action:string,id:string,output:unknown){
  await tx.query("UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3",
    [shop,action,id,JSON.stringify(output)]);
}
async function audit(tx:PoolClient,shop:string,user:string,action:string,target:string,detail:unknown){
  await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)",
    [shop,user,action,target,JSON.stringify(detail)]);
}
async function restricted<T>(task:()=>Promise<T>):Promise<T>{
  try{return await task();}
  catch(e){
    if(e&&typeof e==='object'&&'code' in e){
      if(e.code==='23505')fail(409,'VARIANT_EXISTS','এই দোকানে SKU, product name বা size/color আগে থেকে আছে');
      if(e.code==='23503'||e.code==='23514')fail(409,'VARIANT_CONFLICT','Variant group অথবা stock state বদলেছে');
    }
    throw e;
  }
}
export function registerProductVariantRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/variant-groups',async request=>{
    const {shopId}=params.parse(request.params);
    const viewer=await member(request,shopId);
    const query=pageQuery.parse(request.query),after=decodeCursor(query.cursor,'group');
    return scopedTx(shopId,async tx=>{
      const r=await tx.query('SELECT id,name,unit_code AS "unitCode",category_id AS "categoryId" '+
        'FROM catalog_products WHERE shop_id=$1 AND variant_parent=true '+
        'AND ($2::text IS NULL OR (name,id)>($2::text,$3::uuid)) '+
        'ORDER BY name,id LIMIT $4',
        [shopId,after?.[0]??null,after?.[1]??null,query.limit+1]);
      const page=r.rows.slice(0,query.limit),last=page.at(-1);
      const groups=[];
      for(const row of page)
        groups.push({...row,...await listVariantPage(tx,shopId,row.id,
          viewer.role==='OWNER',GROUP_PREVIEW_LIMIT,null)});
      return {groups,nextCursor:r.rows.length>query.limit&&last?
        cursor([last.name,last.id]):null};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.get('/api/shops/:shopId/variant-groups/:parentId',async request=>{
    const {shopId,parentId}=groupParams.parse(request.params),viewer=await member(request,shopId);
    return scopedTx(shopId,async tx=>({
      group:await getVariantGroup(tx,shopId,parentId,viewer.role==='OWNER')
    }),{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.get('/api/shops/:shopId/variant-groups/:parentId/variants',async request=>{
    const {shopId,parentId}=groupParams.parse(request.params),viewer=await member(request,shopId);
    const query=pageQuery.parse(request.query),after=decodeCursor(query.cursor,'variant');
    return scopedTx(shopId,async tx=>{
      const parent=await tx.query('SELECT id FROM catalog_products '+
        'WHERE shop_id=$1 AND id=$2 AND variant_parent=true',[shopId,parentId]);
      if(!parent.rowCount)fail(404,'VARIANT_GROUP_NOT_FOUND','এই দোকানে Variant group পাওয়া যায়নি');
      return listVariantPage(tx,shopId,parentId,viewer.role==='OWNER',query.limit,after);
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/variant-groups',async(request,reply)=>{
    const {shopId}=params.parse(request.params),actor=await member(request,shopId,true);
    const body=groupBody.parse(request.body),idemKey=requestId(request),action='G08_CREATE_GROUP';
    const output=await restricted(()=>scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      const prior=await claim(tx,shopId,action,idemKey,body);
      if(prior)return {...prior,replayed:true};
      if(body.categoryId){
        const category=await tx.query("SELECT id FROM catalog_categories WHERE shop_id=$1 AND id=$2 AND archived_at IS NULL FOR SHARE",
          [shopId,body.categoryId]);
        if(!category.rowCount)fail(422,'CATEGORY_NOT_AVAILABLE','ক্যাটাগরি পাওয়া যায়নি');
      }
      const created=await tx.query("INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code,category_id,variant_parent) VALUES($1,$2,NULL,0,false,false,0,$3,$4,true) RETURNING id",
        [shopId,body.name,body.unitCode,body.categoryId]);
      const parentId=created.rows[0].id as string;
      await audit(tx,shopId,actor.id,'G08_VARIANT_GROUP_CREATED',parentId,body);
      const result={parentId,name:body.name,unitCode:body.unitCode};
      await complete(tx,shopId,action,idemKey,result);
      return {...result,replayed:false};
    }));
    return reply.code(output.replayed?200:201).send(output);
  });
  app.post('/api/shops/:shopId/variant-groups/:parentId/variants',async(request,reply)=>{
    const {shopId,parentId}=groupParams.parse(request.params),actor=await member(request,shopId,true);
    const body=variantBody.parse(request.body),idemKey=requestId(request),action='G08_CREATE_VARIANT_'+parentId;
    const output=await restricted(()=>scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      const prior=await claim(tx,shopId,action,idemKey,body);
      if(prior)return {...prior,replayed:true};
      const parent=await tx.query("SELECT id,name,unit_code,category_id,variant_parent,active,track_stock,stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE",
        [shopId,parentId]);
      if(!parent.rowCount||!parent.rows[0].variant_parent)fail(404,'VARIANT_PARENT_NOT_FOUND','Variant group পাওয়া যায়নি');
      const row=parent.rows[0];
      if(row.active||row.track_stock||Number(row.stock_on_hand)!==0||Number(row.reserved_pieces)!==0)
        fail(409,'VARIANT_PARENT_SELLABLE','Parent group-এ stock বা sale বন্ধ থাকতে হবে');
      const identity=(()=>{try{return defineVariant({size:body.size,color:body.color,sku:body.sku});}
        catch(e){return fail(422,'VARIANT_IDENTITY_INVALID',(e as Error).message);}})();
      const initial=(()=>{try{return quantityToBaseUnits(body.initialStockQuantity,row.unit_code as UnitCode);}
        catch(e){return fail(422,'VARIANT_STOCK_INVALID',(e as Error).message);}})();
      const name=row.name+' · '+[identity.size,identity.color].filter(Boolean).join(' / ');
      if(name.length>160)fail(422,'VARIANT_NAME_TOO_LONG','Variant নাম ১৬০ অক্ষরের বেশি');
      const result=await tx.query("INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,cost_price_minor,category_id,unit_code) VALUES($1,$2,$3,$4,$5,true,$6,$7,$8,$9) RETURNING id,barcode_code",
        [shopId,name,identity.sku,body.unitPriceMinor,body.active,initial,body.costPriceMinor,row.category_id,row.unit_code]);
      const productId=result.rows[0].id as string;
      await setProductStorefrontPublication(tx,shopId,actor.id,productId);
      await tx.query("INSERT INTO catalog_product_variants(shop_id,parent_product_id,product_id,size,color,combination_key,normalized_sku,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
        [shopId,parentId,productId,identity.size,identity.color,identity.combinationKey,identity.normalizedSku,actor.id]);
      if(initial>0)await tx.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'INITIAL',$4,0,$4,$5)",
        [shopId,productId,actor.id,initial,'Variant initial stock']);
      await audit(tx,shopId,actor.id,'G08_VARIANT_CREATED',productId,{parentId,...identity,
        initialBaseUnits:initial,unitCode:row.unit_code});
      const out={productId,parentId,name,sku:identity.sku,size:identity.size,color:identity.color,
        barcodeCode:result.rows[0].barcode_code as string,
        unitCode:row.unit_code as UnitCode,stockBaseUnits:String(initial)};
      await complete(tx,shopId,action,idemKey,out);
      return {...out,replayed:false};
    }));
    return reply.code(output.replayed?200:201).send(output);
  });
}
