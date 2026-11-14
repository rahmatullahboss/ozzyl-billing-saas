import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {
  SMART_SCAN_CODE,validateSmartScanDefinition,type SmartScanDefinition
} from '../../shared/smart-pack-contract.js';

const uuid=z.string().uuid();
const params=z.object({shopId:uuid}),groupParams=params.extend({groupId:uuid});
const codeSchema=z.string().regex(SMART_SCAN_CODE);
const itemSchema=z.object({
  productId:uuid,suggestedBaseUnits:z.string().regex(/^[1-9][0-9]{0,9}$/)
}).strict();
const createBody=z.object({
  kind:z.enum(['SINGLE_PACK','MIXED_BOX','SHELF_BIN']),
  label:z.string().trim().min(2).max(100),items:z.array(itemSchema).min(1).max(50)
}).strict();
const fail=(status:number,code:string,message:string):never=>{
  throw new HttpError(status,code,message);
};
async function member(request:FastifyRequest,shopId:string,ownerOnly=false):Promise<ShopActor>{
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const actor=await shopActor(request,shopId);
  if(!actor)fail(403,'FORBIDDEN','এই দোকানে অনুমতি নেই');
  if(ownerOnly&&actor!.role!=='OWNER')fail(403,'FORBIDDEN','শুধু OWNER Smart Pack পরিচালনা করবেন');
  if(ownerOnly&&!activeSubscription(actor!))fail(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ হয়েছে');
  return actor!;
}
async function lockOwner(tx:PoolClient,shopId:string,userId:string){
  const r=await tx.query(
    "SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at "+
    "FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m,s",
    [shopId,userId]
  );
  const m=r.rows[0];
  if(!m||!m.active||m.invite_revoked_at||m.role!=='OWNER')
    fail(403,'FORBIDDEN','OWNER অনুমতি বাতিল হয়েছে');
  if(m.subscription_disabled_at||
    (m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now()))
    fail(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ হয়েছে');
}
function requestKey(request:FastifyRequest){
  const value=request.headers['idempotency-key'];
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(value))
    fail(422,'IDEMPOTENCY_REQUIRED','Smart Pack request ID দিন');
  return value as string;
}
async function claim(tx:PoolClient,shopId:string,action:string,key:string,body:unknown){
  const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
  await tx.query("INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
    [shopId,action,key,hash]);
  const r=await tx.query("SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE",
    [shopId,action,key]);
  if(!r.rowCount||r.rows[0].request_hash!==hash)
    fail(409,'IDEMPOTENCY_MISMATCH','একই request ID-তে ভিন্ন তথ্য');
  return r.rows[0].response_json??null;
}
async function complete(tx:PoolClient,shopId:string,action:string,key:string,result:unknown){
  await tx.query("UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3",
    [shopId,action,key,JSON.stringify(result)]);
}
async function audit(tx:PoolClient,shopId:string,userId:string,action:string,targetId:string,detail:unknown){
  await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)",
    [shopId,userId,action,targetId,JSON.stringify(detail)]);
}

/** Resolve a scan selection, not a sale. This method does not change stock. */
export async function resolveSmartScanCode(shopId:string,rawCode:string,actorUserId:string){
  const code=codeSchema.parse(rawCode);
  return scopedTx(shopId,async tx=>{
    // Re-check authority in the same RLS transaction and hold the verified
    // member/tenant scope through the read. Revoked or expired scanner access
    // cannot race a stale pre-transaction HTTP authentication result.
    const authority=await tx.query(
      "SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at "+
      "FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m,s",
      [shopId,actorUserId]
    );
    const grant=authority.rows[0];
    if(!grant||!grant.active||grant.invite_revoked_at||!['OWNER','CASHIER'].includes(grant.role))
      fail(403,'FORBIDDEN','এই দোকানে স্ক্যান করার অনুমতি নেই');
    if(grant.subscription_disabled_at||
      (grant.subscription_mode!=='ONGOING'&&new Date(grant.active_until).getTime()<=Date.now()))
      fail(403,'SUBSCRIPTION_EXPIRED','এই দোকানের মেয়াদ শেষ হয়েছে');
    const found=await tx.query(
      "SELECT id,label,kind,code FROM retail_scan_groups WHERE shop_id=$1 AND code=$2 AND active=true",
      [shopId,code]
    );
    if(!found.rowCount)fail(404,'SMART_SCAN_NOT_FOUND','এই দোকানে সক্রিয় Box/Shelf কোড নেই');
    const group=found.rows[0];
    const r=await tx.query(
      "SELECT i.suggested_base_units::text AS \"suggestedBaseUnits\", "+
      "p.id,p.name,p.sku,p.barcode_code AS \"barcodeCode\",p.unit_price_minor::text AS \"priceMinor\", "+
      "p.unit_code AS \"unitCode\",p.active,p.variant_parent AS \"variantParent\",p.track_stock AS \"trackStock\", "+
      "p.stock_on_hand::text AS \"stockBaseUnits\",p.reserved_pieces::text AS \"reservedBaseUnits\" "+
      "FROM retail_scan_group_items i JOIN catalog_products p ON p.shop_id=i.shop_id AND p.id=i.product_id "+
      "WHERE i.shop_id=$1 AND i.group_id=$2 ORDER BY p.name,p.id",
      [shopId,group.id]
    );
    if(!r.rowCount||r.rows.some(x=>!x.active||x.variantParent))
      fail(409,'SMART_SCAN_STALE','বক্সের কোনো পণ্য নিষ্ক্রিয় হয়েছে; OWNER-এর যাচাই প্রয়োজন');
    const items=r.rows.map(x=>{
      const available=BigInt(x.stockBaseUnits)-BigInt(x.reservedBaseUnits);
      const price=Number(x.priceMinor),onHand=Number(x.stockBaseUnits),reserved=Number(x.reservedBaseUnits);
      const suggested=Number(x.suggestedBaseUnits);
      if(![price,onHand,reserved,suggested].every(Number.isSafeInteger)||available<0n)
        fail(409,'SMART_SCAN_INVALID_STOCK','পণ্যের স্টক বা দাম যাচাই করা যায়নি');
      return {
        product:{id:x.id,name:x.name,sku:x.sku??'',barcodeCode:x.barcodeCode,unitPriceMinor:price,
          active:true,trackStock:x.trackStock,unitCode:x.unitCode,stockOnHand:onHand,
          reservedPieces:reserved,availablePieces:Number(available)},
        suggestedBaseUnits:suggested
      };
    });
    return {scanGroup:{id:group.id,code:group.code,kind:group.kind,label:group.label,items}};
  });
}

