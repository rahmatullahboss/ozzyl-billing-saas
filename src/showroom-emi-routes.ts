/**
 * POS-EMI-01 route module, NOT registered by this task branch.
 * A00 owns src/app.ts registration and shared finance route integration.
 */
import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
import {requireShopCommerceCapability,shopCommerceCapabilityEnabled} from './commerce-shop-capability-authority.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {enqueuePostCollectionNotifications} from './pos-transactional-sms.js';
import type {ShopActor} from './auth.js';
import {scopedTx} from './db.js';
import {orderIdempotent,recheckOrderActor,collectOrder} from './order-delivery-repository.js';
import {laterPaymentInput,orderDate} from './order-delivery-schema.js';
import {
  previewEmiPlan,createEmiPlan,rescheduleEmiPlan,cancelEmiPlan,
  readEmiPlan,emiAgingReport,getEmiInvoiceId,invoiceEmiEvidence,requireEmiCollectionAgreementTx,emiFail
} from './showroom-emi-repository.js';
import {findOwnerEmiPlans,findInvoiceEmiPlans,readOwnerEmiHistory,readOwnerEmiMoneyHistory} from './showroom-emi-customer-read.js';

export interface ShowroomEmiRouteDeps {
  requireShop:(req:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
  requireActive:(actor:ShopActor)=>void;
}
const uuid=z.string().uuid();
const shopParams=z.strictObject({shopId:uuid});
const invoiceParams=shopParams.extend({invoiceId:uuid});
const planParams=shopParams.extend({planId:uuid});
const terms=z.strictObject({
  frequency:z.enum(['WEEKLY','MONTHLY']),
  firstDueOn:orderDate,
  installmentCount:z.number().int().min(1).max(60)
});
const create=terms.extend({reason:z.string().trim().min(8).max(300).optional()});
const reschedule=terms.extend({reason:z.string().trim().min(8).max(300)});
const cancel=z.strictObject({reason:z.string().trim().min(8).max(300)});
const page=z.strictObject({limit:z.coerce.number().int().min(1).max(100).optional(),
  offset:z.coerce.number().int().min(0).optional(),q:z.string().trim().max(120).optional()});
const dateQuery=z.strictObject({asOf:orderDate.optional()});
function idem(req:FastifyRequest):string {
  const value=req.headers['idempotency-key'];
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(value))
    emiFail('EMI_IDEMPOTENCY_REQUIRED','Idempotency-Key of 16..100 characters is required',422);
  return value;
}
async function auth(req:FastifyRequest,shop:string,deps:ShowroomEmiRouteDeps,write=false){
  const actor=await deps.requireShop(req,shop,true);
  if(actor.shopId!==shop||actor.role!=='OWNER')emiFail('EMI_FORBIDDEN','Owner authorization required',403);
  if(write)deps.requireActive(actor);
  return actor;
}
async function authorizedEmiOwner(tx:import('pg').PoolClient,actor:ShopActor,write:boolean){
  await recheckOrderActor(tx,actor,write,true);
  // Membership may be disabled without revoking the invite. Recheck inside
  // the same transaction to prevent a revoked owner from modifying terms.
  const r=await tx.query(`SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
    AND role='OWNER' AND active=true AND invite_revoked_at IS NULL FOR SHARE`,
    [actor.shopId,actor.id]);
  if(r.rowCount!==1)emiFail('EMI_FORBIDDEN','Active owner membership required',403);
}
async function ownerRead<T>(actor:ShopActor,fn:(tx:import('pg').PoolClient)=>Promise<T>):Promise<T>{
  return scopedTx(actor.shopId,async tx=>{
    await authorizedEmiOwner(tx,actor,false);
    return fn(tx);
  },{isolation:'REPEATABLE READ'});
}
async function ownerWrite<T extends object>(actor:ShopActor,key:string,operation:string,body:unknown,
  fn:(tx:import('pg').PoolClient)=>Promise<T>):Promise<T&{replayed:boolean}>{
  return scopedTx(actor.shopId,async tx=>{
    await authorizedEmiOwner(tx,actor,true);
    // Existing transaction-scoped idempotency fence, never a new money ledger.
    return orderIdempotent(tx,actor.shopId,actor.id,key,'showroom_emi:'+operation,body,()=>fn(tx));
  });
}
export function registerShowroomEmiRoutes(app:FastifyInstance,deps:ShowroomEmiRouteDeps):void {
  app.post('/api/shops/:shopId/invoices/:invoiceId/showroom-emi/preview',async req=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await auth(req,shopId,deps);
    const data=terms.parse(req.body);
    return ownerRead(actor,tx=>previewEmiPlan(tx,shopId,invoiceId,data));
  });
  app.post('/api/shops/:shopId/invoices/:invoiceId/showroom-emi',async(req,reply)=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await auth(req,shopId,deps,true);
    const data=create.parse(req.body);
    const result=await ownerWrite(actor,idem(req),'create:'+invoiceId,data,
      async tx=>{
        await requireShopCommerceCapability(tx,shopId,'INSTALLMENTS');
        return createEmiPlan(tx,shopId,invoiceId,actor.id,data);
      });
    return reply.code(result.replayed?200:201).header('cache-control','private, no-store').send(result);
  });
  app.get('/api/shops/:shopId/showroom-emi',async(req,reply)=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await auth(req,shopId,deps);
    const query=page.parse(req.query);
    return reply.header('cache-control','private, no-store').send(
      await ownerRead(actor,tx=>findOwnerEmiPlans(tx,shopId,query)));
  });
  app.get('/api/shops/:shopId/invoices/:invoiceId/showroom-emi',async(req,reply)=>{
    const {shopId,invoiceId}=invoiceParams.parse(req.params);
    const actor=await auth(req,shopId,deps);
    return reply.header('cache-control','private, no-store').send(
      await ownerRead(actor,tx=>findInvoiceEmiPlans(tx,shopId,invoiceId)));
  });
  app.get('/api/shops/:shopId/showroom-emi/:planId/history',async(req,reply)=>{
    const {shopId,planId}=planParams.parse(req.params);
    const actor=await auth(req,shopId,deps);
    return reply.header('cache-control','private, no-store').send(
      await ownerRead(actor,async tx=>({...(await readOwnerEmiHistory(tx,shopId,planId)),
        money:await readOwnerEmiMoneyHistory(tx,shopId,planId)})));
  });
  app.get('/api/shops/:shopId/showroom-emi/report',async(req,reply)=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await auth(req,shopId,deps);
    const query=dateQuery.parse(req.query);
    return reply.header('cache-control','private, no-store').send(
      await ownerRead(actor,tx=>emiAgingReport(tx,shopId,query.asOf)));
  });
  app.get('/api/shops/:shopId/showroom-emi/:planId',async(req,reply)=>{
    const {shopId,planId}=planParams.parse(req.params);
    const actor=await auth(req,shopId,deps);
    return reply.header('cache-control','private, no-store').send(
      await ownerRead(actor,tx=>readEmiPlan(tx,shopId,planId)));
  });
  app.post('/api/shops/:shopId/showroom-emi/:planId/reschedule',async(req,reply)=>{
    const {shopId,planId}=planParams.parse(req.params);
    const actor=await auth(req,shopId,deps,true);
    const data=reschedule.parse(req.body);
    const result=await ownerWrite(actor,idem(req),'reschedule:'+planId,data,
      tx=>rescheduleEmiPlan(tx,shopId,planId,actor.id,data));
    return reply.header('cache-control','private, no-store').send(result);
  });
  app.post('/api/shops/:shopId/showroom-emi/:planId/cancel',async(req,reply)=>{
    const {shopId,planId}=planParams.parse(req.params);
    const actor=await auth(req,shopId,deps,true);
    const data=cancel.parse(req.body);
    const result=await ownerWrite(actor,idem(req),'cancel:'+planId,data,
      tx=>cancelEmiPlan(tx,shopId,planId,actor.id,data.reason));
    return reply.header('cache-control','private, no-store').send(result);
  });
  app.post('/api/shops/:shopId/showroom-emi/:planId/collections',async(req,reply)=>{
    const {shopId,planId}=planParams.parse(req.params);
    const actor=await auth(req,shopId,deps,true);
    const data=laterPaymentInput.parse(req.body);
    const result=await ownerWrite(actor,idem(req),'collect:'+planId,data,async tx=>{
      // Canonical order writer owns invoice_payments, invoice balance, cash shift and audit.
      // It locks the invoice before the balance check. This route never writes money.
      const invoiceId=await getEmiInvoiceId(tx,shopId,planId);
      await invoiceEmiEvidence(tx,shopId,invoiceId,true);
      // Cancellation/reschedule also lock invoice first; check plan again after lock.
      await getEmiInvoiceId(tx,shopId,planId);
      await requireEmiCollectionAgreementTx(tx,shopId,planId);
      const canonical=await collectOrder(tx,shopId,actor.id,invoiceId,data);
      // Exactly once in the verified canonical collection transaction.
      if(await shopCommerceCapabilityEnabled(tx,shopId,'TRANSACTIONAL_SMS')&&canonical.newPaymentId)
        await enqueuePostCollectionNotifications(tx,shopId,invoiceId,canonical.newPaymentId);
      const plan=await readEmiPlan(tx,shopId,planId);
      return {paymentId:canonical.newPaymentId,invoiceId,emi:plan};
    });
    return reply.header('cache-control','private, no-store').send(result);
  });
}
