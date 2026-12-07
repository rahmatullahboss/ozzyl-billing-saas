/** G07/G08 Owner preference, separate from restricted deployment/pilot gates.
 * Never edits stock, migration 101, or the canonical Commerce capabilities.
 */
import type {PoolClient} from 'pg';
import type {FastifyInstance} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor,activeSubscription} from '../auth.js';
import {scopedTx,scopedCommerceCapabilityTx} from '../db.js';
import {config} from '../config.js';
import {HttpError} from '../http-error.js';
import {inventoryPilotShopEnabled,inventorySystemWide,type InventoryPilotModule}
  from '../../shared/inventory-pilot-policy.js';

type Tx=Pick<PoolClient,'query'>;
const moduleSchema=z.enum(['G07','G08']);
const params=z.strictObject({shopId:z.string().uuid()});
const changeParams=params.extend({module:moduleSchema});
const input=z.strictObject({
  enabled:z.boolean(),
  expectedVersion:z.number().int().min(0).max(1000000000),
  reason:z.string().trim().min(8).max(300)
});
const pilotName:Record<InventoryPilotModule,string>={
  G07:'Stock Count',G08:'Size / Color Variants'
};
async function ready(tx:Tx):Promise<boolean>{
  const r=await tx.query<{ready:boolean}>(`SELECT
    to_regclass('public.inventory_shop_module_preferences') IS NOT NULL AND
    to_regclass('public.inventory_shop_module_events') IS NOT NULL AND
    to_regclass('public.inventory_shop_module_commands') IS NOT NULL AND
    to_regprocedure('public.inventory_shop_module_active(uuid,text,boolean)') IS NOT NULL
    AS ready`);
  return r.rows[0]?.ready===true;
}
export async function inventoryOwnerEnabled(
  tx:Tx,shopId:string,module:InventoryPilotModule,lock=false
):Promise<boolean>{
  if(!await ready(tx))return false;
  if(inventorySystemWide(process.env)){
    // Default-on has no preference row to lock. Serialize writes with the
    // existing Settings command's shop-row lock before reading the override.
    // FOR UPDATE also matches the existing variant writer's shop lock, avoiding
    // a SHARE-to-UPDATE upgrade race. No implicit preference/audit row is written.
    if(lock){
      const guard=await tx.query('SELECT id FROM shops WHERE id=$1 AND id=NULLIF(current_setting(\'app.shop_id\',true),\'\')::uuid FOR UPDATE',[shopId]);
      if(!guard.rowCount)return false;
    }
    const state=await tx.query<{enabled:boolean}>(`SELECT COALESCE((SELECT enabled FROM inventory_shop_module_preferences
      WHERE shop_id=s.id AND module=$2),true) AS enabled FROM shops s
      WHERE s.id=$1 AND s.id=NULLIF(current_setting('app.shop_id',true),'')::uuid`,[shopId,module]);
    return state.rows[0]?.enabled===true;
  }
  const r=await tx.query<{enabled:boolean}>(
    'SELECT inventory_shop_module_active($1,$2,$3) AS enabled',
    [shopId,module,lock]);
  return r.rows[0]?.enabled===true;
}
export async function requireInventoryOwnerEnabled(
  tx:Tx,shopId:string,module:InventoryPilotModule,lock=false
):Promise<void>{
  if(!await inventoryOwnerEnabled(tx,shopId,module,lock))
    throw new HttpError(404,'INVENTORY_OWNER_NOT_OPTED_IN',
      'এই দোকানের মালিক ফিচারটি এখনো চালু করেননি');
}
export async function requireInventoryOwnerEnabledScoped(
  shopId:string,module:InventoryPilotModule
):Promise<void>{
  return scopedTx(shopId,tx=>requireInventoryOwnerEnabled(tx,shopId,module),
    {readOnly:true});
}
async function requireOwner(request:Parameters<typeof shopActor>[0],shopId:string,write=false){
  if(!await actorFromRequest(request))
    throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const actor=await shopActor(request,shopId);
  if(!actor||actor.role!=='OWNER')
    throw new HttpError(403,'INVENTORY_OWNER_REQUIRED','শুধু দোকানের মালিক');
  if(write&&!activeSubscription(actor))
    throw new HttpError(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ');
  return actor;
}
function errorToHttp(e:unknown):never{
  if(e instanceof ZodError)throw new HttpError(422,'INVENTORY_OWNER_INVALID_REQUEST','অবৈধ তথ্য');
  const code=(e as {code?:string}).code;
  const message=(e as Error).message??'';
  if(code==='COMMERCE_CAPABILITY_EXECUTOR_UNAVAILABLE')
    throw new HttpError(503,'INVENTORY_OWNER_WRITER_UNAVAILABLE','নিরাপদ Settings writer সংযুক্ত নয়');
  if(code==='40001'||message.includes('INVENTORY_OWNER_STALE_VERSION'))
    throw new HttpError(409,'INVENTORY_OWNER_STALE_VERSION','সেটিংসের সংস্করণ বদলেছে');
  if(code==='23505'||message.includes('INVENTORY_OWNER_IDEMPOTENCY_CONFLICT'))
    throw new HttpError(409,'INVENTORY_OWNER_IDEMPOTENCY_CONFLICT','একই অনুরোধে ভিন্ন তথ্য');
  if(code==='42501')
    throw new HttpError(403,'INVENTORY_OWNER_DENIED','পরিবর্তনের অনুমতি নেই');
  throw e;
}
export function registerInventoryOwnerSettingsRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/inventory/pilot-modules/settings',async(req,reply)=>{
    const {shopId}=params.parse(req.params);
    await requireOwner(req,shopId);
    reply.header('cache-control','private, no-store');
    const state=await scopedTx(shopId,async tx=>{
      const schemaReady=await ready(tx);
      const rows=schemaReady?(await tx.query<{
        module:InventoryPilotModule;enabled:boolean;version:string
      }>('SELECT module,enabled,version::text FROM inventory_shop_module_preferences WHERE shop_id=$1',
        [shopId])).rows:[];
      const byName=new Map(rows.map(row=>[row.module,row]));
      return {schemaReady,writerConfigured:!!config.commerceCapabilityDatabaseUrl,
        modules:(['G07','G08'] as const).map(id=>{
        const row=byName.get(id);
        const operatorEligible=inventoryPilotShopEnabled(id,shopId,process.env);
        const enabled=row?.enabled??inventorySystemWide(process.env);
        return {id,name:pilotName[id],enabled,
          version:row?Number(row.version):0,
          operatorEligible,available:schemaReady&&operatorEligible&&enabled};
      })};
    },{readOnly:true});
    return state;
  });
  app.get('/api/shops/:shopId/inventory/pilot-modules/settings/history',async(req,reply)=>{
    const {shopId}=params.parse(req.params);
    await requireOwner(req,shopId);
    reply.header('cache-control','private, no-store');
    return scopedTx(shopId,async tx=>{
      if(!await ready(tx))return {events:[]};
      const rows=await tx.query(`SELECT module,enabled,version::text,reason,recorded_at
        FROM inventory_shop_module_events WHERE shop_id=$1
        ORDER BY recorded_at DESC,id DESC LIMIT 100`,[shopId]);
      return {events:rows.rows};
    },{readOnly:true});
  });
  app.put('/api/shops/:shopId/inventory/pilot-modules/settings/:module',async(req,reply)=>{
    try{
      const {shopId,module}=changeParams.parse(req.params);
      const actor=await requireOwner(req,shopId,true);
      const body=input.parse(req.body);
      if(body.enabled&&!inventoryPilotShopEnabled(module,shopId,process.env))
        throw new HttpError(409,'INVENTORY_OPERATOR_PILOT_NOT_APPROVED',
          'এই দোকানের pilot deployment অনুমোদিত নয়');
      const key=req.headers['idempotency-key'];
      if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
        throw new HttpError(422,'IDEMPOTENCY_REQUIRED','অনুরোধ ID নেই');
      const installed=await scopedTx(shopId,ready,{readOnly:true});
      if(!installed)throw new HttpError(503,'INVENTORY_OWNER_SCHEMA_NOT_READY',
        'নিরাপদ Settings schema এখনো প্রস্তুত নয়');
      const result=await scopedCommerceCapabilityTx(shopId,async tx=>{
        const r=await tx.query<{result:object}>(`SELECT
          inventory_set_shop_module($1,$2,$3,$4,$5,$6,$7) AS result`,
          [shopId,actor.id,module,body.enabled,body.expectedVersion,key,body.reason]);
        return r.rows[0].result;
      });
      reply.header('cache-control','private, no-store');
      return result;
    }catch(e){return errorToHttp(e);}
  });
}
