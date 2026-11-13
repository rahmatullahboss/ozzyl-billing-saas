import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import type {ShopActor} from './auth.js';
import {orderRead,orderWrite} from './order-delivery-repository.js';
import {courierCredentialsInput,saveCourierSettings,pathaoSettingsInput,savePathaoSettings,verifySavedPathaoStore,dispatchQueuedCourier,steadfastTrackingLink,reconcileUncertainCourier,readPathaoShipmentStatus} from './storefront-courier.js';
import {HttpError} from './http-error.js';

const shopParams=z.strictObject({shopId:z.string().uuid()});
const shipmentParams=shopParams.extend({invoiceId:z.string().uuid()});
export function registerStorefrontCourierRoutes(app:FastifyInstance,deps:{
  requireShop:(request:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
  requireActive:(actor:ShopActor)=>void;
}){
  const owner=async(request:FastifyRequest,shopId:string,write:boolean)=>{
    const actor=await deps.requireShop(request,shopId,true);
    if(actor.role!=='OWNER'||actor.shopId!==shopId)
      throw new HttpError(403,'OWNER_ONLY','দোকানের মালিকের অনুমতি প্রয়োজন');
    if(write)deps.requireActive(actor);
    return actor;
  };
  app.get('/api/shops/:shopId/storefront/courier',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,false);
    return orderRead(actor,async tx=>{
      const row=await tx.query(
        'SELECT s.provider,s.auto_book_on_accept,s.credential_envelope IS NOT NULL AS steadfast_configured,p.credential_envelope IS NOT NULL AS pathao_configured,p.store_id,p.environment FROM shop_courier_settings s LEFT JOIN shop_pathao_settings p ON p.shop_id=s.shop_id WHERE s.shop_id=$1',
        [shopId]);
      const account=row.rows[0];
      return {
        provider:account?.provider??'STEADFAST',autoBook:account?.auto_book_on_accept??false,
        configured:account?.provider==='PATHAO'?Boolean(account.pathao_configured):Boolean(account?.steadfast_configured),
        steadfastConfigured:Boolean(account?.steadfast_configured),
        pathaoConfigured:Boolean(account?.pathao_configured),
        pathaoStoreId:account?.store_id===undefined||account?.store_id===null?null:Number(account.store_id),
        pathaoEnvironment:account?.environment??null,
        pathaoLiveEnabled:process.env.OZZYL_PATHAO_LIVE_BOOKING_ENABLED==='true'
      };
    });
  });
  app.put('/api/shops/:shopId/storefront/courier',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,true);
    const input=courierCredentialsInput.parse(request.body);
    return orderWrite(actor,true,tx=>saveCourierSettings(tx,shopId,actor.id,input));
  });
  app.put('/api/shops/:shopId/storefront/courier/pathao',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,true);
    const input=pathaoSettingsInput.parse(request.body);
    return orderWrite(actor,true,tx=>savePathaoSettings(tx,shopId,actor.id,input));
  });
  app.post('/api/shops/:shopId/storefront/courier/pathao/verify',
    {config:{rateLimit:{max:4,timeWindow:'10 minutes'}}},
    async request=>{
      const {shopId}=shopParams.parse(request.params);
      await owner(request,shopId,true);
      // Pathao login + GET /stores only. No shipment, stock or payment write.
      return verifySavedPathaoStore(shopId);
    }
  );
  app.get('/api/shops/:shopId/storefront/courier/shipments',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,false);
    return orderRead(actor,async tx=>{
      const rows=await tx.query(
        'SELECT invoice_id,provider,provider_environment,booking_ref,status,tracking_code,error_code,updated_at FROM storefront_courier_shipments WHERE shop_id=$1 ORDER BY created_at DESC,id DESC LIMIT 60',
        [shopId]);
      return {shipments:rows.rows.map(r=>({
        invoiceId:r.invoice_id,provider:r.provider,environment:r.provider_environment,bookingRef:r.booking_ref,
        status:r.status,trackingCode:r.tracking_code,
        trackingUrl:r.provider==='STEADFAST'?steadfastTrackingLink(r.tracking_code):null,
        errorCode:r.error_code,updatedAt:r.updated_at
      }))};
    });
  });
  app.get('/api/shops/:shopId/storefront/courier/shipments/:invoiceId/status',async request=>{
    const {shopId,invoiceId}=shipmentParams.parse(request.params);
    await owner(request,shopId,false);
    return readPathaoShipmentStatus(shopId,invoiceId);
  });
  app.post('/api/shops/:shopId/storefront/courier/shipments/:invoiceId/dispatch',async request=>{
    const {shopId,invoiceId}=shipmentParams.parse(request.params);
    const actor=await owner(request,shopId,true);
    const ready=await orderRead(actor,async tx=>{
      const r=await tx.query(
        'SELECT status FROM storefront_courier_shipments WHERE shop_id=$1 AND invoice_id=$2',
        [shopId,invoiceId]);
      return r.rows[0]?.status??null;
    });
    if(ready!=='READY')
      throw new HttpError(409,'COURIER_ALREADY_DISPATCHED',
        'শুধু নতুন READY booking পাঠানো যাবে; অনিশ্চিত booking আবার পাঠাবেন না');
    return dispatchQueuedCourier(shopId,invoiceId);
  });
  app.post('/api/shops/:shopId/storefront/courier/shipments/:invoiceId/recover',async request=>{
    const {shopId,invoiceId}=shipmentParams.parse(request.params);
    const actor=await owner(request,shopId,true);
    return orderWrite(actor,true,async tx=>{
      // A crashed dispatch may already have created a provider consignment.
      // A stale row must become RECONCILE_REQUIRED, never READY/re-send.
      const changed=await tx.query(
        "UPDATE storefront_courier_shipments SET status='RECONCILE_REQUIRED',error_code='NETWORK_UNKNOWN',updated_at=clock_timestamp() WHERE shop_id=$1 AND invoice_id=$2 AND status='DISPATCHING' AND claimed_at<clock_timestamp()-interval '2 minutes' RETURNING id",
        [shopId,invoiceId]);
      if(!changed.rowCount)
        throw new HttpError(409,'COURIER_RECOVERY_NOT_READY',
          'এই courier dispatch এখনও চলতে পারে; পুরোনো হলেই যাচাই করা যাবে');
      await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'STOREFRONT_COURIER_RECOVERY',$3,$4::jsonb)",
        [shopId,actor.id,invoiceId,JSON.stringify({status:'RECONCILE_REQUIRED'})]);
      return {status:'RECONCILE_REQUIRED',invoiceId};
    });
  });
  app.post('/api/shops/:shopId/storefront/courier/shipments/:invoiceId/reconcile',async request=>{
    const {shopId,invoiceId}=shipmentParams.parse(request.params);
    const actor=await owner(request,shopId,true);
    return reconcileUncertainCourier(shopId,invoiceId,actor.id);
  });
  app.post('/api/shops/:shopId/storefront/courier/shipments/:invoiceId/retry',async request=>{
    const {shopId,invoiceId}=shipmentParams.parse(request.params);
    const actor=await owner(request,shopId,true);
    const retry=await orderWrite(actor,true,async tx=>{
      const row=await tx.query('SELECT status,attempt_count FROM storefront_courier_shipments WHERE shop_id=$1 AND invoice_id=$2 FOR UPDATE',[shopId,invoiceId]);
      if(!row.rowCount)throw new HttpError(404,'SHIPMENT_NOT_FOUND','Courier booking পাওয়া যায়নি');
      if(row.rows[0].status!=='REJECTED'||row.rows[0].attempt_count>=3)
        throw new HttpError(409,'COURIER_RETRY_BLOCKED','অনিশ্চিত booking বা সর্বোচ্চ প্রচেষ্টা হলে আবার পাঠানো যাবে না');
      await tx.query(
        "UPDATE storefront_courier_shipments SET status='READY',error_code=NULL,updated_at=clock_timestamp() WHERE shop_id=$1 AND invoice_id=$2",
        [shopId,invoiceId]);
      await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,target_id) VALUES($1,$2,'STOREFRONT_COURIER_RETRY_REQUESTED',$3)",
        [shopId,actor.id,invoiceId]);
      return {ready:true};
    });
    if(!retry.ready)throw new HttpError(409,'COURIER_NOT_READY','Courier booking প্রস্তুত নয়');
    return dispatchQueuedCourier(shopId,invoiceId);
  });
}
