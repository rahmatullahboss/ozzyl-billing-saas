import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {assertG16OriginalStockFlowSupportedTx} from '../branch/g16-stock-compatibility.js';
import {HttpError} from '../http-error.js';
import {planCycleCount} from '../../shared/stock-cycle-count.js';
import {baseUnitsToQuantity,type UnitCode} from '../../shared/quantity-units.js';

// G07 candidate; A00 owns schema-number reservation and release activation.
const uuid=z.string().uuid();
const uint=z.string().regex(/^(0|[1-9][0-9]{0,9})$/);
const revision=z.string().regex(/^(0|[1-9][0-9]{0,18})$/);
const params=z.object({shopId:uuid});
const productParams=params.extend({productId:uuid});
const countParams=params.extend({countId:uuid});
const historyQuery=z.object({
  status:z.enum(['PENDING','APPROVED','REJECTED']).optional(),
  productId:uuid.optional(),limit:z.coerce.number().int().min(1).max(100).default(30),
  cursor:z.string().max(1024).optional()
}).strict();
function encodeHistoryCursor(date:string,id:string){
  return Buffer.from(JSON.stringify([date,id]),'utf8').toString('base64url');
}
function decodeHistoryCursor(value:string|undefined):[string,string]|null{
  if(value===undefined)return null;
  if(!/^[A-Za-z0-9_-]{6,1024}$/.test(value))
    fail(422,'INVALID_COUNT_CURSOR','Invalid Cycle Count cursor');
  try{
    const decoded=Buffer.from(value,'base64url');
    if(decoded.toString('base64url')!==value)throw Error('noncanonical');
    const data:unknown=JSON.parse(decoded.toString('utf8'));
    if(!Array.isArray(data)||data.length!==2||typeof data[0]!=='string'||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(data[0])||
      Number.isNaN(Date.parse(data[0]))||!uuid.safeParse(data[1]).success)
      throw Error('invalid cursor');
    return [data[0],data[1] as string];
  }catch{return fail(422,'INVALID_COUNT_CURSOR','Invalid Cycle Count cursor');}
}

