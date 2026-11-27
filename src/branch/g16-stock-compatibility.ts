/**
 * P0 fail-closed compatibility boundary for ORIGINAL stock workflows that
 * have not yet been reconciled to an ACTIVE G16 location and financial writer.
 * This is not a substitute inventory engine and does not change LEGACY shops.
 * The canonical stock trigger remains the final SQL enforcement.
 */
import type {PoolClient} from 'pg';
import {HttpError} from '../http-error.js';
import {g16RuntimeEnabled} from './g16-immediate-sale.js';

type OriginalStockOperation='TRACKED_ORDER'|'STOCK_CYCLE_COUNT'|'SUPPLIER_RETURN'|'MANUAL_STOCK_ADJUSTMENT';
const codes:Record<OriginalStockOperation,string>={
  TRACKED_ORDER:'G16_TRACKED_ORDER_LOCATION_WRITER_REQUIRED',
  STOCK_CYCLE_COUNT:'G16_LOCATION_CYCLE_COUNT_REQUIRED',
  SUPPLIER_RETURN:'G16_SUPPLIER_RETURN_LOCATION_WRITER_REQUIRED',
  MANUAL_STOCK_ADJUSTMENT:'G16_MANUAL_STOCK_LOCATION_WRITER_REQUIRED'
};
export async function assertG16OriginalStockFlowSupportedTx(
  tx:Pick<PoolClient,'query'>,shopId:string,operation:OriginalStockOperation
):Promise<void>{
  if(!g16RuntimeEnabled())return;
  const authority=await tx.query<{mode:string}>(
    'SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
  if(authority.rows[0]?.mode==='ACTIVE'){
    throw new HttpError(409,codes[operation],
      'এই দোকানের G16 location-aware canonical writer এখনো সংযুক্ত নয়');
  }
}
