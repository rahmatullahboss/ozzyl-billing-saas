/** PRC-01 owner-only general product price center.
 * Reuses catalog_products, purchase receipt evidence, existing MUS01 immutable
 * price versions and idempotency_keys. NO second price writer, new ledger or
 * Pharmacy MRP mutation. Historical invoice/COGS/payment rows are untouched.
 */
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {isUnitCode,type UnitCode} from '../../shared/quantity-units.js';
import {priceChangeInput,previewDigest,orderedRows,evaluateProductPrice,type PriceChangeRow} from './global-price-center-domain.js';

const uuid=z.string().uuid();
const params=z.strictObject({shopId:uuid});
const listQuery=z.strictObject({
 search:z.string().trim().max(80).default(''),
 offset:z.coerce.number().int().min(0).max(100000).default(0),
 limit:z.coerce.number().int().min(1).max(100).default(30),
 targetMarginBps:z.coerce.number().int().min(0).max(8000).default(2000)
});
const historyQuery=z.strictObject({productId:uuid.optional(),offset:z.coerce.number().int().min(0).max(100000).default(0),
 limit:z.coerce.number().int().min(1).max(100).default(25)});
const publishInput=priceChangeInput.safeExtend({previewDigest:z.string().regex(/^[a-f0-9]{64}$/),confirmed:z.literal(true)});
const moneyMax=10000000000n;
const fail=(status:number,code:string):never=>{throw new HttpError(status,code,code);};
const str=(v:unknown)=>v===null||v===undefined?null:String(v);
type ProductRow={
 id:string;name:string;sku:string|null;unit_code:string;unit_price_minor:string;cost_price_minor:string|null;
 active:boolean;variant_parent:boolean;version:number;unit_retail_minor:string;regulated:boolean;
};
async function requireOwner(request:FastifyRequest,shopId:string):Promise<ShopActor>{
 if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED');
 const actor=await shopActor(request,shopId);
 if(!actor)throw new HttpError(403,'PRICE_CENTER_OWNER_REQUIRED','PRICE_CENTER_OWNER_REQUIRED');
 if(actor.role!=='OWNER')fail(403,'PRICE_CENTER_OWNER_REQUIRED');
 if(!activeSubscription(actor))fail(403,'SUBSCRIPTION_EXPIRED');
 return actor;
}
async function ownerInTx(tx:PoolClient,shopId:string,actorId:string,lock:boolean){
 const r=await tx.query<{
  role:string;active:boolean;invite_revoked_at:Date|null;subscription_mode:string;
  active_until:Date;subscription_disabled_at:Date|null
 }>(`SELECT m.role,m.active,m.invite_revoked_at,s.subscription_mode,s.active_until,s.subscription_disabled_at
 FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2
 ${lock?'FOR SHARE OF m,s':''}`,[shopId,actorId]);
 const m=r.rows[0];
 if(!m||!m.active||m.role!=='OWNER'||m.invite_revoked_at)fail(403,'PRICE_CENTER_OWNER_REVOKED');
 if(m.subscription_disabled_at||(m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now()))
  fail(403,'SUBSCRIPTION_EXPIRED');
}
function productQuery(lock:boolean){
 return `SELECT p.id,p.name,p.sku,p.unit_code,p.unit_price_minor::text,p.cost_price_minor::text,
  p.active,p.variant_parent,u.version,u.retail_price_minor::text AS unit_retail_minor,
  EXISTS(SELECT 1 FROM pharmacy_product_controls ph WHERE ph.shop_id=p.shop_id AND ph.product_id=p.id) AS regulated
 FROM catalog_products p JOIN product_selling_units u ON u.shop_id=p.shop_id AND u.product_id=p.id AND u.is_default
 WHERE p.shop_id=$1 AND p.id=ANY($2::uuid[]) ORDER BY p.id ${lock?'FOR UPDATE OF p,u':''}`;
}
async function currentRows(tx:PoolClient,shopId:string,rows:readonly PriceChangeRow[],lock:boolean){
 const expected=orderedRows(rows);
 const r=await tx.query<ProductRow>(productQuery(lock),[shopId,expected.map(x=>x.productId)]);
 if(r.rows.length!==expected.length)fail(409,'PRICE_CENTER_PRODUCT_CHANGED');
 const items=[];
 for(let i=0;i<r.rows.length;i++){
  const x=r.rows[i],p=expected[i];
  if(!x||x.id!==p.productId||!x.active||x.variant_parent||x.regulated
   ||x.unit_price_minor!==p.oldPriceMinor||x.unit_retail_minor!==p.oldPriceMinor
   ||x.cost_price_minor!==p.expectedCostPriceMinor||x.version!==p.expectedUnitVersion)
   fail(409,'PRICE_CENTER_STALE_OR_RESTRICTED');
  items.push({productId:x.id,name:x.name,unitCode:x.unit_code,
   oldPriceMinor:x.unit_price_minor,newPriceMinor:p.newPriceMinor,
   oldCostMinor:x.cost_price_minor,unitVersion:x.version});
 }
 return items;
}
function keyFor(request:FastifyRequest):string{
 const value=request.headers['idempotency-key'];
 if(typeof value!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(value))fail(422,'PRICE_CENTER_IDEMPOTENCY_KEY_REQUIRED');
 return value as string;
}
function hash(value:unknown){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
const guard=async(reply:any,run:()=>Promise<unknown>)=>{
 try{return await run();}
 catch(e){
  if(e instanceof ZodError)return reply.code(422).send({code:'PRICE_CENTER_INVALID_INPUT',message:'মূল্য পরিবর্তনের তথ্য সঠিক নয়'});
  if(e&&typeof e==='object'&&'code'in e){
   if(e.code==='23514')return reply.code(409).send({code:'PRICE_CENTER_UNIT_CONFLICT',message:'পণ্যের ইউনিট বা মূল্য পরিবর্তিত হয়েছে'});
   if(e.code==='40001'||e.code==='40P01')return reply.code(409).send({code:'PRICE_CENTER_RETRY',message:'অন্য পরিবর্তনের সঙ্গে সংঘর্ষ হয়েছে, পুনরায় যাচাই করুন'});
  }
  throw e;
 }
};
export function registerGlobalPriceCenterRoutes(app:FastifyInstance):void{
 app.get('/api/shops/:shopId/retail/price-center',{config:{rateLimit:{max:40,timeWindow:'1 minute'}}},(request,reply)=>guard(reply,async()=>{
  const {shopId}=params.parse(request.params),actor=await requireOwner(request,shopId),q=listQuery.parse(request.query);
  const result=await scopedTx(shopId,async tx=>{
   await ownerInTx(tx,shopId,actor.id,false);
   const product=await tx.query<{
    id:string;name:string;sku:string|null;unit_code:string;unit_price_minor:string;cost_price_minor:string|null;
    version:number;regulated:boolean;
    last_cost:string|null;last_qty:string|null;prev_cost:string|null;prev_qty:string|null;
   }>(`WITH selected AS (
    SELECT p.id,p.name,p.sku,p.unit_code,p.unit_price_minor,p.cost_price_minor
    FROM catalog_products p WHERE p.shop_id=$1 AND p.active AND NOT p.variant_parent
    AND ($2::text='' OR strpos(lower(p.name),lower($2))>0 OR strpos(lower(coalesce(p.sku,'')),lower($2))>0)
    ORDER BY p.name,p.id LIMIT $3 OFFSET $4
   )
   SELECT s.id,s.name,s.sku,s.unit_code,s.unit_price_minor::text,s.cost_price_minor::text,
    u.version,EXISTS(SELECT 1 FROM pharmacy_product_controls ph WHERE ph.shop_id=$1 AND ph.product_id=s.id) AS regulated,
    last_grn.received_cost_minor::text AS last_cost,last_grn.received_base_units::text AS last_qty,
    prev_grn.received_cost_minor::text AS prev_cost,prev_grn.received_base_units::text AS prev_qty
   FROM selected s
   JOIN product_selling_units u ON u.shop_id=$1 AND u.product_id=s.id AND u.is_default
   LEFT JOIN LATERAL (
    SELECT l.received_cost_minor,l.received_base_units
    FROM purchase_receipt_lines l JOIN purchase_receipts r ON r.shop_id=l.shop_id AND r.id=l.receipt_id
    WHERE l.shop_id=$1 AND l.product_id=s.id AND l.received_base_units>0
    ORDER BY r.created_at DESC,l.id DESC LIMIT 1
   ) last_grn ON true
   LEFT JOIN LATERAL (
    SELECT l.received_cost_minor,l.received_base_units
    FROM purchase_receipt_lines l JOIN purchase_receipts r ON r.shop_id=l.shop_id AND r.id=l.receipt_id
    WHERE l.shop_id=$1 AND l.product_id=s.id AND l.received_base_units>0
    ORDER BY r.created_at DESC,l.id DESC OFFSET 1 LIMIT 1
   ) prev_grn ON true ORDER BY s.name,s.id`,[shopId,q.search,q.limit+1,q.offset]);
   const items=product.rows.slice(0,q.limit).map(x=>{
    if(!isUnitCode(x.unit_code))throw Error('INVALID_CATALOG_UNIT');
    return {...evaluateProductPrice({
     productId:x.id,name:x.name,sku:x.sku,unitCode:x.unit_code,currentPriceMinor:x.unit_price_minor,
     catalogCostMinor:x.cost_price_minor,lastReceiptCostMinor:x.last_cost,lastReceiptBaseUnits:x.last_qty,
     previousReceiptCostMinor:x.prev_cost,previousReceiptBaseUnits:x.prev_qty,
     marginBps:q.targetMarginBps,regulated:x.regulated
    }),unitVersion:x.version};
   });
   return {items,hasMore:product.rows.length>q.limit,nextOffset:product.rows.length>q.limit?q.offset+q.limit:null,
    targetMarginBps:q.targetMarginBps,readOnly:true};
  },{readOnly:true,isolation:'REPEATABLE READ'});
  return reply.header('cache-control','no-store').send(result);
 }));
 app.post('/api/shops/:shopId/retail/price-center/preview',{config:{rateLimit:{max:15,timeWindow:'1 minute'}}},(request,reply)=>guard(reply,async()=>{
  const {shopId}=params.parse(request.params),actor=await requireOwner(request,shopId),input=priceChangeInput.parse(request.body);
  const result=await scopedTx(shopId,async tx=>{
   await ownerInTx(tx,shopId,actor.id,false);
   const rows=await currentRows(tx,shopId,input.rows,false);
   return {
    previewDigest:previewDigest(shopId,input),reason:input.reason,rows,
    changedCount:rows.length,approvalRequired:true,applied:false,
    existingInvoicesUnchanged:true
   };
  },{readOnly:true,isolation:'REPEATABLE READ'});
  return reply.header('cache-control','no-store').send(result);
 }));
 app.post('/api/shops/:shopId/retail/price-center/publish',{config:{rateLimit:{max:6,timeWindow:'1 minute'}}},(request,reply)=>guard(reply,async()=>{
  const {shopId}=params.parse(request.params),actor=await requireOwner(request,shopId),raw=publishInput.parse(request.body);
  const {previewDigest:approvalDigest,confirmed,...input}=raw;
  if(previewDigest(shopId,input)!==approvalDigest)fail(409,'PRICE_CENTER_PREVIEW_CHANGED');
  const key=keyFor(request),action='RETAIL_PRICE_CENTER_PUBLISH',requestHash=hash({shopId,approvalDigest,reason:input.reason,rows:orderedRows(input.rows)});
  const result=await scopedTx(shopId,async tx=>{
   await ownerInTx(tx,shopId,actor.id,true);
   await tx.query(`INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash)
    VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[shopId,action,key,requestHash]);
   const idem=await tx.query<{request_hash:string;response_json:any}>(`SELECT request_hash,response_json FROM idempotency_keys
     WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE`,[shopId,action,key]);
   if(idem.rowCount!==1||idem.rows[0].request_hash!==requestHash)fail(409,'PRICE_CENTER_IDEMPOTENCY_CONFLICT');
   if(idem.rows[0].response_json)return {...idem.rows[0].response_json,replayed:true};
   const rows=await currentRows(tx,shopId,input.rows,true);
   // MUS01's existing default unit trigger records immutable before/after
   // versions and enforces the canonical default-unit price sync.
   await tx.query("SELECT set_config('app.actor_id',$1,true)",[actor.id]);
   for(const row of rows){
    const saved=await tx.query(`UPDATE catalog_products SET unit_price_minor=$3::bigint,updated_at=clock_timestamp()
     WHERE shop_id=$1 AND id=$2 AND unit_price_minor=$4::bigint RETURNING id`,
     [shopId,row.productId,row.newPriceMinor,row.oldPriceMinor]);
    if(saved.rowCount!==1)fail(409,'PRICE_CENTER_PRICE_CHANGED');
    const unit=await tx.query<{version:number}>(`SELECT version FROM product_selling_units
     WHERE shop_id=$1 AND product_id=$2 AND is_default`,[shopId,row.productId]);
    if(unit.rowCount!==1||unit.rows[0].version<=row.unitVersion)fail(409,'PRICE_CENTER_UNIT_HISTORY_MISSING');
    await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
     VALUES($1,$2,'RETAIL_PRODUCT_PRICE_CHANGED',$3,$4::jsonb)`,
     [shopId,actor.id,row.productId,JSON.stringify({
      oldPriceMinor:row.oldPriceMinor,newPriceMinor:row.newPriceMinor,
      costPriceMinor:row.oldCostMinor,reason:input.reason,unitVersion:unit.rows[0].version,
      source:'GLOBAL_PRICE_CENTER',approvalDigest
     })]);
   }
   const response={changedCount:rows.length,requestKey:key,previewDigest:approvalDigest,existingInvoicesUnchanged:true};
   await tx.query(`UPDATE idempotency_keys SET response_json=$4::jsonb
    WHERE shop_id=$1 AND action=$2 AND idem_key=$3`,[shopId,action,key,JSON.stringify(response)]);
   return {...response,replayed:false};
  });
  // Never acknowledge success before the financial/catalog transaction COMMIT.
  return reply.header('cache-control','no-store').send(result);
 }));
 app.get('/api/shops/:shopId/retail/price-center/history',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},(request,reply)=>guard(reply,async()=>{
  const {shopId}=params.parse(request.params),actor=await requireOwner(request,shopId),q=historyQuery.parse(request.query);
  const history=await scopedTx(shopId,async tx=>{
   await ownerInTx(tx,shopId,actor.id,false);
   const result=await tx.query<{
    product_id:string;product_name:string;unit_code:string;old_minor:string|null;new_minor:string;
    reason:string;actor_user_id:string|null;recorded_at:Date;unit_version:number;
   }>(`SELECT e.product_id,p.name AS product_name,p.unit_code,e.old_retail_price_minor::text AS old_minor,
    e.new_retail_price_minor::text AS new_minor,COALESCE(h.change_reason,v.reason) AS reason,e.actor_user_id,e.recorded_at,e.unit_version
    FROM product_selling_unit_price_events e JOIN product_selling_unit_versions v
    ON v.shop_id=e.shop_id AND v.product_id=e.product_id AND v.unit_id=e.unit_id AND v.version=e.unit_version
    JOIN product_selling_units u ON u.shop_id=e.shop_id AND u.product_id=e.product_id AND u.id=e.unit_id
    JOIN catalog_products p ON p.shop_id=e.shop_id AND p.id=e.product_id
    LEFT JOIN LATERAL (SELECT a.detail->>'reason' AS change_reason FROM audit_events a
      WHERE a.shop_id=e.shop_id AND a.target_id=e.product_id AND a.action='RETAIL_PRODUCT_PRICE_CHANGED'
        AND a.detail->>'unitVersion'=e.unit_version::text
      ORDER BY a.created_at DESC,a.id DESC LIMIT 1) h ON true
    WHERE e.shop_id=$1 AND u.is_default AND ($2::uuid IS NULL OR e.product_id=$2)
    ORDER BY e.recorded_at DESC,e.product_id,e.unit_version DESC LIMIT $3 OFFSET $4`,
    [shopId,q.productId??null,q.limit+1,q.offset]);
   return {items:result.rows.slice(0,q.limit).map(r=>({
    productId:r.product_id,productName:r.product_name,unitCode:r.unit_code,
    oldPriceMinor:r.old_minor,newPriceMinor:r.new_minor,reason:r.reason,
    actorUserId:r.actor_user_id,recordedAt:r.recorded_at,version:r.unit_version
   })),hasMore:result.rows.length>q.limit,nextOffset:result.rows.length>q.limit?q.offset+q.limit:null};
  },{readOnly:true,isolation:'REPEATABLE READ'});
  return reply.header('cache-control','no-store').send(history);
 }));
}
