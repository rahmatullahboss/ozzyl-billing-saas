/** Mandatory shop-scoped activation gate inside the canonical PostgreSQL
 * transaction that owns the new invoice, serial allocation or optional writer.
 * A global deployment flag is NEVER sufficient permission for any shop.
 *
 * Revoke does not erase or block existing customer receivables/returns:
 * callers must gate NEW opt-in issuances, not settlement/closure of old ones.
 */
import type {PoolClient} from 'pg';
import {
  commerceDeploymentEnabled,type CommerceCapability
} from '../shared/commerce-capability-policy.js';

export class CommerceShopCapabilityError extends Error{
 readonly statusCode=403;
 readonly code='COMMERCE_SHOP_CAPABILITY_NOT_ENABLED';
 constructor(readonly capability:CommerceCapability){
   super('Shop capability not enabled: '+capability);
 }
}
type Tx=Pick<PoolClient,'query'>;
export async function shopCommerceCapabilityEnabled(
  tx:Tx,shopId:string,capability:CommerceCapability):Promise<boolean>{
  if(!commerceDeploymentEnabled(capability,'server',process.env))return false;
  // SMS cannot be activated through owner preferences while the independent
  // provider/sender/recipient-consent issuer is still uncommissioned.
  if(capability==='TRANSACTIONAL_SMS')return false;
  // A rollout with 101 uninstalled must fail closed, not default to ON.
  const ready=await tx.query<{ready:boolean}>(`SELECT
    to_regclass('public.commerce_shop_capabilities') IS NOT NULL AS ready`);
  if(ready.rows[0]?.ready!==true)return false;
  const r=await tx.query<{active:boolean}>(
    'SELECT commerce_shop_capability_active($1,$2) AS active',[shopId,capability]);
  return r.rows[0]?.active===true;
}
export async function requireShopCommerceCapability(
  tx:Tx,shopId:string,capability:CommerceCapability):Promise<void>{
  if(!await shopCommerceCapabilityEnabled(tx,shopId,capability))
    throw new CommerceShopCapabilityError(capability);
}
