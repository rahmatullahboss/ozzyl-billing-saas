import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {MAX_PIECES} from '../stock.js';

const uuid=z.string().uuid();
const params=z.object({shopId:uuid,productId:uuid});
const unitParams=params.extend({unitId:uuid});
const unitInput=z.object({
  label:z.string().trim().min(2).max(48),
  baseUnitsPerUnit:z.number().int().min(1).max(MAX_PIECES),
  unitPriceMinor:z.number().int().nonnegative().safe().max(10_000_000_000),
  wholesalePriceMinor:z.number().int().nonnegative().safe().max(10_000_000_000).nullable().optional()
}).strict();
const changeInput=z.object({
  unitPriceMinor:z.number().int().nonnegative().safe().max(10_000_000_000).optional(),
  wholesalePriceMinor:z.number().int().nonnegative().safe().max(10_000_000_000).nullable().optional(),
  active:z.boolean().optional()
}).strict().refine(x=>Object.keys(x).length>0);
const fail=(status:number,code:string,message:string):never=>{
  throw new HttpError(status,code,message);
};
async function member(request:FastifyRequest,shopId:string,ownerOnly=false):Promise<ShopActor>{
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const actor=await shopActor(request,shopId);
  if(!actor)fail(403,'FORBIDDEN','এই দোকানে অনুমতি নেই');
  if(ownerOnly&&actor!.role!=='OWNER')fail(403,'OWNER_ONLY','শুধু দোকানের মালিক selling unit পরিবর্তন করবেন');
  if(ownerOnly&&!activeSubscription(actor!))fail(403,'SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ');
  return actor!;
}
async function ownerLock(tx:PoolClient,shopId:string,actorId:string){
  const r=await tx.query(
    "SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at "+
    "FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m,s",
    [shopId,actorId]);
  const a=r.rows[0];
  if(!a||a.role!=='OWNER'||!a.active||a.invite_revoked_at||
    a.subscription_disabled_at||(a.subscription_mode!=='ONGOING'&&new Date(a.active_until).getTime()<=Date.now()))
    fail(403,'UNIT_OWNER_REVOKED','মালিকের অনুমতি বা মেয়াদ পরিবর্তিত হয়েছে');
}
function key(request:FastifyRequest){
  const k=request.headers['idempotency-key'];
  if(typeof k!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(k))
    fail(422,'IDEMPOTENCY_REQUIRED','নিরাপদ request ID প্রয়োজন');
  return k as string;
}
async function claim(tx:PoolClient,shopId:string,action:string,k:string,body:unknown){
  const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
  await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [shopId,action,k,hash]);
  const prior=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',
    [shopId,action,k]);
  if(!prior.rowCount||prior.rows[0].request_hash!==hash)
    fail(409,'IDEMPOTENCY_MISMATCH','একই request ID-তে ভিন্ন selling unit');
  return prior.rows[0].response_json??null;
}
async function audit(tx:PoolClient,shopId:string,actorId:string,action:string,id:string,detail:unknown){
  await tx.query('INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [shopId,actorId,action,id,JSON.stringify(detail)]);
}
function view(u:Record<string,unknown>,owner:boolean){
  return {
    id:u.id,productId:u.product_id,label:u.label,
    baseUnitsPerUnit:Number(u.base_units_per_unit),
    unitPriceMinor:Number(u.unit_price_minor),
    ...(owner?{wholesalePriceMinor:u.wholesale_price_minor===null?null:Number(u.wholesale_price_minor)}:{}),
    barcodeCode:u.barcode_code,active:u.active
  };
}
export function registerSaleUnitRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/products/:productId/sale-units',async request=>{
    const {shopId,productId}=params.parse(request.params);
    const actor=await member(request,shopId);
    return scopedTx(shopId,async tx=>{
      const p=await tx.query('SELECT 1 FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopId,productId]);
      if(!p.rowCount)fail(404,'PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি');
      const r=await tx.query(
        'SELECT * FROM product_sale_units WHERE shop_id=$1 AND product_id=$2 ORDER BY active DESC,base_units_per_unit,label,id',
        [shopId,productId]);
      return {units:r.rows.map(x=>view(x,actor.role==='OWNER'))};
    });
  });
  app.post('/api/shops/:shopId/products/:productId/sale-units',async(request,reply)=>{
    const {shopId,productId}=params.parse(request.params),actor=await member(request,shopId,true);
    const input=unitInput.parse(request.body),k=key(request);
    const data=await scopedTx(shopId,async tx=>{
      await ownerLock(tx,shopId,actor.id);
      const previous=await claim(tx,shopId,'SALE_UNIT_CREATE',k,{productId,...input});
      if(previous)return {...previous,replayed:true};
      const product=await tx.query(
        'SELECT active,variant_parent,unit_code FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR SHARE',
        [shopId,productId]);
      if(!product.rowCount||!product.rows[0].active||product.rows[0].variant_parent)
        fail(409,'PRODUCT_UNAVAILABLE','সক্রিয় সাধারণ পণ্য নির্বাচন করুন');
      // All configured factors count canonical smallest base units: PCS, grams, ml or mm.
      let r:{rows:Record<string,unknown>[]};
      try{
        r=await tx.query(
          'INSERT INTO product_sale_units(shop_id,product_id,label,base_units_per_unit,unit_price_minor,wholesale_price_minor,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
          [shopId,productId,input.label,input.baseUnitsPerUnit,input.unitPriceMinor,input.wholesalePriceMinor??null,actor.id]);
      }catch(error){
        if((error as {code?:string}).code==='23505')
          fail(409,'SALE_UNIT_DUPLICATE','এই পণ্যের একই নামের selling unit আগে থেকেই আছে');
        throw error;
      }
      const unit=view(r.rows[0],true);
      await audit(tx,shopId,actor.id,'SALE_UNIT_CREATED',String(r.rows[0].id),
        {productId,label:input.label,factor:input.baseUnitsPerUnit,retailMinor:input.unitPriceMinor});
      await tx.query("UPDATE idempotency_keys SET response_json=$3::jsonb WHERE shop_id=$1 AND action='SALE_UNIT_CREATE' AND idem_key=$2",
        [shopId,k,JSON.stringify({unit})]);
      return {unit,replayed:false};
    });
    return reply.code(data.replayed?200:201).send(data);
  });
  app.patch('/api/shops/:shopId/products/:productId/sale-units/:unitId',async request=>{
    const {shopId,productId,unitId}=unitParams.parse(request.params);
    const actor=await member(request,shopId,true),input=changeInput.parse(request.body),k=key(request);
    return scopedTx(shopId,async tx=>{
      await ownerLock(tx,shopId,actor.id);
      const previous=await claim(tx,shopId,'SALE_UNIT_UPDATE',k,{productId,unitId,...input});
      if(previous)return {...previous,replayed:true};
      const prior=await tx.query('SELECT * FROM product_sale_units WHERE shop_id=$1 AND product_id=$2 AND id=$3 FOR UPDATE',
        [shopId,productId,unitId]);
      if(!prior.rowCount)fail(404,'SALE_UNIT_NOT_FOUND','Selling unit পাওয়া যায়নি');
      const from=prior.rows[0];
      const changed=await tx.query(
        'UPDATE product_sale_units SET unit_price_minor=$4,wholesale_price_minor=$5,active=$6,updated_at=now() WHERE shop_id=$1 AND product_id=$2 AND id=$3 RETURNING *',
        [shopId,productId,unitId,input.unitPriceMinor??from.unit_price_minor,
          input.wholesalePriceMinor===undefined?from.wholesale_price_minor:input.wholesalePriceMinor,
          input.active??from.active]);
      const unit=view(changed.rows[0],true);
      await audit(tx,shopId,actor.id,'SALE_UNIT_UPDATED',unitId,
        {productId,before:{retailMinor:String(from.unit_price_minor),active:from.active},after:input});
      await tx.query("UPDATE idempotency_keys SET response_json=$3::jsonb WHERE shop_id=$1 AND action='SALE_UNIT_UPDATE' AND idem_key=$2",
        [shopId,k,JSON.stringify({unit})]);
      return {unit,replayed:false};
    });
  });
}
