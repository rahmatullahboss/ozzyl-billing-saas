/** REST-03 — authenticated shop-scoped gate for every Restaurant floor and
 * ticket endpoint. Reuses the audited Owner-published SQL301 setting reader;
 * never trusts the presentation-only businessFocus preference.
 *
 * This is not permission to post bills, payments, stock or kitchen dispatch.
 */
import type {FastifyRequest} from 'fastify';
import type {ShopActor} from './auth.js';
import type {FastifyRequest as RestaurantRequest} from 'fastify';
import {activeSubscription,cookieName,sessionTokenHash} from './auth.js';
import {authControlClient} from './auth-control-db.js';
import {HttpError} from './http-error.js';
import {readRestaurantSetting,restaurantDeploymentReady} from './restaurant-setting-repository.js';

export function restaurantMutationActor(request:RestaurantRequest,member:ShopActor){
  const cookie=request.cookies?.[cookieName];
  if(!cookie)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
  return {id:member.id,shopId:member.shopId,role:member.role,active:true,sessionHash:sessionTokenHash(cookie)};
}

export async function requireRestaurantScaffoldEnabled(request:FastifyRequest,member:ShopActor):Promise<void>{
  // Platform release and merchant opt-in are independent, both default OFF.
  if(!restaurantDeploymentReady())throw new HttpError(503,'RESTAURANT_MODULE_DISABLED','Restaurant মডিউল সার্ভারে চালু নেই');
  if(!activeSubscription(member))throw new HttpError(403,'SUBSCRIPTION_EXPIRED','সক্রিয় সাবস্ক্রিপশন প্রয়োজন');
  const cookie=request.cookies?.[cookieName];
  if(!cookie)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const client=await authControlClient(); // Never fall back to an unprivileged direct table SELECT.
  try{
    const setting=await readRestaurantSetting(client,{
      shopId:member.shopId,actorId:member.id,tokenHash:sessionTokenHash(cookie)
    });
    if(!setting.deploymentReady||!setting.enabled)
      throw new HttpError(409,'RESTAURANT_SHOP_NOT_ENABLED','দোকানের Owner Restaurant মডিউল চালু করেননি');
  }catch(error){
    if((error as {code?:string})?.code==='42501')
      throw new HttpError(403,'RESTAURANT_MEMBERSHIP_REVOKED','Restaurant অনুমতি বাতিল হয়েছে');
    throw error;
  }finally{client.release();}
}
