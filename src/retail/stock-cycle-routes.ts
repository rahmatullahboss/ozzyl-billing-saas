import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,cookieName,sessionTokenHash,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {g16RuntimeEnabled} from '../branch/g16-immediate-sale.js';
import {requireInventoryPilotShop} from './inventory-pilot-authorization.js';
import {requireInventoryOwnerEnabled,requireInventoryOwnerEnabledScoped}
  from './inventory-owner-preference.js';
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
  productId:uuid,locationId:uuid.optional(),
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
  requireInventoryPilotShop(shopId,'G07');
  await requireInventoryOwnerEnabledScoped(shopId,'G07');
  if(write&&!activeSubscription(member!))fail(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ');
  return member!;
}
async function lockOwner(tx:PoolClient,shopId:string,userId:string){
  await requireInventoryOwnerEnabled(tx,shopId,'G07',true);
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
type LocationSnapshot={locationId:string;locationName:string;physicalBaseUnits:string;reservedBaseUnits:string;stockRevision:string};
async function countAuthority(tx:PoolClient,shopId:string){
  const ready=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_approve_original_location_count(uuid,uuid,uuid,text)') IS NOT NULL ready")).rows[0]?.ready;
  const mode=g16RuntimeEnabled()?(await tx.query<{mode:string;epoch:string}>('SELECT mode,epoch::text FROM g16_shop_authority WHERE shop_id=$1',[shopId])).rows[0]:null;
  if(mode?.mode==='ACTIVE'&&!ready)fail(409,'G16_LOCATION_CYCLE_COUNT_REQUIRED','Location count writer unavailable');
  return {ready:Boolean(ready),epoch:mode?.mode==='ACTIVE'?mode.epoch:null};
}
async function locationSnapshots(tx:PoolClient,shopId:string,productId:string,locationId?:string):Promise<LocationSnapshot[]>{
  const r=await tx.query<LocationSnapshot>(`SELECT l.id AS "locationId",l.name AS "locationName",s.physical_base::text AS "physicalBaseUnits",
    s.reserved_base::text AS "reservedBaseUnits",s.revision::text AS "stockRevision"
    FROM location_stock s JOIN inventory_locations l ON l.shop_id=s.shop_id AND l.id=s.location_id
    LEFT JOIN branches b ON b.shop_id=l.shop_id AND b.id=l.branch_id
    WHERE s.shop_id=$1 AND s.product_id=$2 AND ($3::uuid IS NULL OR l.id=$3)
      AND l.active AND l.kind IN('SALEABLE','WAREHOUSE') AND (l.branch_id IS NULL OR b.active)
    ORDER BY l.code`,[shopId,productId,locationId??null]);
  return r.rows;
}
async function requireOrdinaryPcs(tx:PoolClient,shopId:string,p:Product){
  if(p.unit_code!=='PCS')fail(409,'G16_COUNT_SPECIAL_CUSTODY_REQUIRED','Only ordinary PCS location count is supported');
  const r=await tx.query(`SELECT EXISTS(SELECT 1 FROM electronics_product_profiles WHERE shop_id=$1 AND product_id=$2 AND serial_tracking_enabled)
    OR EXISTS(SELECT 1 FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2)
    OR EXISTS(SELECT 1 FROM pharmacy_product_controls WHERE shop_id=$1 AND product_id=$2)
    OR EXISTS(SELECT 1 FROM product_pack_allocations WHERE shop_id=$1 AND product_id=$2) AS special`,[shopId,p.id]);
  if(r.rows[0]?.special)fail(409,'G16_COUNT_SPECIAL_CUSTODY_REQUIRED','Special custody writer required');
}
export function registerStockCycleRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/stock-counts/products/:productId/snapshot',async request=>{
    const {shopId,productId}=productParams.parse(request.params);
    await owner(request,shopId);
    const query=z.object({locationId:uuid.optional()}).strict().parse(request.query);
    return scopedTx(shopId,async tx=>{
      const authority=await countAuthority(tx,shopId);
      const r=await tx.query<Product>("SELECT id,name,active,track_stock,unit_code,stock_on_hand::text,reserved_pieces::text,stock_revision::text FROM catalog_products WHERE shop_id=$1 AND id=$2",[shopId,productId]);
      if(!r.rowCount)fail(404,'PRODUCT_NOT_FOUND','এই দোকানে পণ্য নেই');
      const p=r.rows[0];
      if(!p.active||!p.track_stock)fail(409,'COUNT_PRODUCT_UNTRACKED','Tracking বন্ধ');
      if(authority.epoch){
        await requireOrdinaryPcs(tx,shopId,p);
        const locations=await locationSnapshots(tx,shopId,p.id,query.locationId);
        if(!query.locationId)return {g16Active:true,locations:locations.map(l=>({id:l.locationId,name:l.locationName}))};
        const local=locations[0];if(!local)fail(409,'G16_COUNT_LOCATION_INVALID','Select a certified active location');
        return {productId:p.id,name:p.name,unitCode:p.unit_code,...local,g16Active:true,
          availableBaseUnits:(BigInt(local.physicalBaseUnits)-BigInt(local.reservedBaseUnits)).toString()};
      }
      if(query.locationId)fail(409,'G16_COUNT_NOT_ACTIVE','Location count not active');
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
      const localReady=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_approve_original_location_count(uuid,uuid,uuid,text)') IS NOT NULL ready")).rows[0]?.ready;
      const r=await tx.query('SELECT c.id,c.product_id AS "productId",p.name AS "productName",'+
        (localReady?'c.location_id AS "locationId",(SELECT l.name FROM inventory_locations l WHERE l.shop_id=c.shop_id AND l.id=c.location_id) AS "locationName",c.location_observed_base::text AS "localObservedBaseUnits",c.location_counted_base::text AS "localCountedBaseUnits",':'' )+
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
      const authority=await countAuthority(tx,shopId);
      const product=await lockProduct(tx,shopId,body.productId);
      if(authority.epoch){
        if(!body.locationId)fail(422,'G16_COUNT_LOCATION_REQUIRED','Select a location');
        await requireOrdinaryPcs(tx,shopId,product);
        const local=(await locationSnapshots(tx,shopId,body.productId,body.locationId))[0];
        if(!local)fail(409,'G16_COUNT_LOCATION_INVALID','Location unavailable');
        if(body.reservedBaseUnits!==local.reservedBaseUnits)fail(409,'COUNT_RESERVATION_STALE','Location reservation changed');
        const plan=countPlan({unitCode:product.unit_code,countedQuantity:body.countedQuantity,observedBaseUnits:body.observedBaseUnits,
          observedStockRevision:body.observedStockRevision,lockedBaseUnits:local.physicalBaseUnits,lockedStockRevision:local.stockRevision,
          reservedBaseUnits:local.reservedBaseUnits,varianceReason:body.varianceReason});
        const globalAfter=BigInt(product.stock_on_hand)+BigInt(plan.varianceBaseUnits);
        if(globalAfter<BigInt(product.reserved_pieces)||globalAfter>1000000000n)fail(422,'G16_COUNT_VARIANCE_INVALID','Global balance limit');
        const saved=await tx.query('INSERT INTO inventory_cycle_counts(shop_id,product_id,counted_by,unit_code,observed_stock_revision,observed_base_units,observed_reserved_base_units,counted_base_units,variance_base_units,reason,location_id,location_revision,location_observed_base,location_reserved_base,location_counted_base,authority_epoch) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id',
          [shopId,product.id,actor.id,product.unit_code,product.stock_revision,product.stock_on_hand,product.reserved_pieces,globalAfter.toString(),plan.varianceBaseUnits,plan.varianceReason,body.locationId,local.stockRevision,local.physicalBaseUnits,local.reservedBaseUnits,plan.countedBaseUnits,authority.epoch]);
        const countId=saved.rows[0].id;
        await audit(tx,shopId,actor.id,'STOCK_CYCLE_COUNT_SUBMITTED',countId,{productId:product.id,locationId:body.locationId,plan});
        const output={countId,status:'PENDING',varianceBaseUnits:plan.varianceBaseUnits,countedBaseUnits:plan.countedBaseUnits,stockRevision:plan.stockRevision,locationId:body.locationId};
        await finish(tx,shopId,action,idemKey,output);return {...output,replayed:false};
      }
      if(body.locationId)fail(409,'G16_COUNT_NOT_ACTIVE','Location count not active');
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
      const authority=await countAuthority(tx,shopId);
      const location=authority.ready?(await tx.query('SELECT location_id FROM inventory_cycle_counts WHERE shop_id=$1 AND id=$2',[shopId,countId])).rows[0]?.location_id:null;
      if(location){
        if(!authority.epoch)fail(409,'G16_COUNT_NOT_ACTIVE','Location count not active');
        const token=request.cookies[cookieName];if(!token)fail(401,'NOT_AUTHENTICATED','Session required');
        let output:any;
        try{output=(await tx.query('SELECT public.g16_approve_original_location_count($1,$2,$3,$4) AS result',[shopId,countId,actor.id,sessionTokenHash(token!)])).rows[0].result;}
        catch(e){const x=e as {code?:string;message?:string};if(x.code==='42501'||x.code==='23514')fail(x.code==='42501'?403:409,x.message?.startsWith('G16_')?x.message:'G16_COUNT_CONFLICT','Location count must be verified again');throw e;}
        await audit(tx,shopId,actor.id,'STOCK_CYCLE_COUNT_APPROVED',countId,{productId:count.product_id,...output});
        await finish(tx,shopId,action,idemKey,output);return {...output,replayed:false};
      }
      if(authority.epoch)fail(409,'G16_COUNT_LOCATION_REQUIRED','Legacy count cannot adjust ACTIVE location stock');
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
