import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,cookieName,sessionTokenHash,type ShopActor} from '../auth.js';
import {resolveG16ReceivingTx} from '../branch/g16-receiving.js';
import {g16RuntimeEnabled} from '../branch/g16-immediate-sale.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {executePhysicalPackCommand,PackCommandError,
  type CanonicalLossWriter} from './mus03-pack-transactions.js';
import {assertPhysicalPackWriterSafeTx} from './mus03-pack-safety.js';
import {executePersistedSerialPackOperationTx,serialPackWritersReadyTx,loadPhysicalSerialPackSnapshotTx} from './serial-physical-pack-persistence.js';
import {SerialIntegrityError} from '../electronics-serial-domain.js';
import {SerialPackInvariantError} from '../../shared/serial-physical-pack-plan.js';

const uuid=z.string().uuid();
const params=z.strictObject({shopId:uuid,productId:uuid});
const positive=z.string().regex(/^[1-9][0-9]{0,9}$/);
const setup=z.strictObject({
  sellingUnitId:uuid,sealedPackCount:z.string().regex(/^(0|[1-9][0-9]{0,9})$/),
  reason:z.string().trim().min(8).max(240)
});
const legacyPackAction=z.strictObject({
  kind:z.enum(['OPEN','REPACK','PACKAGING_DAMAGED','DAMAGE_STOCK','EXPIRE','REVERSE']),
  packCount:positive,reason:z.string().trim().min(8).max(240),originalEventId:uuid.optional()
});
const physicalPackBase={containerId:uuid,locationId:uuid,
  reason:z.string().trim().min(8).max(240)};
