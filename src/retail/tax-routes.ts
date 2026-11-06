import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {calculateLines} from '../money.js';
import {calculateBillDiscount} from '../bill-discount.js';
import {TaxPolicyInput,TaxPreviewInput} from './tax-schema.js';
import {TaxError,readTaxPolicy,updateTaxPolicy,quoteTax,taxQaActivationAvailable} from './tax-service.js';

const params=z.object({shopId:z.string().uuid()});
async function taxActor(request:FastifyRequest,shopId:string,ownerOnly=false):Promise<ShopActor>{
  const actor=await actorFromRequest(request);
  if(!actor)throw new TaxError(401,'NOT_AUTHENTICATED','Log in to continue');
  const member=await shopActor(request,shopId);
  if(!member||(ownerOnly&&member.role!=='OWNER'))throw new TaxError(403,'FORBIDDEN','Insufficient shop permission');
  if(!activeSubscription(member))throw new TaxError(403,'SUBSCRIPTION_EXPIRED','Shop subscription expired');
  return member;
}
function errorReply(error:unknown):never{
  if(error instanceof TaxError)throw Object.assign(error,{statusCode:error.statusCode});
  throw error;
}
/** Call once from buildApp(), after auth hooks and the existing CSRF guard are in place. */
export async function registerTaxRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/tax-policy',async request=>{
    const {shopId}=params.parse(request.params);
    await taxActor(request,shopId,true);
    const policy=await scopedTx(shopId,tx=>readTaxPolicy(tx,shopId));
    return {enabled:policy.enabled&&taxQaActivationAvailable(),configuredEnabled:policy.enabled,
      rateBps:policy.rateBps,policyVersion:policy.version,
      activationAvailable:taxQaActivationAvailable(),calculationMode:'EXCLUSIVE' as const};
  });
  app.put('/api/shops/:shopId/tax-policy',async request=>{
    const {shopId}=params.parse(request.params);
    const actor=await taxActor(request,shopId,true);
    const input=TaxPolicyInput.parse(request.body);
    try{
      const policy=await scopedTx(shopId,tx=>updateTaxPolicy(tx,shopId,actor.id,input));
      return {ok:true,enabled:policy.enabled&&taxQaActivationAvailable(),configuredEnabled:policy.enabled,
        rateBps:policy.rateBps,policyVersion:policy.version,
        activationAvailable:taxQaActivationAvailable(),calculationMode:'EXCLUSIVE' as const};
    }catch(error){errorReply(error);}
  });
  app.post('/api/shops/:shopId/tax/preview',async request=>{
    const {shopId}=params.parse(request.params);
    await taxActor(request,shopId);
    const body=TaxPreviewInput.parse(request.body);
    const subtotal=calculateBillDiscount(calculateLines(body.lines).totalMinor,body.discount).netSubtotalMinor;
    const policy=await scopedTx(shopId,tx=>readTaxPolicy(tx,shopId));
    return quoteTax(subtotal,policy);
  });
}
