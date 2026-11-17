import type {FastifyInstance,FastifyRequest} from 'fastify';
import {randomUUID,createHash} from 'node:crypto';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {lockAndQuoteBundle,BundleLockError} from './mus03-bundle-checkout-adapter.js';

const uuid=z.string().uuid(), positive=z.string().regex(/^[1-9][0-9]{0,5}$/);
const params=z.strictObject({shopId:uuid});
const recipeParams=params.extend({recipeId:uuid});
const recipeInput=z.strictObject({
  name:z.string().trim().min(2).max(120),
  kind:z.enum(['FIXED','DYNAMIC']).default('FIXED'),
  unitPriceMinor:z.number().int().min(0).max(10_000_000_000),
  components:z.array(z.strictObject({
    productId:uuid,sellingUnitId:uuid,
    quantityPerBundle:z.string().regex(/^(?:0|[1-9][0-9]{0,5})(?:\.[0-9]{1,3})?$/),
    allocatedPriceMinorPerBundle:z.number().int().min(0).max(10_000_000_000)
  })).min(1).max(50),
  reason:z.string().trim().min(8).max(240)
});
const fail=(status:number,code:string,message:string):never=>{throw new HttpError(status,code,message);};
async function member(request:FastifyRequest,shopId:string,owner=false):Promise<ShopActor>{
  if(!await actorFromRequest(request))return fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const m=await shopActor(request,shopId);
  if(!m||owner&&m.role!=='OWNER')return fail(403,'FORBIDDEN','দোকানের অনুমতি নেই');
  if(!activeSubscription(m))return fail(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ');
  return m;
}
function key(request:FastifyRequest){
  const h=request.headers['idempotency-key'];
  if(typeof h!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(h))
    return fail(422,'IDEMPOTENCY_REQUIRED','নিরাপদ request key দিন');
  return h;
}
export async function registerMixedBundleRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/mixed-bundles',async request=>{
    const {shopId}=params.parse(request.params);await member(request,shopId);
    return scopedTx(shopId,async tx=>{
      const rows=await tx.query(
        `SELECT id,version,name,kind,unit_price_minor::text,component_count,active,created_at
         FROM product_bundle_recipes WHERE shop_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100`,
        [shopId]);
      return {recipes:rows.rows};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/mixed-bundles',async(request,reply)=>{
    const {shopId}=params.parse(request.params),actor=await member(request,shopId,true);
    const body=recipeInput.parse(request.body);
    const idem=key(request),action='create_mixed_bundle_'+actor.id;
    const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const answer=await scopedTx(shopId,async tx=>{
      const checked=await tx.query(
        `SELECT m.active,m.role,m.invite_revoked_at,s.subscription_mode,
          s.active_until,s.subscription_disabled_at
         FROM memberships m JOIN shops s ON s.id=m.shop_id
         WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m,s`,
        [shopId,actor.id]);
      const m=checked.rows[0];
      if(!m?.active||m.role!=='OWNER'||m.invite_revoked_at)
        fail(403,'BUNDLE_OWNER_REQUIRED','শুধু মালিক Bundle বানাতে পারেন');
      if(m.subscription_disabled_at||
         m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now())
        fail(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ');
      await tx.query(
        'INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [shopId,action,idem,hash]);
      const idemRow=await tx.query<{request_hash:string;response_json:unknown}>(
        'SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',
        [shopId,action,idem]);
      if(idemRow.rows[0]?.request_hash!==hash)
        fail(409,'BUNDLE_IDEMPOTENCY_MISMATCH','একই key-তে ভিন্ন recipe');
      if(idemRow.rows[0]?.response_json)return {result:idemRow.rows[0].response_json,replayed:true};
      const ordered=[...body.components].sort((a,b)=>a.productId.localeCompare(b.productId)
        ||a.sellingUnitId.localeCompare(b.sellingUnitId));
      const profiles=new Map<string,{id:string;product_id:string;code:string;version:number;
        base_units_per_unit:string;active:boolean;product_active:boolean;track_stock:boolean}>();
      for(const item of ordered){
        const lookup=item.productId+'|'+item.sellingUnitId;
        if(profiles.has(lookup))continue;
        const q=await tx.query<{
          id:string;product_id:string;code:string;version:number;
          base_units_per_unit:string;active:boolean;product_active:boolean;track_stock:boolean}>(
          `SELECT u.id,u.product_id,u.code,u.version,u.base_units_per_unit::text,
            u.active,p.active AS product_active,p.track_stock
            FROM product_selling_units u JOIN catalog_products p
             ON p.shop_id=u.shop_id AND p.id=u.product_id
            WHERE u.shop_id=$1 AND u.product_id=$2 AND u.id=$3
            FOR UPDATE OF p FOR SHARE OF u`,
          [shopId,item.productId,item.sellingUnitId]);
        if(!q.rows[0]?.active||!q.rows[0].product_active||!q.rows[0].track_stock)
          fail(422,'BUNDLE_COMPONENT_UNAVAILABLE','একটি component বন্ধ বা stock tracking নেই');
        profiles.set(lookup,q.rows[0]);
      }
      let sum=0n;
      for(const item of body.components){
        const p=profiles.get(item.productId+'|'+item.sellingUnitId)!;
        const mills=BigInt(Math.round(Number(item.quantityPerBundle)*1000));
        const base=mills*BigInt(p.base_units_per_unit);
        if(mills<1n||base%1000n!==0n||base/1000n>1000000000n)
          fail(422,'BUNDLE_COMPONENT_BASE_INVALID','প্রতিটি পণ্যের পূর্ণ base quantity থাকতে হবে');
        sum+=BigInt(item.allocatedPriceMinorPerBundle);
      }
      if(sum!==BigInt(body.unitPriceMinor))
        fail(422,'BUNDLE_PRICE_ALLOCATION_MISMATCH','Component দামের যোগফল Bundle দামের সমান নয়');
      const recipeId=randomUUID();
      await tx.query(
        `INSERT INTO product_bundle_recipes
         (shop_id,id,version,name,kind,unit_price_minor,component_count,created_by)
         VALUES($1,$2,1,$3,$4,$5,$6,$7)`,
        [shopId,recipeId,body.name,body.kind,body.unitPriceMinor,body.components.length,actor.id]);
      for(const [index,item] of body.components.entries()){
        const profile=profiles.get(item.productId+'|'+item.sellingUnitId)!;
        await tx.query(
          `INSERT INTO product_bundle_components
           (shop_id,recipe_id,recipe_version,component_position,product_id,
            selling_unit_id,selling_unit_version,selling_unit_code,
            quantity_per_bundle,base_units_per_selling_unit,allocated_price_minor_per_bundle)
           VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [shopId,recipeId,index,item.productId,item.sellingUnitId,profile.version,
           profile.code,item.quantityPerBundle,profile.base_units_per_unit,
           item.allocatedPriceMinorPerBundle]);
      }
      await tx.query(
        `INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
         VALUES($1,$2,'MUS03_BUNDLE_PUBLISHED',$3,$4::jsonb)`,
        [shopId,actor.id,recipeId,JSON.stringify({name:body.name,componentCount:body.components.length,reason:body.reason})]);
      const response={id:recipeId,version:'1',name:body.name,unitPriceMinor:String(body.unitPriceMinor)};
      await tx.query(
        'UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',
        [shopId,action,idem,JSON.stringify(response)]);
      return {result:response,replayed:false};
    });
    reply.code(answer.replayed?200:201);return answer.result;
  });
  app.get('/api/shops/:shopId/mixed-bundles/:recipeId/quote',async request=>{
    const x=recipeParams.parse(request.params),actor=await member(request,x.shopId);
    const q=z.strictObject({bundleQuantity:positive.default('1'),version:positive.default('1')})
      .parse(request.query);
    try{
      return scopedTx(x.shopId,async tx=>{
        const result=await lockAndQuoteBundle(tx,actor,{
          recipeId:x.recipeId,recipeVersion:q.version,bundleQuantity:q.bundleQuantity
        });
        return {snapshot:result.snapshot,stock:result.componentStockLocks};
      });
    }catch(e){
      if(e instanceof BundleLockError)throw new HttpError(e.statusCode,e.code,e.code);
      throw e;
    }
  });
  app.post('/api/shops/:shopId/mixed-bundles/:recipeId/archive',async request=>{
    const x=recipeParams.parse(request.params),actor=await member(request,x.shopId,true);
    const body=z.strictObject({version:z.number().int().min(1),reason:z.string().trim().min(8).max(240)})
      .parse(request.body);
    return scopedTx(x.shopId,async tx=>{
      const m=await tx.query('SELECT role,active,invite_revoked_at FROM memberships WHERE shop_id=$1 AND user_id=$2 FOR SHARE',
        [x.shopId,actor.id]);
      if(!m.rows[0]?.active||m.rows[0].role!=='OWNER'||m.rows[0].invite_revoked_at)
        fail(403,'BUNDLE_OWNER_REQUIRED','শুধু মালিক Bundle বন্ধ করতে পারেন');
      const changed=await tx.query(
        `UPDATE product_bundle_recipes SET active=false WHERE shop_id=$1 AND id=$2
          AND version=$3 AND active RETURNING id`,
        [x.shopId,x.recipeId,body.version]);
      if(changed.rowCount===1)await tx.query(
        `INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
         VALUES($1,$2,'MUS03_BUNDLE_ARCHIVED',$3,$4::jsonb)`,
        [x.shopId,actor.id,x.recipeId,JSON.stringify(body)]);
      return {archived:true};
    });
  });
}
