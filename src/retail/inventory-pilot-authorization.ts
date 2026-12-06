/** Shared G07/G08 shop-scoped pilot guard and authenticated UI readback.
 * No new DB writer or permission grant. The existing Owner, session,
 * subscription and PostgreSQL tenant/RLS checks still apply independently.
 */
import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {actorFromRequest,shopActor} from '../auth.js';
import {HttpError} from '../http-error.js';
import {registerInventoryOwnerSettingsRoutes} from './inventory-owner-preference.js';
import {inventoryPilotShopEnabled,type InventoryPilotModule}
  from '../../shared/inventory-pilot-policy.js';

export function requireInventoryPilotShop(shopId:string,module:InventoryPilotModule):void{
  if(!inventoryPilotShopEnabled(module,shopId,process.env))
    throw new HttpError(404,'INVENTORY_PILOT_NOT_ENABLED','এই দোকানে ফিচারটি চালু নেই');
}

const params=z.object({shopId:z.string().uuid()}).strict();
export function registerInventoryPilotAvailabilityRoute(app:FastifyInstance):void{
  registerInventoryOwnerSettingsRoutes(app);
  app.get('/api/shops/:shopId/inventory/pilot-modules',async(req,reply)=>{
    const {shopId}=params.parse(req.params);
    if(!await actorFromRequest(req))
      throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const actor=await shopActor(req,shopId);
    if(!actor)
      throw new HttpError(403,'FORBIDDEN','এই দোকানে প্রবেশের অনুমতি নেই');
    reply.header('cache-control','private, no-store');
    // These are optional Owner tools; Cashiers cannot create new variants,
    // approve stock corrections or access another shop's activation.
    const owner=actor.role==='OWNER';
    if(!owner)return {g07:false,g08:false};
    const {scopedTx}=await import('../db.js');
    const {inventoryOwnerEnabled}=await import('./inventory-owner-preference.js');
    return scopedTx(shopId,async tx=>({
      g07:inventoryPilotShopEnabled('G07',shopId,process.env)&&
        await inventoryOwnerEnabled(tx,shopId,'G07'),
      g08:inventoryPilotShopEnabled('G08',shopId,process.env)&&
        await inventoryOwnerEnabled(tx,shopId,'G08')
    }),{readOnly:true});
  });
}
