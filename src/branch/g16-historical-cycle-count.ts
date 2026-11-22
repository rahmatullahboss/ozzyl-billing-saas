import {g16Fail,type G16Tx} from './g16-common.js';
import type {ClosedEvent} from './g16-historical-closed-reservation.js';
type Count={id:string;product_id:string;location_id:string;resolved_by:string;stock_movement_id:string;
  quantity:string;local_before:string;local_after:string;reserved:string;valid:boolean};
type CountEffect=ClosedEvent&{before_physical_base:string;after_physical_base:string;before_reserved_base:string;after_reserved_base:string};
const reject=()=>g16Fail('G16_OPENING_HISTORICAL_COUNT_HOLD');
export function proveHistoricalCounts(counts:Count[],events:CountEffect[]){
  const originals=new Map<string,Count>(),movementIds=new Set<string>(),used=new Set<string>(),consumed=new Set<string>();
  for(const c of counts){
    if(!c.valid||originals.has(c.id)||!c.stock_movement_id||movementIds.has(c.stock_movement_id)||
      !/^-?[1-9][0-9]*$/.test(c.quantity)||BigInt(c.local_after)-BigInt(c.local_before)!==BigInt(c.quantity)||
      BigInt(c.reserved)>BigInt(c.local_before)||BigInt(c.reserved)>BigInt(c.local_after))return reject();
    originals.set(c.id,c);movementIds.add(c.stock_movement_id);
  }
  for(const e of events){
    const c=originals.get(e.source_id);
    if(!c)continue;
    if(consumed.has(c.id)||used.has(e.id)||e.source_kind!=='ADJUST'||e.product_id!==c.product_id||
      e.location_id!==c.location_id||e.actor_user_id!==c.resolved_by||e.delta_physical_base!==c.quantity||
      e.delta_reserved_base!=='0'||e.before_physical_base!==c.local_before||e.after_physical_base!==c.local_after||
      e.before_reserved_base!==c.reserved||e.after_reserved_base!==c.reserved)return reject();
    consumed.add(c.id);used.add(e.id);
  }
  if(consumed.size!==originals.size)return reject();
  return used;
}
export async function historicalCountProofTx(tx:G16Tx,shop:string,epoch:number,events:CountEffect[]){
  const ready=(await tx.query<{ready:boolean}>(`SELECT
    EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.inventory_cycle_counts'::regclass AND attname='location_id' AND NOT attisdropped)
    AND COALESCE(has_column_privilege(current_user,'public.inventory_cycle_counts','counted_by','SELECT'),false) AS ready`)).rows[0]?.ready;
  if(!ready)return null;
  const counts=(await tx.query<Count>(`SELECT c.id,c.product_id,c.location_id,c.resolved_by,c.stock_movement_id,
    c.variance_base_units::text AS quantity,c.location_observed_base::text AS local_before,
    c.location_counted_base::text AS local_after,c.location_reserved_base::text AS reserved,
    COALESCE(c.unit_code='PCS' AND c.authority_epoch<$2 AND c.authority_epoch>0
      AND c.resolved_at>=c.created_at AND c.counted_by IS NOT NULL AND length(btrim(c.reason))>=5
      AND c.counted_base_units-c.observed_base_units=c.variance_base_units
      AND c.counted_base_units>=c.observed_reserved_base_units AND l.kind IN('SALEABLE','WAREHOUSE')
      AND m.kind='CORRECTION' AND m.product_id=c.product_id AND m.location_id=c.location_id
      AND m.actor_user_id=c.resolved_by AND m.delta_pieces=c.variance_base_units
      AND m.before_pieces=c.observed_base_units AND m.after_pieces=c.counted_base_units
      AND m.reason=left('Cycle Count '||c.id||': '||c.reason,300),false) AS valid
    FROM inventory_cycle_counts c
    LEFT JOIN stock_movements m ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id
    LEFT JOIN inventory_locations l ON l.shop_id=c.shop_id AND l.id=c.location_id
    WHERE c.shop_id=$1 AND c.location_id IS NOT NULL AND c.status='APPROVED' AND c.variance_base_units<>0
    ORDER BY c.id LIMIT 25001`,[shop,epoch])).rows;
  if(counts.length>25000)return reject();
  const used=proveHistoricalCounts(counts,events);
  return {used,evidence:counts};
}
