/**
 * G12 route module registered by src/app.ts only with the default-OFF
 * OZZYL_G12_HOLD_ENABLED rollout flag. A00 must first apply the approved
 * numbered migration, check PG RLS and app-role grants.
 * Caller supplies an authenticated shop-scoped transaction runner (scopedTx).
 */
import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify';
import type {PoolClient} from 'pg';
import {z,ZodError} from 'zod';
import {cookieName,type ShopActor} from '../auth.js';
import {CommercePreflightError} from './agent06-preflight.js';
import {HeldCartError,createDurableHeldCart,readDurableHeldCart,
  listDurableHeldCarts,updateDurableHeldCart,discardDurableHeldCart,
  readDurableHeldCartRestore,readG15ReconnectProducts} from './held-cart-repository.js';

const uuid=z.string().uuid();
const shopParams=z.strictObject({shopId:uuid});
const draftParams=shopParams.extend({draftId:uuid});
const createBody=z.strictObject({id:uuid,editor:z.unknown()});
const writeBody=z.strictObject({expectedRevision:z.number().int().safe().min(1),editor:z.unknown()});
const discardBody=z.strictObject({expectedRevision:z.number().int().safe().min(1)});

export interface HeldCartRouteDeps{
  requireShop:(req:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
  requireActive:(actor:ShopActor)=>void;
  /** Must call existing scopedTx(shopId, fn), not pool.query / a different shop. */
  runShopTx:<T>(shopId:string,fn:(tx:PoolClient)=>Promise<T>)=>Promise<T>;
  /** Independent flag. Only read-only G15 catalog evidence is exposed. */
  enableG15ReconnectProducts?:boolean;
  /** Independently revalidates shop-Owner opt-in against live session. */
  isG15ShopEnabled?:(request:FastifyRequest,shopId:string)=>Promise<boolean>;
}
async function auth(req:FastifyRequest,shopId:string,deps:HeldCartRouteDeps,write:boolean){
  const actor=await deps.requireShop(req,shopId,false);
  if(!actor||actor.shopId!==shopId||
    (actor.role!=='OWNER'&&actor.role!=='CASHIER'))
    throw new HeldCartError(403,'FORBIDDEN');
  if(write)deps.requireActive(actor);
  return actor;
}
/**
 * Bind the raw HttpOnly session bearer within the same shop transaction.
 * Provisional migration 070 verifies the bearer against the restricted
 * session table. No caller-writable user/role GUC can select a cashier.
 */
async function scopedHold<T>(req:FastifyRequest,shopId:string,deps:HeldCartRouteDeps,
  fn:(tx:PoolClient)=>Promise<T>):Promise<T>{
  const token=req.cookies?.[cookieName]??'';
  return deps.runShopTx(shopId,async tx=>{
    await tx.query("SELECT set_config('app.g12_bearer_token',$1,true)",[token]);
    return fn(tx);
  });
}
function apiError(error:unknown,reply:FastifyReply):FastifyReply{
  if(error instanceof ZodError)
    return reply.code(422).send({code:'INVALID_HELD_CART',message:'Invalid draft request'});
  if(error instanceof HeldCartError)
    return reply.code(error.statusCode).send({code:error.code,message:error.message});
  if(error instanceof CommercePreflightError){
    const status=error.code==='DRAFT_NOT_FOUND'?404:
      error.code==='DRAFT_FORBIDDEN'?403:
      error.code==='DRAFT_EXPIRED'?410:
      error.code==='DRAFT_VERSION_INVALID'?422:409;
    return reply.code(status).send({code:error.code,message:error.message});
  }
  throw error;
}
async function handle<T>(reply:FastifyReply,fn:()=>Promise<T>):Promise<T|FastifyReply>{
  reply.header('cache-control','private, no-store');
  try{return await fn();}
  catch(error){return apiError(error,reply);}
}
/**
 * A00 integration only:
 * registerHeldCartRoutes(app,{requireShop,requireActive,
 *   runShopTx:(shop,fn)=>scopedTx(shop,fn)});
 *
 * No endpoint consumes a draft as a sale. Resuming is a read; user must create
 * a brand-new checkout request, quote and authorize it on the canonical path.
 */
export function registerHeldCartRoutes(app:FastifyInstance,deps:HeldCartRouteDeps):void{
  if(deps.enableG15ReconnectProducts){
    app.get('/api/shops/:shopId/held-carts/reconnect-products',
      async(req,reply)=>handle(reply,async()=>{
        const {shopId}=shopParams.parse(req.params);
        const query=z.strictObject({ids:z.string().min(36).max(1849)}).parse(req.query);
        const ids=z.array(uuid).min(1).max(50).parse(query.ids.split(','));
        const actor=await auth(req,shopId,deps,false);
        if(!deps.isG15ShopEnabled||!(await deps.isG15ShopEnabled(req,shopId)))
          throw new HeldCartError(403,'G15_SHOP_NOT_ENABLED');
        const products=await scopedHold(req,shopId,deps,
          tx=>readG15ReconnectProducts(tx,actor,ids));
        return {products,postingAllowed:false,requiresFreshCheckoutQuote:true};
      }));
  }
  app.get('/api/shops/:shopId/held-carts',async(req,reply)=>handle(reply,async()=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await auth(req,shopId,deps,false);
    return {drafts:await scopedHold(req,shopId,deps,tx=>listDurableHeldCarts(tx,actor)),
      financialState:'DRAFT_ONLY',postingAllowed:false};
  }));
  app.get('/api/shops/:shopId/held-carts/:draftId/restore-review',
    async(req,reply)=>handle(reply,async()=>{
      const {shopId,draftId}=draftParams.parse(req.params);
      const actor=await auth(req,shopId,deps,false);
      return scopedHold(req,shopId,deps,tx=>readDurableHeldCartRestore(tx,actor,draftId));
    }));
  app.get('/api/shops/:shopId/held-carts/:draftId',async(req,reply)=>handle(reply,async()=>{
    const {shopId,draftId}=draftParams.parse(req.params);
    const actor=await auth(req,shopId,deps,false);
    return {draft:await scopedHold(req,shopId,deps,tx=>readDurableHeldCart(tx,actor,draftId))};
  }));
  app.post('/api/shops/:shopId/held-carts',async(req,reply)=>handle(reply,async()=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await auth(req,shopId,deps,true);
    const body=createBody.parse(req.body);
    const result=await scopedHold(req,shopId,deps,tx=>createDurableHeldCart(tx,actor,body.id,body.editor));
    return reply.code(result.replayed?200:201).send(result);
  }));
  app.put('/api/shops/:shopId/held-carts/:draftId',async(req,reply)=>handle(reply,async()=>{
    const {shopId,draftId}=draftParams.parse(req.params);
    const actor=await auth(req,shopId,deps,true);
    const body=writeBody.parse(req.body);
    return {draft:await scopedHold(req,shopId,deps,tx=>
      updateDurableHeldCart(tx,actor,draftId,body.expectedRevision,body.editor))};
  }));
  app.delete('/api/shops/:shopId/held-carts/:draftId',async(req,reply)=>handle(reply,async()=>{
    const {shopId,draftId}=draftParams.parse(req.params);
    const actor=await auth(req,shopId,deps,true);
    const body=discardBody.parse(req.body);
    return scopedHold(req,shopId,deps,tx=>discardDurableHeldCart(tx,actor,draftId,body.expectedRevision));
  }));
}
