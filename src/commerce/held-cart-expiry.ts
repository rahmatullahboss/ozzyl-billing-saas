/**
 * G12 bounded PII retention. Caller supplies the EXISTING authenticated
 * scopedTx(shopId) transaction with a verified transaction-local bearer.
 * This is a non-financial data purge, never a checkout, payment or refund.
 * No timer or scheduler is enabled by importing this module.
 */
import type {PoolClient} from 'pg';
import {z} from 'zod';

export async function purgeExpiredHeldCartsForShop(
  tx:Pick<PoolClient,'query'>,shopId:string,maxRows:number
):Promise<{deleted:number}>{
  if(!z.uuid().safeParse(shopId).success)
    throw Error('G12_PURGE_SHOP_INVALID');
  if(!Number.isSafeInteger(maxRows)||maxRows<1||maxRows>100)
    throw Error('G12_PURGE_LIMIT_INVALID');
  // FORCED PostgreSQL RLS remains the authorization authority. No owner
  // bypass, arbitrary actor GUC, or independent pool may be used here.
  const removed=await tx.query<{id:string}>(`
    WITH expired AS (
      SELECT shop_id,id FROM commerce_held_carts
      WHERE shop_id=$1 AND expires_at<=clock_timestamp()
      ORDER BY expires_at,id
      LIMIT $2
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM commerce_held_carts AS cart
    USING expired AS victim
    WHERE cart.shop_id=victim.shop_id AND cart.id=victim.id
      AND cart.shop_id=$1 AND cart.expires_at<=clock_timestamp()
    RETURNING cart.id
  `,[shopId,maxRows]);
  return {deleted:removed.rowCount??removed.rows.length};
}
