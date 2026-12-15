import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {HttpError} from './http-error.js';
import {restaurantFinanceActivationParams,restaurantFinanceActivationPublish}
 from './restaurant-finance-activation-schema.js';
import {readRestaurantFinanceActivation,publishRestaurantFinanceActivation}
 from './restaurant-finance-activation-repository.js';
type Actor={id:string;shopId:string;role:string;active?:boolean};
type Deps<T extends Actor>={
 requireShop:(request:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<T>;
 requireActive:(actor:T)=>void;
 sessionTokenHash:(cookie:string)=>string;
 cookieName:string;
 authControlClient:()=>Promise<PoolClient&{release:()=>void}>;
};
function routeError(error:unknown):never{
 const code=(error as {code?:string})?.code;
 if(code==='42501')throw new HttpError(403,'RESTAURANT_FINANCE_OWNER_REQUIRED','শুধু যাচাইকৃত Shop Owner এই কাজ করতে পারবেন');
 if(code==='23505'||code==='40001')throw new HttpError(409,'RESTAURANT_FINANCE_VERSION_CONFLICT','একই Request বা Settings পরিবর্তিত হয়েছে');
 if(code==='23514')throw new HttpError(409,'RESTAURANT_FINANCE_NOT_READY','Restaurant, G16 বা Financial Authority প্রস্তুত নয়');
 if(code==='22023')throw new HttpError(422,'RESTAURANT_FINANCE_INVALID_INPUT','Owner Activation Request অবৈধ');
 throw error;
}
export function registerRestaurantFinanceActivationRoutes<T extends Actor>(app:FastifyInstance,deps:Deps<T>){
 const url='/api/shops/:shopId/restaurant-finance-activation';
 app.get(url,{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {shopId}=restaurantFinanceActivationParams.parse((request as any).params);
  const actor=await deps.requireShop(request,shopId,true);
  deps.requireActive(actor);
  const bearer=request.cookies?.[deps.cookieName];
  if(!bearer)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const client=await deps.authControlClient();
  try{return reply.header('cache-control','private, no-store').send(
    await readRestaurantFinanceActivation(client,{
     shopId,actorId:actor.id,sessionHash:deps.sessionTokenHash(bearer),rawBearer:bearer
    }));}
  catch(error){routeError(error)}finally{client.release()}
 });
 app.post(url,{config:{rateLimit:{max:16,timeWindow:'1 hour'}}},async(request,reply)=>{
  const {shopId}=restaurantFinanceActivationParams.parse((request as any).params);
  const actor=await deps.requireShop(request,shopId,true);
  deps.requireActive(actor);
  const bearer=request.cookies?.[deps.cookieName];
  if(!bearer)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const input=restaurantFinanceActivationPublish.parse((request as any).body);
  const client=await deps.authControlClient();
  try{return reply.header('cache-control','private, no-store').send(
    await publishRestaurantFinanceActivation(client,{
     shopId,actorId:actor.id,sessionHash:deps.sessionTokenHash(bearer),rawBearer:bearer
    },input));}
  catch(error){routeError(error)}finally{client.release()}
 });
}