export function registerSmartScanRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/scan-groups',async request=>{
    const {shopId}=params.parse(request.params);
    await member(request,shopId,true);
    const {limit,offset}=z.object({limit:z.coerce.number().int().min(1).max(100).default(50),
      offset:z.coerce.number().int().min(0).max(10000).default(0)}).strict().parse(request.query);
    return scopedTx(shopId,async tx=>{
      const r=await tx.query(
        "SELECT g.id,g.code,g.kind,g.label,g.active,g.created_at AS \"createdAt\", "+
        "count(i.product_id)::int AS \"productCount\" FROM retail_scan_groups g "+
        "LEFT JOIN retail_scan_group_items i ON i.shop_id=g.shop_id AND i.group_id=g.id "+
        "WHERE g.shop_id=$1 GROUP BY g.id ORDER BY g.created_at DESC,g.id DESC LIMIT $2 OFFSET $3",
        [shopId,limit,offset]
      );
      return {groups:r.rows};
    });
  });
  app.post('/api/shops/:shopId/scan-groups',async (request,reply)=>{
    const {shopId}=params.parse(request.params);
    const actor=await member(request,shopId,true);
    const raw=createBody.parse(request.body);
    let input:SmartScanDefinition;
    try{input=validateSmartScanDefinition(raw);}
    catch(e){fail(422,(e as Error).message,'বক্সের ধরন, পণ্য বা পরিমাণ সঠিক নয়');}
    const key=requestKey(request);
    const output=await scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      const prior=await claim(tx,shopId,'SMART_SCAN_CREATE',key,input);
      if(prior)return prior;
      const ids=input.items.map(item=>item.productId).sort();
      const found=await tx.query(
        "SELECT id,active,variant_parent FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE",
        [shopId,ids]
      );
      if(found.rowCount!==ids.length||found.rows.some(p=>!p.active||p.variant_parent))
        fail(409,'SMART_SCAN_PRODUCT_UNAVAILABLE','নির্বাচিত পণ্য এখন সক্রিয় নেই');
      const saved=await tx.query(
        "INSERT INTO retail_scan_groups(shop_id,kind,label,created_by) VALUES($1,$2,$3,$4) RETURNING id,code,kind,label,active",
        [shopId,input.kind,input.label,actor.id]
      );
      const group=saved.rows[0];
      for(const item of input.items){
        await tx.query(
          "INSERT INTO retail_scan_group_items(shop_id,group_id,product_id,suggested_base_units) VALUES($1,$2,$3,$4)",
          [shopId,group.id,item.productId,item.suggestedBaseUnits]
        );
      }
      await audit(tx,shopId,actor.id,'SMART_SCAN_GROUP_CREATED',group.id,
        {kind:input.kind,code:group.code,items:input.items});
      const result={group};
      await complete(tx,shopId,'SMART_SCAN_CREATE',key,result);
      return result;
    });
    return reply.code(201).send(output);
  });
  app.post('/api/shops/:shopId/scan-groups/:groupId/disable',async request=>{
    const {shopId,groupId}=groupParams.parse(request.params);
    const actor=await member(request,shopId,true),key=requestKey(request);
    return scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      const prior=await claim(tx,shopId,'SMART_SCAN_DISABLE',key,{groupId});
      if(prior)return prior;
      const r=await tx.query(
        "UPDATE retail_scan_groups SET active=false,updated_at=now() WHERE shop_id=$1 AND id=$2 AND active=true RETURNING id,code",
        [shopId,groupId]
      );
      if(!r.rowCount)fail(409,'SMART_SCAN_ALREADY_DISABLED','বক্সটি আর সক্রিয় নেই');
      await audit(tx,shopId,actor.id,'SMART_SCAN_GROUP_DISABLED',groupId,{code:r.rows[0].code});
      const result={id:groupId,active:false};
      await complete(tx,shopId,'SMART_SCAN_DISABLE',key,result);
      return result;
    });
  });
}
