/** REST09D: privileged, tenant-scoped Owner finance activation controls.
 * Existing SQL345/348 remain the sole source of posting authority.
 * No ordinary app or browser role has direct DML to those tables.
 */
import type {PoolClient} from 'pg';
import {HttpError} from './http-error.js';
import {restaurantPreparedWriterEnabled} from './restaurant-preparation-repository.js';
import {restaurantPreparedBillingEnabled} from './restaurant-prepared-billing-proof.js';
import {restaurantPreparedRefundEnabled} from './restaurant-prepared-recorded-refund.js';
import type {RestaurantFinanceActivationState} from './restaurant-finance-activation-schema.js';

type Identity={shopId:string;actorId:string;sessionHash:string;rawBearer:string};
type Row={version:string;prepared_enabled:boolean;refund_enabled:boolean;
 restaurant_enabled:boolean;g16_active:boolean;exact_replay?:boolean};
export const platformFinanceActivation=()=>({
 platformPreparedAvailable:restaurantPreparedWriterEnabled()&&restaurantPreparedBillingEnabled(),
 platformRefundAvailable:restaurantPreparedRefundEnabled()
});
function toState(row:Row):RestaurantFinanceActivationState{
 const version=Number(row.version);
 if(!Number.isSafeInteger(version)||version<0||
  [row.prepared_enabled,row.refund_enabled,row.restaurant_enabled,row.g16_active].some(x=>typeof x!=='boolean'))
  throw new HttpError(409,'RESTAURANT_FINANCE_STATE_UNTRUSTED','Owner Activation State যাচাই হয়নি');
 return {version,preparedEnabled:row.prepared_enabled,refundEnabled:row.refund_enabled,
  restaurantEnabled:row.restaurant_enabled,g16Active:row.g16_active,
  ...platformFinanceActivation()};
}
export async function readRestaurantFinanceActivation(tx:PoolClient,auth:Identity){
 const rows=await tx.query<Row>(
  'SELECT version::text,prepared_enabled,refund_enabled,restaurant_enabled,g16_active FROM public.restaurant_finance_activation_read($1::uuid,$2::text,$3::uuid,$4::text)',
  [auth.actorId,auth.sessionHash,auth.shopId,auth.rawBearer]);
 if(rows.rows.length!==1)throw new HttpError(409,'RESTAURANT_FINANCE_STATE_MISSING','Owner Activation State অনুপস্থিত');
 return toState(rows.rows[0]);
}
export async function publishRestaurantFinanceActivation(tx:PoolClient,auth:Identity,input:{
 requestKey:string;expectedVersion:number;kind:'PREPARED'|'REFUND';enabled:boolean
}){
 const active=platformFinanceActivation();
 if(input.enabled && (input.kind==='PREPARED'
   ?!active.platformPreparedAvailable:!active.platformRefundAvailable))
  throw new HttpError(503,'RESTAURANT_FINANCE_PLATFORM_DISABLED','Server-side financial feature এখনো চালু নয়');
 const rows=await tx.query<Row>(
  'SELECT version::text,prepared_enabled,refund_enabled,exact_replay FROM public.restaurant_finance_activation_publish($1::uuid,$2::text,$3::uuid,$4::text,$5::text,$6::bigint,$7::text,$8::boolean)',
  [auth.actorId,auth.sessionHash,auth.shopId,auth.rawBearer,input.requestKey,
   input.expectedVersion,input.kind,input.enabled]);
 if(rows.rows.length!==1)throw new HttpError(409,'RESTAURANT_FINANCE_RECEIPT_MISSING','Owner Activation Receipt অনুপস্থিত');
 const row=rows.rows[0];
 const version=Number(row.version);
 if(!Number.isSafeInteger(version)||version<0||
  typeof row.prepared_enabled!=='boolean'||typeof row.refund_enabled!=='boolean'||
  typeof row.exact_replay!=='boolean')
  throw new HttpError(409,'RESTAURANT_FINANCE_RECEIPT_UNVERIFIED','Owner Activation Receipt যাচাই হয়নি');
 return {version,preparedEnabled:row.prepared_enabled,
  refundEnabled:row.refund_enabled,exactReplay:row.exact_replay};
}
