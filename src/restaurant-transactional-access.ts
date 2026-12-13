/** Guard a Restaurant mutation inside the same scopedTx that writes its rows.
 * SQL324 locks the existing SQL301 owner-setting advisory key in SHARE mode
 * until COMMIT. No new financial writer or untrusted client activation path.
 */
import type {PoolClient} from 'pg';
import {HttpError} from './http-error.js';

export interface RestaurantTxActor {id:string;shopId:string;sessionHash:string}
export async function requireRestaurantTransactionalActivation(
  tx:PoolClient,actor:RestaurantTxActor,ownerOnly:boolean
):Promise<void>{
  if(!/^[a-f0-9]{64}$/.test(actor.sessionHash))
    throw new HttpError(403,'RESTAURANT_TX_ACTOR_INVALID','Restaurant সেশনটি অবৈধ');
  try{
    const r=await tx.query<{allowed:boolean}>(
      'SELECT public.restaurant_scaffold_write_allowed_locked($1::uuid,$2::text,$3::uuid,$4::boolean) AS allowed',
      [actor.id,actor.sessionHash,actor.shopId,ownerOnly]
    );
    if(r.rows.length!==1||r.rows[0]?.allowed!==true)
      throw new HttpError(409,'RESTAURANT_SHOP_NOT_ENABLED','দোকানের Restaurant সেটিং বন্ধ রয়েছে');
  }catch(e){
    const code=(e as {code?:string})?.code;
    if(code==='42501')throw new HttpError(403,'RESTAURANT_TX_ACCESS_DENIED','Restaurant অনুমতি পরিবর্তিত হয়েছে');
    if(code==='55P03'||code==='57014')throw new HttpError(503,'RESTAURANT_TX_LOCK_RETRY','Restaurant অনুমতি যাচাইয়ের সময়সীমা শেষ হয়েছে, আবার চেষ্টা করুন');
    throw e;
  }
}
