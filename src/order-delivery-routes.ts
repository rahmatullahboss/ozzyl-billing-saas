import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
import {shopCommerceCapabilityEnabled} from './commerce-shop-capability-authority.js';
import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import {enqueueSaleConfirmation,enqueuePostCollectionNotifications} from './pos-transactional-sms.js';
import {z} from 'zod';
import {cookieName,sessionTokenHash,type ShopActor} from './auth.js';
import {resolveG16ExistingOrderTx} from './branch/g16-tracked-order.js';
import {g16RuntimeEnabled} from './branch/g16-immediate-sale.js';
import {listCashierPickupsTx,postCashierPickupTx} from './branch/g16-cashier-pickup.js';
import type {G16Principal} from './branch/g16-common.js';
import {makeCsv} from './csv.js';
import {
  orderUuid,orderDate,createOrderInput,laterPaymentInput,handoverInput,readyInput,cancelInput,
  orderListQuery,orderReportQuery,validateOrderRange,orderReturnInput,partialReturnPreviewInput,expireReservationBatchInput
} from './order-delivery-schema.js';
import {
  orderFail,orderRead,orderWrite,orderIdempotent,recheckOrderActor,
  createOrder,orderDetailForActor,
  collectOrder,handoverOrder,markOrderReady,cancelOrder,listOrders,orderReport,exportOrders,
  type OrderStockPort
} from './order-delivery-repository.js';
import {returnUndeliveredOrder} from './order-return-repository.js';
import {returnFullTrackedOrder} from './order-full-return-repository.js';
import {returnPartialTrackedOrder} from './order-partial-return-repository.js';
import {reconcileOriginalReturnEmiInTx,readOriginalReturnEmiContextTx} from './order-return-emi-reconciliation.js';
import {correctionReviewInput,correctionRecordInput,correctionWithdrawInput,previewPaymentCorrectionTx,recordPaymentCorrectionReviewTx,listPaymentCorrectionReviewsTx,withdrawPaymentCorrectionReviewTx,postOriginalNonCashPaymentCorrectionTx,postOriginalManualMethodReclassificationTx,postOriginalCashPaymentAdjustmentTx} from './branch/g16-payment-correction-review.js';
import {resolveTrackedRefundAllocationTx} from './branch/g16-tracked-refund-allocation.js';
import {immediateCashCorrectionSourcesTx} from './branch/g16-immediate-correction-sources.js';
import {previewPartialTrackedReturn} from './order-partial-return-preview.js';
import {scopedTx} from './db.js';
import {assertG16OriginalStockFlowSupportedTx} from './branch/g16-stock-compatibility.js';
import {
  g11CouponAwareInvoiceTx,g11CompensateCouponTrackedReturnTx
} from './g11-coupon-aware-financial-tx.js';

