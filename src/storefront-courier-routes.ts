import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import type {ShopActor} from './auth.js';
import {orderRead,orderWrite} from './order-delivery-repository.js';
import {courierCredentialsInput,saveCourierSettings,dispatchQueuedCourier,steadfastTrackingLink,reconcileUncertainCourier} from './storefront-courier.js';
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
      const row=await tx.query('SELECT provider,auto_book_on_accept,credential_envelope IS NOT NULL AS configured FROM shop_courier_settings WHERE shop_id=$1',[shopId]);
      return {provider:'STEADFAST',autoBook:row.rows[0]?.auto_book_on_accept??false,
        configured:row.rows[0]?.configured??false};
    });
  });
  app.put('/api/shops/:shopId/storefront/courier',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,true);
    const input=courierCredentialsInput.parse(request.body);
    return orderWrite(actor,true,tx=>saveCourierSettings(tx,shopId,actor.id,input));
  });
  app.get('/api/shops/:shopId/storefront/courier/shipments',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await owner(request,shopId,false);
    return orderRead(actor,async tx=>{
      const rows=await tx.query(
        'SELECT invoice_id,provider,booking_ref,status,tracking_code,error_code,updated_at FROM storefront_courier_shipments WHERE shop_id=$1 ORDER BY created_at DESC,id DESC LIMIT 60',
        [shopId]);
      return {shipments:rows.rows.map(r=>({
        invoiceId:r.invoice_id,provider:r.provider,bookingRef:r.booking_ref,
        status:r.status,trackingCode:r.tracking_code,
        trackingUrl:steadfastTrackingLink(r.tracking_code),
        errorCode:r.error_code,updatedAt:r.updated_at
      }))};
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
