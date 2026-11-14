/**
 * G12 authorized, bounded PII retention adapter. NOT registered on app.ts.
 * A00 alone may mount with OZZYL_G12_HOLD_ENABLED and approved provisional
 * migration 070. No background cron, superuser bypass or unrestricted sweep.
 */
import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {cookieName,sessionTokenHash,type ShopActor} from '../auth.js';
import {recheckOrderActor} from '../order-delivery-repository.js';
import {purgeExpiredHeldCartsForShop} from './held-cart-expiry.js';

const params=z.strictObject({shopId:z.string().uuid()});
const bodySchema=z.strictObject({maxRows:z.number().int().min(1).max(100).default(50)});

export interface G12ExpiryRouteDeps {
  requireShop:(req:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
  runShopTx:<T>(shopId:string,fn:(tx:PoolClient)=>Promise<T>)=>Promise<T>;
}
/**
 * Uses the same verified bearer and tx-local SQL parameter as G12 CRUD.
 * Owner-only is deliberately stronger than an ordinary cashier's own-draft
 * access: authorized owner can clean all expired shop PII across cashiers.
 */
export function registerG12ExpiryRoutes(app:FastifyInstance,deps:G12ExpiryRouteDeps):void{
  app.post('/api/shops/:shopId/held-carts/retention/purge',async(req,reply:FastifyReply)=>{
    reply.header('cache-control','private, no-store');
    const {shopId}=params.parse(req.params);
    const {maxRows}=bodySchema.parse(req.body??{});
    const actor=await deps.requireShop(req,shopId,true);
    if(!actor||actor.shopId!==shopId||actor.role!=='OWNER')
      return reply.code(403).send({code:'G12_PURGE_OWNER_REQUIRED'});
    const bearer=req.cookies?.[cookieName];
    if(!bearer)
      return reply.code(401).send({code:'NOT_AUTHENTICATED'});
    const result=await deps.runShopTx(shopId,async tx=>{
      await tx.query("SELECT set_config('app.g12_bearer_token',$1,true)",[bearer]);
      // Never accept a trusted-owner HTTP actor paired with an unrelated
      // still-active Cashier bearer (or a stale/revoked session).
      const proof=await tx.query(
        'SELECT 1 FROM sessions WHERE token_hash=$1 AND user_id=$2 AND expires_at>clock_timestamp()',
        [sessionTokenHash(bearer),actor.id]);
      if(proof.rowCount!==1)
        throw Object.assign(new Error('G12 purge bearer does not match authorized owner'),
          {statusCode:403,code:'G12_PURGE_SESSION_MISMATCH'});
      // Verify latest membership and tenant under the SAME transaction.
      await recheckOrderActor(tx,actor,false,true);
      const removed=await purgeExpiredHeldCartsForShop(tx,shopId,maxRows);
      await tx.query(`INSERT INTO audit_events
        (shop_id,user_id,action,target_id,detail)
        VALUES($1,$2,'G12_HELD_CART_EXPIRED_PURGE',$1,$3::jsonb)`,
        [shopId,actor.id,JSON.stringify({deleted:removed.deleted,maxRows,
          piiContentLogged:false,approvedShopOnly:true})]);
      return removed;
    });
    return reply.code(200).send({
      deleted:result.deleted,maxRows,moreMayRemain:result.deleted===maxRows,
      personallyIdentifyingDataReturned:false
    });
  });
}