export interface OrderRouteDeps {
  requireShop:(request:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
  requireActive:(actor:ShopActor)=>void;
  stock:OrderStockPort; // Required fail-closed dependency, provided by Agent 02/00 integration.
}
const params=z.strictObject({shopId:orderUuid});
const invoiceParams=params.extend({invoiceId:orderUuid});
const todayDhaka=()=>new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
function orderSessionHash(req:FastifyRequest):string|null{
  const token=req.cookies?.[cookieName];
  return token?sessionTokenHash(token):null;
}
function originalPrincipal(req:FastifyRequest,actor:ShopActor):G16Principal|undefined{
  const sessionHash=orderSessionHash(req);
  return sessionHash?{actor,sessionHash}:undefined;
}
function integratedG16Operation(operation:string):boolean{
  return operation==='order_create'||operation.startsWith('order_handover:')||
    operation.startsWith('order_cancel:')||operation.startsWith('order_payment:')||operation.startsWith('order_ready:');
}
function isSupportedG16Return(body:unknown):boolean{
  const parsed=orderReturnInput.safeParse(body);if(!parsed.success)return false;
  const r=parsed.data;return r.scope==='PARTIAL_ITEMS'||r.scope==='FULL_UNDELIVERED'||(r.scope==='FULL_RETURN'&&(r.receivedItems.length>0||r.refundAmountMinor>0));
}
function keyFrom(req:FastifyRequest){
  const key=req.headers['idempotency-key'];
  if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
    orderFail('IDEMPOTENCY_REQUIRED','নিরাপদ Idempotency-Key প্রয়োজন',422);
  return key;
}
function databaseError(e:unknown):never{
  const code=(e as {code?:string})?.code;
  if(code==='23505')orderFail('DUPLICATE_EVENT','এই রেকর্ড আগে সংরক্ষিত হয়েছে',409);
  if(code==='23503')orderFail('INVALID_REFERENCE','ভিন্ন দোকানের বা অনুপস্থিত তথ্য',422);
  if(code==='23514'||code==='22003'||code==='22008'||code==='22P02')
    orderFail('INVALID_ORDER','অর্ডারের পরিমাণ/তারিখ সঠিক নয়',422);
  throw e;
}
async function authenticate(req:FastifyRequest,id:string,deps:OrderRouteDeps,ownerOnly=true,write=false){
  const actor=await deps.requireShop(req,id,ownerOnly);
  if(actor.shopId!==id||(ownerOnly&&actor.role!=='OWNER'))
    orderFail('FORBIDDEN','এই দোকানে অনুমতি নেই',403);
  if(write)deps.requireActive(actor);
  return actor;
}
async function mutate<T extends object>(
  actor:ShopActor,key:string,operation:string,body:unknown,ownerOnly:boolean,
  action:(tx:import('pg').PoolClient)=>Promise<T>,
  couponAwareReturnInvoiceId?:string
):Promise<T&{replayed:boolean}>{
  try{
    // Only tracked RETURNS need coupon routing. Original tracked checkout,
    // collections, handovers, cancellation and cash workflows stay unchanged.
    if(couponAwareReturnInvoiceId){
      return await g11CouponAwareInvoiceTx(actor.shopId,couponAwareReturnInvoiceId,
        async tx=>{
          await recheckOrderActor(tx,actor,true,ownerOnly);
          return orderIdempotent(tx,actor.shopId,actor.id,key,operation,body,
            async()=>{
           if(!integratedG16Operation(operation)&&!(operation.startsWith('order_return:')&&isSupportedG16Return(body)))
              await assertG16OriginalStockFlowSupportedTx(tx,actor.shopId,'TRACKED_ORDER');
           return action(tx);
         });
        });
    }
    return await orderWrite(actor,ownerOnly,tx=>
      orderIdempotent(tx,actor.shopId,actor.id,key,operation,body,async()=>{
           if(!integratedG16Operation(operation)&&!(operation.startsWith('order_return:')&&isSupportedG16Return(body)))
              await assertG16OriginalStockFlowSupportedTx(tx,actor.shopId,'TRACKED_ORDER');
           return action(tx);
         }));
  }
  catch(e){return databaseError(e);}
}
export function registerOrderDeliveryRoutes(app:FastifyInstance,deps:OrderRouteDeps):void{
  // One original correction workflow for both tracked orders and immediate retail.
  // The owner reads source candidates; the original restricted writer validates posting.
  app.get('/api/shops/:shopId/bills/:invoiceId/cash-correction-sources',async(req,reply)=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true,false),principal=originalPrincipal(req,actor);
    if(!principal||!g16RuntimeEnabled())return orderFail('G16_RETAIL_CORRECTION_NOT_READY','Original finance source unavailable',409);
    return reply.header('cache-control','private, no-store').send(await orderRead(actor,tx=>immediateCashCorrectionSourcesTx(tx,principal,invoiceId)));
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/payment-correction-review/preview',async(req,reply)=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true,true),principal=originalPrincipal(req,actor);
    if(!principal||!g16RuntimeEnabled())return orderFail('G16_CORRECTION_REVIEW_NOT_READY','Correction evidence review unavailable',409);
    const body=correctionReviewInput.parse(req.body);
    return reply.header('cache-control','private, no-store').send(await orderRead(actor,tx=>previewPaymentCorrectionTx(tx,principal,invoiceId,body)));
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/payment-correction-review',async(req,reply)=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true,true),principal=originalPrincipal(req,actor);
    if(!principal||!g16RuntimeEnabled())return orderFail('G16_CORRECTION_REVIEW_NOT_READY','Correction evidence review unavailable',409);
    const body=correctionRecordInput.parse(req.body),key=keyFrom(req);
    const result=await orderWrite(actor,true,tx=>orderIdempotent(tx,shopId,actor.id,key,'order_payment_correction_review:'+invoiceId,body,
      ()=>recordPaymentCorrectionReviewTx(tx,principal,invoiceId,body)));
    return reply.header('cache-control','private, no-store').code(result.replayed?200:201).send(result);
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/payment-correction-review/:reviewId/withdraw',async(req,reply)=>{
    const {shopId,invoiceId,reviewId}=invoiceParams.extend({reviewId:orderUuid}).parse(req.params);
    const actor=await authenticate(req,shopId,deps,true,true),principal=originalPrincipal(req,actor);
    if(!principal||!g16RuntimeEnabled())return orderFail('G16_CORRECTION_REVIEW_NOT_READY','Correction evidence review unavailable',409);
    const body=correctionWithdrawInput.parse(req.body),key=keyFrom(req);
    const result=await orderWrite(actor,true,tx=>orderIdempotent(tx,shopId,actor.id,key,'order_payment_correction_withdraw:'+invoiceId+':'+reviewId,body,
      ()=>withdrawPaymentCorrectionReviewTx(tx,principal,invoiceId,reviewId,body)));
    return reply.header('cache-control','private, no-store').code(result.replayed?200:201).send(result);
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/payment-correction-review/:reviewId/post',async(req,reply)=>{
   const {shopId,invoiceId,reviewId}=invoiceParams.extend({reviewId:orderUuid}).parse(req.params);
   const actor=await authenticate(req,shopId,deps,true,true),principal=originalPrincipal(req,actor);
   if(!principal||!g16RuntimeEnabled())return orderFail('G16_CORRECTION_NOT_READY','Correction posting unavailable',409);
   const body=z.strictObject({snapshotDigest:z.string().regex(/^[a-f0-9]{64}$/)}).parse(req.body);
   const key=keyFrom(req);
   const result=await orderWrite(actor,true,tx=>orderIdempotent(tx,shopId,actor.id,key,
    'order_payment_correction_post:'+invoiceId+':'+reviewId,body,
    ()=>postOriginalNonCashPaymentCorrectionTx(tx,principal,invoiceId,reviewId,body.snapshotDigest)));
   return reply.header('cache-control','private, no-store').code(result.replayed?200:201).send(result);
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/payment-correction-review/:reviewId/post-method',async(req,reply)=>{
   const {shopId,invoiceId,reviewId}=invoiceParams.extend({reviewId:orderUuid}).parse(req.params);
   const actor=await authenticate(req,shopId,deps,true,true),principal=originalPrincipal(req,actor);
   if(!principal||!g16RuntimeEnabled())return orderFail('G16_RECLASS_NOT_READY','Method reclassification unavailable',409);
   const body=z.strictObject({snapshotDigest:z.string().regex(/^[a-f0-9]{64}$/)}).parse(req.body);
   const key=keyFrom(req);
   const result=await orderWrite(actor,true,tx=>orderIdempotent(tx,shopId,actor.id,key,
    'order_payment_method_reclassification:'+invoiceId+':'+reviewId,body,
    ()=>postOriginalManualMethodReclassificationTx(tx,principal,invoiceId,reviewId,body.snapshotDigest)));
   return reply.header('cache-control','private, no-store').code(result.replayed?200:201).send(result);
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/payment-correction-review/:reviewId/post-cash',async(req,reply)=>{
   const {shopId,invoiceId,reviewId}=invoiceParams.extend({reviewId:orderUuid}).parse(req.params);
   const actor=await authenticate(req,shopId,deps,true,true),principal=originalPrincipal(req,actor);
   if(!principal||!g16RuntimeEnabled())return orderFail('G16_CASH_CORRECTION_NOT_READY','Cash reconciliation unavailable',409);
   const body=z.strictObject({
    snapshotDigest:z.string().regex(/^[a-f0-9]{64}$/),cashShiftId:orderUuid,
    observedCashMinor:z.string().regex(/^(0|[1-9]\d{0,15})$/).refine(v=>BigInt(v)<=BigInt(Number.MAX_SAFE_INTEGER)),
    confirmedCashReconciliation:z.literal(true)
   }).parse(req.body);
   const key=keyFrom(req);
   const result=await orderWrite(actor,true,tx=>orderIdempotent(tx,shopId,actor.id,key,
    'order_payment_cash_correction_post:'+invoiceId+':'+reviewId,body,
    ()=>postOriginalCashPaymentAdjustmentTx(tx,principal,invoiceId,reviewId,body.snapshotDigest,
       body.cashShiftId,body.observedCashMinor,body.confirmedCashReconciliation)));
   return reply.header('cache-control','private, no-store').code(result.replayed?200:201).send(result);
  });
  app.get('/api/shops/:shopId/orders/:invoiceId/payment-correction-review',async(req,reply)=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true),principal=originalPrincipal(req,actor);
    if(!principal||!g16RuntimeEnabled())return orderFail('G16_CORRECTION_REVIEW_NOT_READY','Correction evidence review unavailable',409);
    return reply.header('cache-control','private, no-store').send(await orderRead(actor,tx=>listPaymentCorrectionReviewsTx(tx,principal,invoiceId)));
  });
  app.get('/api/shops/:shopId/orders/:invoiceId/return-emi',async(req,reply)=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true);
    const context=await orderRead(actor,tx=>readOriginalReturnEmiContextTx(tx,shopId,invoiceId));
    return reply.header('cache-control','private, no-store').send(context);
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/returns/preview',async(req,reply)=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true,true);
    const draft=partialReturnPreviewInput.parse(req.body);
    const quote=await scopedTx(shopId,tx=>previewPartialTrackedReturn(tx,actor,invoiceId,draft),
      {isolation:'REPEATABLE READ',readOnly:true});
    return reply.header('cache-control','private, no-store').send(quote);
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/returns',async(req,reply)=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true,true);
    const key=keyFrom(req),body=orderReturnInput.parse(req.body);
    const result=await mutate<
      Awaited<ReturnType<typeof returnUndeliveredOrder>>|
      Awaited<ReturnType<typeof returnFullTrackedOrder>>|
      Awaited<ReturnType<typeof returnPartialTrackedOrder>>
    >(actor,key,'order_return:'+invoiceId,body,true,
      async tx=>{
        const g16Active=g16RuntimeEnabled()&&(await tx.query<{mode:string}>('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId])).rows[0]?.mode==='ACTIVE';
        const hasSource=Boolean(body.branchId||body.cashShiftId||('returnLocationId' in body&&body.returnLocationId||(body.scope==='FULL_RETURN'&&body.receivedItems.some(l=>l.returnLocationId))));
        if(body.scope==='FULL_RETURN'&&body.returnLocationId&&!body.receivedItems.length)orderFail('G16_FULL_RETURN_RECEIPT_REQUIRED','Return location requires physical receipt',422);
        if(hasSource&&!g16Active)orderFail('G16_FIN_NOT_ACTIVE','Refund source fields require ACTIVE G16',409);
        if(g16Active&&!isSupportedG16Return(body))orderFail('G16_TRACKED_ORDER_LOCATION_WRITER_REQUIRED','Delivered-item return custody not certified',409);
        const allocations=g16Active?await resolveTrackedRefundAllocationTx(tx,shopId,invoiceId,body.refundAmountMinor,body.refundPaymentAllocations,body.scope==='PARTIAL_ITEMS'?body.expectedCreditBeforeMinor:undefined):body.refundPaymentAllocations;
        const result=body.scope==='FULL_UNDELIVERED'||(g16Active&&body.scope==='FULL_RETURN'&&body.receivedItems.length===0&&body.refundAmountMinor>0)
          ?await returnUndeliveredOrder(tx,actor,invoiceId,body,originalPrincipal(req,actor))
          :body.scope==='FULL_RETURN'
            ?await returnFullTrackedOrder(tx,actor,invoiceId,body,originalPrincipal(req,actor))
            :await returnPartialTrackedOrder(tx,actor,invoiceId,body,undefined,originalPrincipal(req,actor));
        // Original allocation is mandatory after schema admission. Before that,
        // preserve the existing explicit allocation contract. No second posting.
        let linked:typeof allocations;
        if(allocations){
          const principal=originalPrincipal(req,actor);
          if(!g16Active||!principal||!result.refundId||body.refundAmountMinor<=0||
             allocations.reduce((n,a)=>n+BigInt(a.amountMinor),0n)!==BigInt(body.refundAmountMinor))
            orderFail('G16_REFUND_ALLOCATION_INVALID','Exact original payment and refund amount required',422);
          const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_allocate_original_return_payment(uuid,uuid,uuid,uuid,text,jsonb)') IS NOT NULL AS ready");
          if(!ready.rows[0]?.ready)orderFail('G16_REFUND_ALLOCATION_PENDING','Original payment allocation schema pending',409);
          const proof=await tx.query<{result:NonNullable<typeof allocations>}>("SELECT public.g16_allocate_original_return_payment($1,$2,$3,$4,$5,$6::jsonb) AS result",[shopId,invoiceId,result.refundId,actor.id,principal!.sessionHash,JSON.stringify(allocations)]);
          linked=proof.rows[0]?.result;
          if(!Array.isArray(linked)||linked.length!==allocations.length||allocations.some(a=>!linked!.some(l=>l.paymentId===a.paymentId&&l.amountMinor===a.amountMinor)))
            orderFail('G16_REFUND_ALLOCATION_RESULT_INVALID','Payment allocation receipt mismatch',409);
        }
        // Source-side future tracked-coupon reversal; runs AFTER canonical
        // return/stock/refund event but BEFORE original transaction COMMIT.
        const emiReconciliation=await reconcileOriginalReturnEmiInTx(
          tx,shopId,invoiceId,actor.id,body.emiReconciliation);
        await g11CompensateCouponTrackedReturnTx(tx,actor,invoiceId,result);
        return {...result,...(linked?{refundPaymentAllocations:linked}:{}),
          ...(emiReconciliation?{emiReconciliation}:{})};
      },invoiceId);
    return reply.code(result.replayed?200:201).send(result);
  });
  app.post('/api/shops/:shopId/orders',async(req,reply:FastifyReply)=>{
    const {shopId}=params.parse(req.params);
    const actor=await authenticate(req,shopId,deps,false,true);
    const key=keyFrom(req),body=createOrderInput.parse(req.body);
    const result=await mutate(actor,key,'order_create',body,false,async tx=>{
      const created=await createOrder(tx,shopId,actor.id,body,deps.stock,actor,
        originalPrincipal(req,actor));
      // One existing invoice/stock/idempotency transaction owns SMS intent.
      if(await shopCommerceCapabilityEnabled(tx,shopId,'TRANSACTIONAL_SMS'))
        await enqueueSaleConfirmation(tx,shopId,created.order.invoiceId);
      return created;
    });
    return reply.code(result.replayed?200:201).send(result);
  });
  app.get('/api/shops/:shopId/branch-pickups',async req=>{
    const {shopId}=params.parse(req.params),actor=await authenticate(req,shopId,deps,false,true);
    const {branchId}=z.strictObject({branchId:orderUuid}).parse(req.query);
    const principal=originalPrincipal(req,actor);
    if(!principal)orderFail('G16_PICKUP_SESSION_REQUIRED','Authenticated session required',403);
    return orderWrite(actor,false,tx=>listCashierPickupsTx(tx,principal!,branchId));
  });
  app.post('/api/shops/:shopId/branch-pickups/:invoiceId/handovers',async(req,reply:FastifyReply)=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params),actor=await authenticate(req,shopId,deps,false,true);
    const principal=originalPrincipal(req,actor),key=keyFrom(req);
    if(!principal)orderFail('G16_PICKUP_SESSION_REQUIRED','Authenticated session required',403);
    const body=z.strictObject({branchId:orderUuid,handedOverOn:orderDate,
      items:z.array(z.strictObject({invoiceLineId:orderUuid,quantity:z.string().regex(/^[1-9][0-9]{0,6}$/)})).min(1).max(50)})
      .refine(x=>new Set(x.items.map(i=>i.invoiceLineId)).size===x.items.length,'Duplicate pickup line').parse(req.body);
    const result=await orderWrite(actor,false,tx=>postCashierPickupTx(tx,principal!,invoiceId,key,body,deps.stock));
    return reply.code(result.replayed?200:201).send(result);
  });
  app.get('/api/shops/:shopId/orders',async req=>{
    const {shopId}=params.parse(req.params),actor=await authenticate(req,shopId,deps);
    const q=orderListQuery.parse(req.query);
    validateOrderRange(q.expectedFrom,q.expectedTo);
    return orderRead(actor,tx=>listOrders(tx,shopId,q));
  });
  app.get('/api/shops/:shopId/orders/:invoiceId',async req=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params),actor=await authenticate(req,shopId,deps,false);
    return orderDetailForActor(actor,invoiceId);
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/payments',async req=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true,true);
    const key=keyFrom(req),body=laterPaymentInput.parse(req.body);
    return mutate(actor,key,'order_payment:'+invoiceId,body,true,async tx=>{
      const collected=await collectOrder(tx,shopId,actor.id,invoiceId,body,
        originalPrincipal(req,actor));
      if(collected.newPaymentId&&await shopCommerceCapabilityEnabled(tx,shopId,'TRANSACTIONAL_SMS'))
        await enqueuePostCollectionNotifications(tx,shopId,invoiceId,collected.newPaymentId);
      return collected;
    });
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/handovers',async req=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true,true);
    const key=keyFrom(req),body=handoverInput.parse(req.body);
    return mutate(actor,key,'order_handover:'+invoiceId,body,true,async tx=>{
      const g16=await resolveG16ExistingOrderTx(tx,shopId,actor,orderSessionHash(req),invoiceId);
      const handed=await handoverOrder(tx,shopId,actor.id,invoiceId,body,deps.stock,g16,originalPrincipal(req,actor));
      if('newPaymentId' in handed&&typeof handed.newPaymentId==='string'&&await shopCommerceCapabilityEnabled(tx,shopId,'TRANSACTIONAL_SMS'))
        await enqueuePostCollectionNotifications(tx,shopId,invoiceId,handed.newPaymentId);
      return handed;
    });
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/ready',async req=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true,true);
    const key=keyFrom(req),body=readyInput.parse(req.body??{});
    return mutate(actor,key,'order_ready:'+invoiceId,body,true,async tx=>{
      // READY is status-only, but ACTIVE still requires authenticated original
      // issuing location/branch provenance before recording readiness.
      await resolveG16ExistingOrderTx(tx,shopId,actor,orderSessionHash(req),invoiceId);
      return markOrderReady(tx,shopId,actor.id,invoiceId);
    });
  });
  // Explicit owner-selected batch, not an unattended scheduler. All original
  // releases, audits and the durable request receipt commit or roll back together.
  app.post('/api/shops/:shopId/order-tracking/expire-reservations',async req=>{
    const {shopId}=params.parse(req.params),actor=await authenticate(req,shopId,deps,true,true);
    const key=keyFrom(req),parsed=expireReservationBatchInput.parse(req.body);
    const body={...parsed,orders:[...parsed.orders].sort((a,b)=>a.invoiceId.localeCompare(b.invoiceId))};
    return mutate(actor,key,'order_cancel:expiry_batch',body,true,async tx=>{
      const principal=originalPrincipal(req,actor);
      if(!principal||!g16RuntimeEnabled())orderFail('G16_EXPIRY_PRINCIPAL_REQUIRED','Original authenticated expiry authority required',403);
      const ids=body.orders.map(o=>o.invoiceId);
      const found=await tx.query<{id:string;expires_on:string|null}>(`SELECT id,to_jsonb(i)->>'reservation_expires_on' AS expires_on
        FROM invoices i WHERE shop_id=$1 AND tracked_order=true AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE`,[shopId,ids]);
      if(found.rows.length!==ids.length||body.orders.some(o=>!found.rows.some(r=>r.id===o.invoiceId&&r.expires_on===o.expiresOn)))
        orderFail('G16_EXPIRY_SELECTION_STALE','Selected original reservation is missing or changed',409);
      const contexts=[];
      for(const id of ids){
        const context=await resolveG16ExistingOrderTx(tx,shopId,actor,principal.sessionHash,id);
        if(!context)orderFail('G16_EXPIRY_AUTHORITY_REQUIRED','ACTIVE original reservation authority required',409);
        contexts.push(context);
      }
      await tx.query(`SELECT p.id FROM catalog_products p WHERE p.shop_id=$1 AND EXISTS(
        SELECT 1 FROM invoice_lines l WHERE l.shop_id=p.shop_id AND l.product_id=p.id AND l.invoice_id=ANY($2::uuid[])) ORDER BY p.id FOR UPDATE`,[shopId,ids]);
      const released:Array<{invoiceId:string;expiresOn:string;status:'VOIDED'}>=[];
      for(let i=0;i<body.orders.length;i++){
        const item=body.orders[i];
        const result=await cancelOrder(tx,shopId,actor.id,item.invoiceId,body.reason,deps.stock,principal,undefined,contexts[i],true);
        if(result.order.status!=='VOIDED'||result.order.invoiceId!==item.invoiceId||result.order.lineItems.some(l=>l.reservedPieces!==0))
          orderFail('G16_EXPIRY_RECEIPT_INVALID','Original reservation release was not verified',409);
        released.push({...item,status:'VOIDED'});
      }
      return {released,stockQuantityChanged:false,moneyPosted:false};
    });
  });
  app.post('/api/shops/:shopId/orders/:invoiceId/cancel',async req=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await authenticate(req,shopId,deps,true,true);
    const key=keyFrom(req),body=cancelInput.parse(req.body);
    return mutate(actor,key,'order_cancel:'+invoiceId,body,true,async tx=>{
      const physical=await tx.query(
        'SELECT 1 FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 AND (product_id IS NOT NULL OR requires_delivery=true) LIMIT 1',
        [shopId,invoiceId]);
      const g16=physical.rowCount
        ?await resolveG16ExistingOrderTx(tx,shopId,actor,orderSessionHash(req),invoiceId):null;
      return cancelOrder(tx,shopId,actor.id,invoiceId,body.reason,deps.stock,
        originalPrincipal(req,actor),body.branchId,g16,body.expireReservation===true);
    });
  });
  app.get('/api/shops/:shopId/order-tracking/summary',async req=>{
    const {shopId}=params.parse(req.params),actor=await authenticate(req,shopId,deps);
    const month=todayDhaka().slice(0,7)+'-01',today=todayDhaka();
    const query=z.strictObject({from:orderReportQuery.shape.from.optional(),to:orderReportQuery.shape.to.optional()}).parse(req.query);
    const from=query.from??month,to=query.to??today;
    validateOrderRange(from,to);
    return orderRead(actor,tx=>orderReport(tx,shopId,from,to));
  });
  app.get('/api/shops/:shopId/order-tracking/report',async req=>{
    const {shopId}=params.parse(req.params),actor=await authenticate(req,shopId,deps);
    const {from,to}=orderReportQuery.parse(req.query);
    validateOrderRange(from,to);
    return orderRead(actor,tx=>orderReport(tx,shopId,from,to));
  });
  app.get('/api/shops/:shopId/order-tracking/export.csv',async(req,reply:FastifyReply)=>{
    const {shopId}=params.parse(req.params),actor=await authenticate(req,shopId,deps);
    const orders=await orderRead(actor,tx=>exportOrders(tx,shopId));
    return reply.header('content-type','text/csv; charset=utf-8')
      .header('cache-control','private, no-store')
      .header('content-disposition','attachment; filename="ozzyl-order-dues.csv"')
      .send(makeCsv([
        ['Invoice','Customer','Phone','Date','Status','Payment Status','Delivery Stage','Delivery Status','Total Poisha','Collected Poisha','Due Poisha','Expected Delivery','Credit Adjustment Poisha','Manual Recorded Refund Poisha','Net Collected Poisha','Adjusted Total Poisha'],
        ...orders.map(x=>[x.invoiceNumber,x.customerName,x.customerPhone,x.createdAt,x.status,
          x.paymentStatus,x.deliveryStage,x.deliveryStatus,x.totalMinor,x.receivedMinor,x.dueMinor,x.expectedDeliveryOn??'',
          x.creditAdjustmentMinor,x.refundedMinor,x.netReceivedMinor,x.adjustedTotalMinor])
      ]));
  });
}
