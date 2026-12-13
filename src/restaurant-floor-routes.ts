import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {ZodError} from 'zod';
import {actorFromRequest, shopActor, type ShopActor} from './auth.js';
import {restaurantShopParams, restaurantFloorParams, restaurantTableParams, floorCreateSchema, floorUpdateSchema, tableCreateSchema, tableUpdateSchema} from './restaurant-floor-schema.js';
import {RestaurantFloorError, listFloorsWithTables, createFloor, updateFloor, createTable, updateTable} from './restaurant-floor-repository.js';
import {requireRestaurantScaffoldEnabled} from './restaurant-scaffold-access.js';

async function requireRestaurantMember(request:FastifyRequest, shopId:string, ownerOnly=false):Promise<ShopActor>{
  const actor = await actorFromRequest(request);
  if (!actor) throw new RestaurantFloorError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const member = await shopActor(request, shopId);
  if (!member || (ownerOnly && member.role !== 'OWNER'))
    throw new RestaurantFloorError(403,'FORBIDDEN','এই দোকানে অনুমতি নেই');
  await requireRestaurantScaffoldEnabled(request,member);
  return member;
}
async function guarded(reply:FastifyReply, run:()=>Promise<unknown>){
  try { return await run(); }
  catch (e) {
    if (e instanceof RestaurantFloorError) return reply.code(e.statusCode).send({code:e.code,message:e.message});
    if (e instanceof ZodError) return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফর্মের তথ্য সঠিক নয়'});
    if (e && typeof e==='object' && 'code' in e && (e as any).code === '23505')
      return reply.code(409).send({code:'RESTAURANT_NAME_EXISTS',message:'এই নামটি ইতিমধ্যে আছে'});
    if (e && typeof e==='object' && 'code' in e && ((e as any).code === '23503' || (e as any).code === '23514'))
      return reply.code(422).send({code:'RESTAURANT_CONSTRAINT',message:'Restaurant তথ্যের শর্ত পূরণ হয়নি'});
    throw e;
  }
}

export async function registerRestaurantFloorRoutes(app:FastifyInstance):Promise<void>{
  app.get('/api/shops/:shopId/restaurant/floors', (request,reply)=>guarded(reply, async()=>{
    const {shopId}=restaurantShopParams.parse((request as any).params);
    await requireRestaurantMember(request, shopId, false);
    return listFloorsWithTables(shopId);
  }));
  const mutation = {config:{rateLimit:{max:30,timeWindow:'1 minute'}}} as const;
  app.post('/api/shops/:shopId/restaurant/floors', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId}=restaurantShopParams.parse((request as any).params);
    const member=await requireRestaurantMember(request, shopId, true);
    const input=floorCreateSchema.parse((request as any).body);
    return createFloor({id:member.id, shopId, role:member.role, active:true}, input);
  }));
  app.patch('/api/shops/:shopId/restaurant/floors/:floorId', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId,floorId}=restaurantFloorParams.parse((request as any).params);
    const member=await requireRestaurantMember(request, shopId, true);
    const input=floorUpdateSchema.parse((request as any).body);
    return updateFloor({id:member.id, shopId, role:member.role, active:true}, floorId, input);
  }));
  app.post('/api/shops/:shopId/restaurant/floors/:floorId/tables', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId,floorId}=restaurantFloorParams.parse((request as any).params);
    const member=await requireRestaurantMember(request, shopId, true);
    const input=tableCreateSchema.parse((request as any).body);
    return createTable({id:member.id, shopId, role:member.role, active:true}, floorId, input);
  }));
  app.patch('/api/shops/:shopId/restaurant/tables/:tableId', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId,tableId}=restaurantTableParams.parse((request as any).params);
    const member=await requireRestaurantMember(request, shopId, true);
    const input=tableUpdateSchema.parse((request as any).body);
    return updateTable({id:member.id, shopId, role:member.role, active:true}, tableId, input);
  }));
}