const physicalPackAction=z.discriminatedUnion('kind',[
  z.strictObject({...physicalPackBase,kind:z.literal('OPEN_CARTON')}),
  z.strictObject({...physicalPackBase,kind:z.literal('OPEN_BOX')}),
  z.strictObject({...physicalPackBase,kind:z.literal('REPACK_BOX'),unitIds:z.array(uuid).min(1).max(500)}),
  z.strictObject({...physicalPackBase,kind:z.literal('REPACK_CARTON'),boxIds:z.array(uuid).min(1).max(500)})
]);
const action=z.union([legacyPackAction,physicalPackAction]);
const fail=(status:number,code:string,message:string):never=>{
  throw new HttpError(status,code,message);
};
async function verifyOwner(request:FastifyRequest,shopId:string):Promise<ShopActor>{
  if(!await actorFromRequest(request))return fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const actor=await shopActor(request,shopId);
  if(!actor||actor.role!=='OWNER')return fail(403,'PACK_OWNER_REQUIRED','শুধু দোকানের মালিক পারবেন');
  if(!activeSubscription(actor))return fail(403,'SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশন শেষ');
  return actor;
}
async function txMember(tx:PoolClient,actor:ShopActor,readOnly=false){
  const r=await tx.query<{role:string;active:boolean;subscription_mode:string;
    active_until:Date;subscription_disabled_at:Date|null;invite_revoked_at:Date|null}>(
    `SELECT m.role,m.active,m.invite_revoked_at,s.subscription_mode,
      s.active_until,s.subscription_disabled_at
      FROM memberships m JOIN shops s ON s.id=m.shop_id
      WHERE m.shop_id=$1 AND m.user_id=$2 ${readOnly?'':'FOR SHARE OF m,s'}`,
    [actor.shopId,actor.id]);
  const x=r.rows[0];
  if(!x?.active||x.role!=='OWNER'||x.invite_revoked_at)
    fail(403,'PACK_OWNER_REQUIRED','মালিকের অনুমতি নেই');
  if(x.subscription_disabled_at||
     (x.subscription_mode!=='ONGOING'&&new Date(x.active_until).getTime()<=Date.now()))
    fail(403,'SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশন শেষ');
}
const lossWriter:CanonicalLossWriter=async(tx,entry)=>{
  const count=BigInt(entry.baseUnitsLost),before=BigInt(entry.expectedPhysicalBefore);
  if(count<1n||count>1000000000n||before<count)
    fail(422,'PACK_CANONICAL_LOSS_INVALID','ক্ষতিগ্রস্ত স্টক অবৈধ');
  // The stock trigger classifies this specific loss as sealed inventory.
  // The GUC is transaction-local and cleared immediately after the stock update.
  await tx.query("SELECT set_config('app.mus_pack_loss','SEALED',true)");
  let stock;
  try{
    stock=await tx.query<{stock_on_hand:string}>(
      `UPDATE catalog_products SET stock_on_hand=stock_on_hand-$3,updated_at=now()
       WHERE shop_id=$1 AND id=$2 AND track_stock
        AND stock_on_hand=$4 AND stock_on_hand-$3>=reserved_pieces
       RETURNING stock_on_hand::text`,
      [entry.shopId,entry.productId,count.toString(),before.toString()]);
  }finally{
    await tx.query("SELECT set_config('app.mus_pack_loss','',true)");
  }
  if(stock.rowCount!==1||stock.rows[0].stock_on_hand!==entry.expectedPhysicalAfter)
    fail(409,'PACK_CANONICAL_STOCK_CHANGED','স্টক বদলে গেছে');
  const movement=await tx.query<{id:string}>(
    `INSERT INTO stock_movements
       (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason)
     VALUES($1,$2,$3,'OUT',$4,$5,$6,$7) RETURNING id`,
    [entry.shopId,entry.productId,entry.actorId,(-count).toString(),
     before.toString(),entry.expectedPhysicalAfter,'Sealed pack '+entry.reason]);
  if(!movement.rows[0])fail(409,'PACK_STOCK_MOVEMENT_MISSING','স্টক audit নেই');
  return {movementId:movement.rows[0].id};
};
const idempotency=(request:FastifyRequest)=>{
  const h=request.headers['idempotency-key'];
  if(typeof h!=='string'||!/^[A-Za-z0-9:_-]{16,100}$/.test(h))
    fail(422,'PACK_IDEMPOTENCY_REQUIRED','নিরাপদ request key দিন');
  return h as string;
};
export async function registerPhysicalPackRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/products/:productId/physical-packs',async(request)=>{
    const x=params.parse(request.params),actor=await verifyOwner(request,x.shopId);
    const query=z.strictObject({locationId:uuid.optional()}).parse(request.query??{});
    return scopedTx(x.shopId,async tx=>{
      await txMember(tx,actor,true);
      const product=await tx.query<{
        stock_on_hand:string;reserved_pieces:string;track_stock:boolean}>(
        `SELECT stock_on_hand::text,reserved_pieces::text,track_stock
         FROM catalog_products WHERE shop_id=$1 AND id=$2`,
        [x.shopId,x.productId]);
      if(!product.rowCount)fail(404,'PRODUCT_NOT_FOUND','পণ্য নেই');
      const allocation=await tx.query(
        `SELECT selling_unit_id,base_units_per_sealed_pack::text AS factor,
         sealed_pack_count::text AS sealed,loose_base_units::text AS loose,
         enabled,revision::text AS revision,updated_at
         FROM product_pack_allocations WHERE shop_id=$1 AND product_id=$2`,
        [x.shopId,x.productId]);
      let serialPack:null|{locations:unknown[];snapshot:unknown;history:unknown[]}=null;
      if(g16RuntimeEnabled()&&await serialPackWritersReadyTx(tx)){
        const ready=await tx.query(`SELECT 1 FROM g16_shop_authority a JOIN electronics_product_profiles p
          ON p.shop_id=a.shop_id WHERE a.shop_id=$1 AND a.mode='ACTIVE' AND p.product_id=$2 AND p.serial_tracking_enabled`,[x.shopId,x.productId]);
        if(ready.rowCount){
          const locations=await tx.query<{id:string;name:string;code:string}>(`SELECT id,name,code FROM inventory_locations
            WHERE shop_id=$1 AND active AND kind IN ('SALEABLE','WAREHOUSE') ORDER BY code,id LIMIT 500`,[x.shopId]);
          if(query.locationId&&!locations.rows.some(l=>l.id===query.locationId))fail(404,'SERIAL_PACK_LOCATION_INVALID','Invalid location');
          const snapshot=query.locationId?await loadPhysicalSerialPackSnapshotTx(tx,x.shopId,x.productId,query.locationId):null;
          const history=query.locationId?await tx.query(`SELECT id,kind,recorded_at AS "recordedAt",affected_container_ids AS "affectedContainerIds",affected_unit_ids AS "affectedUnitIds"
            FROM electronics_serial_pack_events WHERE shop_id=$1 AND product_id=$2 AND after_state->>'locationId'=$3 ORDER BY recorded_at DESC,id DESC LIMIT 50`,[x.shopId,x.productId,query.locationId]):null;
          serialPack={locations:locations.rows,snapshot,history:history?.rows??[]};
        }
      }
      return {productId:x.productId,physicalBaseUnits:product.rows[0].stock_on_hand,
        reservedBaseUnits:product.rows[0].reserved_pieces,
        trackStock:product.rows[0].track_stock,allocation:allocation.rows[0]??null,serialPack};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.put('/api/shops/:shopId/products/:productId/physical-packs',async(request,reply)=>{
    const x=params.parse(request.params),body=setup.parse(request.body);
    const actor=await verifyOwner(request,x.shopId);
    const result=await scopedTx(x.shopId,async tx=>{
      await txMember(tx,actor);
      const p=await tx.query<{stock_on_hand:string;reserved_pieces:string;
        track_stock:boolean;active:boolean}>(
        `SELECT stock_on_hand::text,reserved_pieces::text,track_stock,active
         FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
        [x.shopId,x.productId]);
      if(!p.rowCount)return fail(404,'PRODUCT_NOT_FOUND','পণ্য নেই');
      if(!p.rows[0].track_stock||!p.rows[0].active)
        fail(422,'PACK_STOCK_REQUIRED','এই পণ্যে tracking চালু করুন');
      if(p.rows[0].reserved_pieces!=='0')
        fail(409,'PACK_RESERVATION_ALLOCATION_REQUIRED','আগের reservation নিষ্পত্তি করুন');
      await assertPhysicalPackWriterSafeTx(tx,x.shopId,x.productId);
      const u=await tx.query<{base_units_per_unit:string;active:boolean}>(
        `SELECT base_units_per_unit::text,active FROM product_selling_units
         WHERE shop_id=$1 AND product_id=$2 AND id=$3 FOR SHARE`,
        [x.shopId,x.productId,body.sellingUnitId]);
      const factor=u.rows[0]?.base_units_per_unit;
      if(!u.rows[0]?.active||!factor||BigInt(factor)<2n)
        fail(422,'PACK_PROFILE_NOT_VALID','সক্রিয় Box/Carton unit বেছে নিন');
      const required=BigInt(body.sealedPackCount)*BigInt(factor);
      const physical=BigInt(p.rows[0].stock_on_hand);
      if(required>physical)fail(422,'PACK_INSUFFICIENT_STOCK','এত sealed pack নেই');
      const saved=await tx.query(
        `INSERT INTO product_pack_allocations
         (shop_id,product_id,selling_unit_id,base_units_per_sealed_pack,
          sealed_pack_count,loose_base_units)
         VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT(shop_id,product_id) DO NOTHING RETURNING revision`,
        [x.shopId,x.productId,body.sellingUnitId,factor,
          body.sealedPackCount,(physical-required).toString()]);
      if(!saved.rowCount)
        fail(409,'PACK_ALREADY_CONFIGURED','একবার চালু করা sealed mapping বদলানো যাবে না');
      await tx.query(
        `INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
         VALUES($1,$2,'MUS03_ALLOCATION_ENABLED',$3,$4::jsonb)`,
        [x.shopId,actor.id,x.productId,JSON.stringify({
          sellingUnitId:body.sellingUnitId,factor,sealedCount:body.sealedPackCount,
          looseBase:(physical-required).toString(),reason:body.reason})]);
      return {enabled:true,revision:'1',productId:x.productId,
        sellingUnitId:body.sellingUnitId,factor,
        sealedPackCount:body.sealedPackCount,looseBaseUnits:(physical-required).toString()};
    });
    reply.code(201);return result;
  });
  app.post('/api/shops/:shopId/products/:productId/physical-packs/operations',
    async(request,reply)=>{
      const x=params.parse(request.params),body=action.parse(request.body);
      const actor=await verifyOwner(request,x.shopId);
      const key=idempotency(request);
      try{
        if(body.kind==='OPEN_CARTON'||body.kind==='OPEN_BOX'||
             body.kind==='REPACK_BOX'||body.kind==='REPACK_CARTON'){
             const operation=body.kind==='REPACK_BOX'
               ? {kind:'REPACK_BOX' as const,containerId:body.containerId,unitIds:body.unitIds}
               : body.kind==='REPACK_CARTON'
                 ? {kind:'REPACK_CARTON' as const,containerId:body.containerId,boxIds:body.boxIds}
                 : body.kind==='OPEN_CARTON'
                   ? {kind:'OPEN_CARTON' as const,containerId:body.containerId}
                   : {kind:'OPEN_BOX' as const,containerId:body.containerId};
             const persisted=await scopedTx(x.shopId,async tx=>{
               const g16=await resolveG16ReceivingTx(tx,x.shopId,body.locationId);
               const token=request.cookies[cookieName];
               if(!g16||!token)return fail(409,'SERIAL_PACK_TRUSTED_WRITER_REQUIRED','Pack authorization required');
               const outcome=await executePersistedSerialPackOperationTx(tx,actor,x.productId,{
                 ...operation,locationId:body.locationId,idempotencyKey:key
               },{sessionHash:sessionTokenHash(token),authorityEpoch:g16.authorityEpoch,reason:body.reason});
               if(!outcome.replayed)await tx.query(
                 `INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
                   VALUES($1,$2,'SERIAL_PHYSICAL_PACK_OPERATION',$3,$4::jsonb)`,
                 [x.shopId,actor.id,x.productId,JSON.stringify({
                   eventId:outcome.eventId,kind:body.kind,locationId:body.locationId,
                   affectedUnitIds:outcome.plan.affectedUnitIds,reason:body.reason,
                   stockBaseDelta:'0'
                 })]);
               return outcome;
             });
             reply.code(persisted.replayed?200:201);return persisted;
           }
           const saved=await scopedTx(x.shopId,async tx=>{
          const outcome=await executePhysicalPackCommand(tx,actor,{
            productId:x.productId,kind:body.kind,packCount:body.packCount,
            reason:body.reason,idempotencyKey:key,originalEventId:body.originalEventId
          },lossWriter);
          if(!outcome.replayed){
            await tx.query(
              `INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
               VALUES($1,$2,'MUS03_PACK_OPERATION',$3,$4::jsonb)`,
              [x.shopId,actor.id,x.productId,JSON.stringify({
                eventId:outcome.eventId,kind:body.kind,stockBaseDelta:outcome.plan.stockBaseDelta})]);
          }
          return outcome;
        });
        reply.code(saved.replayed?200:201);return saved;
      }catch(error){
        if(error instanceof PackCommandError)throw new HttpError(error.statusCode,error.code,error.code);
         if(error instanceof SerialIntegrityError)throw new HttpError(409,error.code,error.code);
         if(error instanceof SerialPackInvariantError)throw new HttpError(409,error.code,error.code);
        if(error instanceof RangeError)throw new HttpError(422,error.message,error.message);
        throw error;
      }
    });
  app.get('/api/shops/:shopId/products/:productId/physical-packs/events',async(request)=>{
    const x=params.parse(request.params),actor=await verifyOwner(request,x.shopId);
    return scopedTx(x.shopId,async tx=>{
      await txMember(tx,actor,true);
      const rows=await tx.query(
        `SELECT id,kind,pack_count::text,reason,before_state,after_state,
         stock_base_delta::text,created_at FROM product_pack_events
         WHERE shop_id=$1 AND product_id=$2 ORDER BY created_at DESC,id DESC LIMIT 50`,
        [x.shopId,x.productId]);
      const automatic=await tx.query(
        `SELECT id,kind,base_stock_delta::text,before_state,after_state,created_at
         FROM product_pack_sync_events
         WHERE shop_id=$1 AND product_id=$2 ORDER BY created_at DESC,id DESC LIMIT 50`,
        [x.shopId,x.productId]);
      return {events:rows.rows,automaticEvents:automatic.rows};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
}
