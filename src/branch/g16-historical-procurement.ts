import {g16Fail,type G16Tx} from './g16-common.js';
import type {ClosedEvent} from './g16-historical-closed-reservation.js';

type Source={source_kind:'GRN'|'RETURN';source_id:string;receipt_line_id:string;movement_id:string;
  product_id:string;location_id:string;actor_user_id:string;delta:string;valid:boolean};
const reject=()=>g16Fail('G16_OPENING_HISTORICAL_PROCUREMENT_HOLD');

/** Certify only existing location-bound ordinary PCS procurement stock history.
 * Legacy pre-opening receipts are not inferred into warehouse custody. */
export function proveHistoricalProcurement(sources:Source[],events:ClosedEvent[]){
  const expected=new Map<string,Source>(),movementIds=new Set<string>();
  const receipts=new Map<string,Source>(),returned=new Map<string,bigint>();
  for(const s of sources){
    const key=s.source_kind+':'+s.source_id;
    if(!s.valid||!s.source_id||!s.receipt_line_id||!s.movement_id||!s.location_id||
       !/^-?[1-9][0-9]*$/.test(s.delta)||expected.has(key)||movementIds.has(s.movement_id))return reject();
    const q=BigInt(s.delta);
    if(q>1000000000n||q< -1000000000n)return reject();
    if(s.source_kind==='GRN'){
      if(q<=0n||s.source_id!==s.receipt_line_id||receipts.has(s.receipt_line_id))return reject();
      receipts.set(s.receipt_line_id,s);
    }else if(s.source_kind==='RETURN'){
      if(q>=0n)return reject();
      returned.set(s.receipt_line_id,(returned.get(s.receipt_line_id)??0n)-q);
    }else return reject();
    expected.set(key,s);movementIds.add(s.movement_id);
  }
  for(const s of sources)if(s.source_kind==='RETURN'){
    const grn=receipts.get(s.receipt_line_id);
    if(!grn||grn.product_id!==s.product_id||grn.location_id!==s.location_id||
       returned.get(s.receipt_line_id)!>BigInt(grn.delta))return reject();
  }
  const used=new Set<string>(),consumed=new Set<string>();
  for(const e of events){
    const key=e.source_kind+':'+e.source_id,s=expected.get(key);
    if(consumed.has(key))return reject();
    if(!s)continue;
    if(used.has(e.id)||e.product_id!==s.product_id||e.location_id!==s.location_id||
       e.actor_user_id!==s.actor_user_id||e.delta_physical_base!==s.delta||e.delta_reserved_base!=='0')return reject();
    expected.delete(key);consumed.add(key);used.add(e.id);
  }
  if(expected.size)return reject();
  return used;
}

export async function historicalProcurementProofTx(tx:G16Tx,shop:string,events:ClosedEvent[]){
  const ready=(await tx.query<{ready:boolean}>(`SELECT
      has_column_privilege(current_user,'public.purchase_receipts','received_by','SELECT')
      AND has_column_privilege(current_user,'public.purchase_receipt_lines','received_base_units','SELECT')
      AND has_column_privilege(current_user,'public.purchase_order_lines','sale_unit_code','SELECT')
      AND has_column_privilege(current_user,'public.purchase_orders','confirmed_at','SELECT')
      AND has_column_privilege(current_user,'public.purchase_supplier_returns','returned_base_units','SELECT') AS ready`)).rows[0]?.ready;
  if(!ready)return null;
  const sources=(await tx.query<Source>(`SELECT 'GRN'::text AS source_kind,rl.id AS source_id,rl.id AS receipt_line_id,
      m.id AS movement_id,m.product_id,m.location_id,m.actor_user_id,m.delta_pieces::text AS delta,
      COALESCE(rl.product_id=m.product_id AND p.product_id=m.product_id
        AND p.purchase_order_id=rl.order_id AND h.confirmed_at IS NOT NULL AND p.sale_unit_code='PCS'
        AND r.order_id=rl.order_id AND r.received_by=m.actor_user_id
        AND rl.received_base_units=m.delta_pieces AND rl.stock_before=m.before_pieces AND rl.stock_after=m.after_pieces
        AND m.before_pieces+m.delta_pieces=m.after_pieces AND loc.kind IN('SALEABLE','WAREHOUSE'),false) AS valid
    FROM stock_movements m
    LEFT JOIN purchase_receipt_lines rl ON rl.shop_id=m.shop_id AND rl.id=m.purchase_receipt_line_id
    LEFT JOIN purchase_receipts r ON r.shop_id=rl.shop_id AND r.id=rl.receipt_id
    LEFT JOIN purchase_order_lines p ON p.shop_id=rl.shop_id AND p.id=rl.purchase_order_line_id
    LEFT JOIN purchase_orders h ON h.shop_id=rl.shop_id AND h.id=rl.order_id
    LEFT JOIN inventory_locations loc ON loc.shop_id=m.shop_id AND loc.id=m.location_id
    WHERE m.shop_id=$1 AND m.kind='PURCHASE' AND m.location_id IS NOT NULL
    UNION ALL
    SELECT 'RETURN',r.id,r.purchase_receipt_line_id,m.id,m.product_id,m.location_id,m.actor_user_id,m.delta_pieces::text,
      COALESCE(r.product_id=m.product_id AND rl.product_id=m.product_id AND rl.receipt_id=r.receipt_id
        AND r.recorded_by=m.actor_user_id AND -r.returned_base_units=m.delta_pieces
        AND m.before_pieces=r.stock_before AND m.after_pieces=r.stock_after
        AND m.before_pieces+m.delta_pieces=m.after_pieces
        AND loc.kind IN('SALEABLE','WAREHOUSE'),false)
    FROM stock_movements m
    LEFT JOIN purchase_supplier_returns r ON r.shop_id=m.shop_id AND r.id=m.purchase_supplier_return_id
    LEFT JOIN purchase_receipt_lines rl ON rl.shop_id=r.shop_id AND rl.id=r.purchase_receipt_line_id
    LEFT JOIN inventory_locations loc ON loc.shop_id=m.shop_id AND loc.id=m.location_id
    WHERE m.shop_id=$1 AND m.kind='SUPPLIER_RETURN' AND m.location_id IS NOT NULL
    ORDER BY source_kind,source_id LIMIT 25001`,[shop])).rows;
  if(sources.length>25000)return reject();
  // For each location-bound GRN, all original supplier-return records must
  // be represented by exact original location-bound movements, not just totals.
  const originalReturns=(await tx.query<{id:string}>(`SELECT r.id FROM purchase_supplier_returns r
    WHERE r.shop_id=$1 AND r.purchase_receipt_line_id=ANY($2::uuid[])
    ORDER BY r.id LIMIT 25001`,[shop,sources.filter(s=>s.source_kind==='GRN').map(s=>s.receipt_line_id)])).rows;
  const returnedIds=new Set(sources.filter(s=>s.source_kind==='RETURN').map(s=>s.source_id));
  if(originalReturns.length!==returnedIds.size||originalReturns.some(r=>!returnedIds.has(r.id)))return reject();
  const used=proveHistoricalProcurement(sources,events);
  return {used,evidence:{sources,originalReturns}};
}