const submission=z.object({
  productId:uuid,
  countedQuantity:z.string().regex(/^(0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/),
  observedBaseUnits:uint,observedStockRevision:revision,
  reservedBaseUnits:uint,
  varianceReason:z.string().trim().min(5).max(300).nullable().optional()
}).strict();
const rejectBody=z.object({reason:z.string().trim().min(5).max(300)}).strict();
const fail=(status:number,code:string,message:string):never=>{throw new HttpError(status,code,message);};
const key=(request:FastifyRequest):string=>{
  const raw=request.headers['idempotency-key'];
  if(typeof raw!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(raw))
    fail(422,'IDEMPOTENCY_REQUIRED','Cycle Count request ID দিন');
  return raw as string;
};
async function owner(request:FastifyRequest,shopId:string,write=false):Promise<ShopActor>{
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const member=await shopActor(request,shopId);
  if(!member)fail(403,'FORBIDDEN','এই দোকানে প্রবেশের অনুমতি নেই');
  if(member!.role!=='OWNER')fail(403,'FORBIDDEN','শুধু দোকানের OWNER Cycle Count ব্যবহার করতে পারবেন');
  if(write&&!activeSubscription(member!))fail(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ');
  return member!;
}
async function lockOwner(tx:PoolClient,shopId:string,userId:string){
  const r=await tx.query("SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m,s",
    [shopId,userId]);
  const m=r.rows[0];
  if(!m||!m.active||m.role!=='OWNER'||m.invite_revoked_at)
    fail(403,'FORBIDDEN','OWNER অনুমতি বাতিল হয়েছে');
  if(m.subscription_disabled_at||
    (m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now()))
    fail(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ');
}
async function claim(tx:PoolClient,shopId:string,action:string,id:string,body:unknown){
  const digest=createHash('sha256').update(JSON.stringify(body)).digest('hex');
  await tx.query("INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[shopId,action,id,digest]);
  const result=await tx.query("SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE",[shopId,action,id]);
  if(!result.rowCount||result.rows[0].request_hash!==digest)
    fail(409,'IDEMPOTENCY_MISMATCH','একই request ID তে ভিন্ন তথ্য');
  return result.rows[0].response_json??null;
}
async function finish(tx:PoolClient,shopId:string,action:string,id:string,result:object){
  await tx.query("UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3",
    [shopId,action,id,JSON.stringify(result)]);
}
async function audit(tx:PoolClient,shopId:string,actorId:string,action:string,targetId:string,detail:unknown){
  await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)",
    [shopId,actorId,action,targetId,JSON.stringify(detail)]);
}
type Product={id:string;name:string;active:boolean;track_stock:boolean;unit_code:UnitCode;
  stock_on_hand:string;reserved_pieces:string;stock_revision:string};
async function lockProduct(tx:PoolClient,shopId:string,id:string):Promise<Product>{
  const result=await tx.query<Product>("SELECT id,name,active,track_stock,unit_code,stock_on_hand::text,reserved_pieces::text,stock_revision::text FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE",[shopId,id]);
  if(!result.rowCount)fail(404,'PRODUCT_NOT_FOUND','এই দোকানে পণ্য নেই');
  const product=result.rows[0];
  if(!product.active||!product.track_stock)fail(409,'COUNT_PRODUCT_UNTRACKED','পণ্যে Stock Tracking চালু নেই');
  return product;
}
async function lockCount(tx:PoolClient,shopId:string,id:string){
  const r=await tx.query("SELECT id,product_id,unit_code,observed_stock_revision::text,observed_base_units::text,observed_reserved_base_units::text,counted_base_units::text,variance_base_units::text,reason,status FROM inventory_cycle_counts WHERE shop_id=$1 AND id=$2 FOR UPDATE",[shopId,id]);
  if(!r.rowCount)fail(404,'COUNT_NOT_FOUND','Cycle Count নেই');
  if(r.rows[0].status!=='PENDING')fail(409,'COUNT_RESOLVED','Count ইতিমধ্যে সম্পন্ন');
  return r.rows[0];
}
function countPlan(input:Parameters<typeof planCycleCount>[0]){
  try{return planCycleCount(input);}
  catch(error){
    if(error instanceof RangeError)
      fail(error.message.includes('STALE')?409:422,error.message,'Stock Count stale অথবা পরিমাণ/কারণ ভুল');
    throw error;
  }
}
export function registerStockCycleRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/stock-counts/products/:productId/snapshot',async request=>{
    const {shopId,productId}=productParams.parse(request.params);
    await owner(request,shopId);
    return scopedTx(shopId,async tx=>{
      await assertG16OriginalStockFlowSupportedTx(tx,shopId,'STOCK_CYCLE_COUNT');
      const r=await tx.query<Product>("SELECT id,name,active,track_stock,unit_code,stock_on_hand::text,reserved_pieces::text,stock_revision::text FROM catalog_products WHERE shop_id=$1 AND id=$2",[shopId,productId]);
      if(!r.rowCount)fail(404,'PRODUCT_NOT_FOUND','এই দোকানে পণ্য নেই');
      const p=r.rows[0];
      if(!p.active||!p.track_stock)fail(409,'COUNT_PRODUCT_UNTRACKED','Tracking বন্ধ');
      return {productId:p.id,name:p.name,unitCode:p.unit_code,
        physicalBaseUnits:p.stock_on_hand,reservedBaseUnits:p.reserved_pieces,
        availableBaseUnits:(BigInt(p.stock_on_hand)-BigInt(p.reserved_pieces)).toString(),
        stockRevision:p.stock_revision};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.get('/api/shops/:shopId/stock-counts',async request=>{
    const {shopId}=params.parse(request.params);
    await owner(request,shopId);
    const q=historyQuery.parse(request.query);
    const after=decodeHistoryCursor(q.cursor);
    return scopedTx(shopId,async tx=>{
      const r=await tx.query('SELECT c.id,c.product_id AS "productId",p.name AS "productName",'+
        'c.unit_code AS "unitCode",c.observed_stock_revision::text AS "stockRevision",'+
        'c.observed_base_units::text AS "observedBaseUnits",'+
        'c.observed_reserved_base_units::text AS "reservedBaseUnits",'+
        'c.counted_base_units::text AS "countedBaseUnits",'+
        'c.variance_base_units::text AS "varianceBaseUnits",c.reason,c.status,'+
        'c.created_at AS "createdAt",c.resolved_at AS "resolvedAt",'+
        'c.stock_movement_id AS "stockMovementId",'+
        'to_char(c.created_at AT TIME ZONE \'UTC\',\'YYYY-MM-DD"T"HH24:MI:SS.US"Z"\') AS "cursorTimestamp" '+
        'FROM inventory_cycle_counts c JOIN catalog_products p ON p.shop_id=c.shop_id AND p.id=c.product_id '+
        'WHERE c.shop_id=$1 AND ($2::text IS NULL OR c.status=$2) '+
        'AND ($3::uuid IS NULL OR c.product_id=$3::uuid) '+
        'AND ($4::timestamptz IS NULL OR (c.created_at,c.id)<($4::timestamptz,$5::uuid)) '+
        'ORDER BY c.created_at DESC,c.id DESC LIMIT $6',
        [shopId,q.status??null,q.productId??null,after?.[0]??null,after?.[1]??null,q.limit+1]);
      const page=r.rows.slice(0,q.limit),last=page.at(-1);
      return {counts:page.map(({cursorTimestamp:_,...data})=>data),
        nextCursor:last&&r.rows.length>q.limit?
          encodeHistoryCursor(last.cursorTimestamp,last.id):null};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/stock-counts',async (request,reply)=>{
    const {shopId}=params.parse(request.params),actor=await owner(request,shopId,true);
    const body=submission.parse(request.body),idemKey=key(request),action='STOCK_COUNT_SUBMIT_'+body.productId;
    const response=await scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      const prior=await claim(tx,shopId,action,idemKey,body);
      if(prior)return {...prior,replayed:true};
      await assertG16OriginalStockFlowSupportedTx(tx,shopId,'STOCK_CYCLE_COUNT');
      const product=await lockProduct(tx,shopId,body.productId);
      if(body.reservedBaseUnits!==product.reserved_pieces)
        fail(409,'COUNT_RESERVATION_STALE','গণনার সময় reservation বদলেছে');
      const plan=countPlan({unitCode:product.unit_code,countedQuantity:body.countedQuantity,
        observedBaseUnits:body.observedBaseUnits,observedStockRevision:body.observedStockRevision,
        lockedBaseUnits:product.stock_on_hand,lockedStockRevision:product.stock_revision,
        reservedBaseUnits:product.reserved_pieces,varianceReason:body.varianceReason});
      const saved=await tx.query("INSERT INTO inventory_cycle_counts(shop_id,product_id,counted_by,unit_code,observed_stock_revision,observed_base_units,observed_reserved_base_units,counted_base_units,variance_base_units,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,created_at",
        [shopId,body.productId,actor.id,product.unit_code,plan.stockRevision,
          plan.beforeBaseUnits,plan.reservedBaseUnits,plan.countedBaseUnits,
          plan.varianceBaseUnits,plan.varianceReason]);
      const countId=saved.rows[0].id as string;
      await audit(tx,shopId,actor.id,'STOCK_CYCLE_COUNT_SUBMITTED',countId,{
        productId:body.productId,unitCode:product.unit_code,plan});
      const output={countId,status:'PENDING',varianceBaseUnits:plan.varianceBaseUnits,
        countedBaseUnits:plan.countedBaseUnits,stockRevision:plan.stockRevision};
      await finish(tx,shopId,action,idemKey,output);
      return {...output,replayed:false};
    });
    return reply.code(response.replayed?200:201).send(response);
  });
  app.post('/api/shops/:shopId/stock-counts/:countId/approve',async request=>{
    const {shopId,countId}=countParams.parse(request.params),actor=await owner(request,shopId,true);
    const idemKey=key(request),action='STOCK_COUNT_APPROVE_'+countId;
    return scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      const prior=await claim(tx,shopId,action,idemKey,{countId,decision:'APPROVE'});
      if(prior)return {...prior,replayed:true};
      const count=await lockCount(tx,shopId,countId);
      await assertG16OriginalStockFlowSupportedTx(tx,shopId,'STOCK_CYCLE_COUNT');
      const product=await lockProduct(tx,shopId,count.product_id);
      if(count.unit_code!==product.unit_code)fail(409,'COUNT_UNIT_CHANGED','পণ্যের unit পরিবর্তিত');
      if(count.observed_reserved_base_units!==product.reserved_pieces)
        fail(409,'COUNT_RESERVATION_STALE','Reservation পরিবর্তিত, recount করুন');
      const plan=countPlan({unitCode:product.unit_code,
        countedQuantity:baseUnitsToQuantity(Number(count.counted_base_units),product.unit_code),
        observedBaseUnits:count.observed_base_units,observedStockRevision:count.observed_stock_revision,
        lockedBaseUnits:product.stock_on_hand,lockedStockRevision:product.stock_revision,
        reservedBaseUnits:product.reserved_pieces,varianceReason:count.reason});
      let movementId:string|null=null;
      if(plan.requiresApproval){
        const updated=await tx.query("UPDATE catalog_products SET stock_on_hand=$3,updated_at=now() WHERE shop_id=$1 AND id=$2 AND stock_on_hand=$4 RETURNING id",
          [shopId,count.product_id,plan.countedBaseUnits,plan.beforeBaseUnits]);
        if(updated.rowCount!==1)fail(409,'COUNT_STOCK_STALE','স্টক পরিবর্তিত');
        const movement=await tx.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'CORRECTION',$4,$5,$6,$7) RETURNING id",
          [shopId,count.product_id,actor.id,plan.varianceBaseUnits,plan.beforeBaseUnits,
            plan.countedBaseUnits,Array.from('Cycle Count '+countId+': '+count.reason).slice(0,300).join('')]);
        movementId=movement.rows[0].id;
      }
      await tx.query("UPDATE inventory_cycle_counts SET status='APPROVED',resolved_by=$3,resolved_at=now(),stock_movement_id=$4 WHERE shop_id=$1 AND id=$2 AND status='PENDING'",
        [shopId,countId,actor.id,movementId]);
      await audit(tx,shopId,actor.id,'STOCK_CYCLE_COUNT_APPROVED',countId,{
        productId:count.product_id,before:plan.beforeBaseUnits,after:plan.countedBaseUnits,
        variance:plan.varianceBaseUnits,movementId});
      const output={countId,status:'APPROVED',stockOnHandBaseUnits:plan.countedBaseUnits,
        varianceBaseUnits:plan.varianceBaseUnits,stockMovementId:movementId};
      await finish(tx,shopId,action,idemKey,output);
      return {...output,replayed:false};
    });
  });
  app.post('/api/shops/:shopId/stock-counts/:countId/reject',async request=>{
    const {shopId,countId}=countParams.parse(request.params),actor=await owner(request,shopId,true);
    const body=rejectBody.parse(request.body),idemKey=key(request),action='STOCK_COUNT_REJECT_'+countId;
    return scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      const prior=await claim(tx,shopId,action,idemKey,{countId,body});
      if(prior)return {...prior,replayed:true};
      const count=await lockCount(tx,shopId,countId);
      await tx.query("UPDATE inventory_cycle_counts SET status='REJECTED',resolved_by=$3,resolved_at=now() WHERE shop_id=$1 AND id=$2 AND status='PENDING'",
        [shopId,countId,actor.id]);
      await audit(tx,shopId,actor.id,'STOCK_CYCLE_COUNT_REJECTED',countId,{
        productId:count.product_id,reason:body.reason});
      const output={countId,status:'REJECTED'};
      await finish(tx,shopId,action,idemKey,output);
      return {...output,replayed:false};
    });
  });
}
