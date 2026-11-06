import type {FastifyInstance,FastifyRequest} from 'fastify';
import {actorFromRequest,shopActor,activeSubscription} from '../auth.js';
import {StockError} from '../stock.js';
import {
  stockAlertParams,stockAlertProductParams,stockAlertPageQuery,stockThresholdInput,
  stockDamageInput,stockDamageKey
} from './stock-alert-schema.js';
import {listStockAlerts,listStockAlertSettings,updateStockThreshold,recordStockDamage} from './stock-alert-service.js';

async function ownerForAlerts(request:FastifyRequest,shopId:string,mutation=false){
  const session=await actorFromRequest(request);
  if(!session)throw new StockError('NOT_AUTHENTICATED','লগইন করুন',401);
  const member=await shopActor(request,shopId);
  if(!member||member.role!=='OWNER')
    throw new StockError('FORBIDDEN','শুধু দোকানের মালিক এই তথ্য দেখতে পারবেন',403);
  if(mutation&&!activeSubscription(member))
    throw new StockError('SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে',403);
  return member;
}

/** Agent 00: call registerRetailStockAlertsRoutes(app) before app.ready()/listen(). */
export function registerRetailStockAlertsRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/stock-alerts',async request=>{
    const {shopId}=stockAlertParams.parse(request.params);
    await ownerForAlerts(request,shopId);
    return listStockAlerts(shopId,stockAlertPageQuery.parse(request.query));
  });
  app.get('/api/shops/:shopId/stock-alert-settings',async request=>{
    const {shopId}=stockAlertParams.parse(request.params);
    await ownerForAlerts(request,shopId);
    return listStockAlertSettings(shopId,stockAlertPageQuery.parse(request.query));
  });
  app.patch('/api/shops/:shopId/products/:productId/stock-alert',async request=>{
    const {shopId,productId}=stockAlertProductParams.parse(request.params);
    const owner=await ownerForAlerts(request,shopId,true);
    const body=stockThresholdInput.parse(request.body);
    return {ok:true,product:await updateStockThreshold(shopId,productId,owner.id,body)};
  });
  app.post('/api/shops/:shopId/products/:productId/damage',async request=>{
    const {shopId,productId}=stockAlertProductParams.parse(request.params);
    const owner=await ownerForAlerts(request,shopId,true);
    const body=stockDamageInput.parse(request.body);
    const key=request.headers['idempotency-key'];
    if(typeof key!=='string'||!stockDamageKey.test(key))
      throw new StockError('IDEMPOTENCY_REQUIRED','স্টক ক্ষতি নথিভুক্ত করতে নিরাপদ অনুরোধ আইডি দিন',422);
    return recordStockDamage(shopId,productId,owner.id,body,key);
  });
}
