import {g16Fail,type G16Tx} from './g16-common.js';
import type {ClosedEvent} from './g16-historical-closed-reservation.js';
type Origin={id:string;product_id:string;location_id:string;destination:string;quantity:string;recorded:string};
type Receipt={id:string;product_id:string;source_location_id:string;destination_location_id:string;action:string;
  quantity_base:string;origin_hold_id:string|null;origin_transfer_event_id:string|null;actor_user_id:string;
  stock_movement_id:string|null;recorded:string;valid:boolean;movement_valid:boolean};
const reject=()=>g16Fail('G16_OPENING_HISTORICAL_QUARANTINE_HOLD');
function quantity(s:string){if(!/^[1-9][0-9]*$/.test(s)||BigInt(s)>1000000000n)return reject();return BigInt(s);}
export function proveHistoricalQuarantine(receipts:Receipt[],events:ClosedEvent[],origins:Origin[]){
  const held=new Map<string,{product:string;shelf:string;destination:string;remaining:bigint;expiry:boolean;recorded:string}>();
  const expected=new Map<string,{receipt:Receipt;delta:string}>();
  const movementIds=new Set<string>(),receiptIds=new Set<string>(),used=new Set<string>();
  for(const o of origins){
    const k='transfer:'+o.id+':'+o.product_id;
    if(held.has(k))return reject();
    held.set(k,{product:o.product_id,shelf:o.location_id,destination:o.destination,remaining:quantity(o.quantity),expiry:false,recorded:o.recorded});
  }
  for(const r of receipts){
    if(!r.valid||receiptIds.has(r.id))return reject();
    receiptIds.add(r.id);
    const q=quantity(r.quantity_base),hold=['HOLD_DAMAGE','HOLD_EXPIRY','HOLD_INSPECTION'].includes(r.action);
    if(hold){
      if(r.origin_hold_id||r.origin_transfer_event_id||r.stock_movement_id||r.source_location_id===r.destination_location_id)return reject();
      held.set('hold:'+r.id,{product:r.product_id,shelf:r.destination_location_id,destination:r.source_location_id,remaining:q,expiry:r.action==='HOLD_EXPIRY',recorded:r.recorded});
    }else{
      if(Boolean(r.origin_hold_id)===Boolean(r.origin_transfer_event_id))return reject();
      const o=held.get(r.origin_hold_id?'hold:'+r.origin_hold_id:'transfer:'+r.origin_transfer_event_id+':'+r.product_id);
      if(!o||o.product!==r.product_id||o.shelf!==r.source_location_id||o.remaining<q||r.recorded<=o.recorded)return reject();
      if(r.action==='RELEASE'){
        if(o.expiry||r.stock_movement_id||r.destination_location_id!==o.destination)return reject();
      }else if(r.action==='DISPOSE'){
        if(r.destination_location_id!==r.source_location_id||!r.stock_movement_id||!r.movement_valid||movementIds.has(r.stock_movement_id))return reject();
        movementIds.add(r.stock_movement_id);
      }else return reject();
      o.remaining-=q;
    }
    expected.set(r.id+':'+r.source_location_id,{receipt:r,delta:String(-q)});
    if(r.action!=='DISPOSE')expected.set(r.id+':'+r.destination_location_id,{receipt:r,delta:String(q)});
  }
  const consumed=new Set<string>();
  for(const e of events){
    if(!receiptIds.has(e.source_id))continue;
    const k=e.source_id+':'+e.location_id,x=expected.get(k);
    if(!x||consumed.has(k)||used.has(e.id)||e.source_kind!=='ADJUST'||e.product_id!==x.receipt.product_id||
      e.actor_user_id!==x.receipt.actor_user_id||e.delta_physical_base!==x.delta||e.delta_reserved_base!=='0')return reject();
    expected.delete(k);consumed.add(k);used.add(e.id);
  }
  if(expected.size)return reject();
  return used;
}
export async function historicalQuarantineProofTx(tx:G16Tx,shop:string,events:ClosedEvent[],origins:Origin[]){
  const ready=(await tx.query<{ready:boolean}>(`SELECT
    to_regclass('public.g16_pcs_quarantine_events') IS NOT NULL
    AND COALESCE(has_column_privilege(current_user,to_regclass('public.cogs_stock_events'),'physical_base','SELECT'),false) AS ready`)).rows[0]?.ready;
  if(!ready)return null;
  const receipts=(await tx.query<Receipt>(`SELECT q.id,q.product_id,q.source_location_id,q.destination_location_id,q.action,q.quantity_base::text,
    q.origin_hold_id,q.origin_transfer_event_id,q.actor_user_id,q.stock_movement_id,
    to_char(q.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS.US') AS recorded,
    COALESCE(s.branch_id IS NOT DISTINCT FROM d.branch_id AND
      CASE WHEN q.action IN('HOLD_DAMAGE','HOLD_EXPIRY','HOLD_INSPECTION') THEN s.kind<>'QUARANTINE' AND d.kind='QUARANTINE'
      WHEN q.action='RELEASE' THEN s.kind='QUARANTINE' AND d.kind<>'QUARANTINE'
      WHEN q.action='DISPOSE' THEN s.kind='QUARANTINE' AND s.id=d.id ELSE false END,false) AS valid,
    COALESCE(m.kind='DAMAGE' AND m.product_id=q.product_id AND m.location_id=q.source_location_id
      AND m.actor_user_id=q.actor_user_id AND m.delta_pieces=-q.quantity_base
      AND m.before_pieces+m.delta_pieces=m.after_pieces AND c.product_id=m.product_id
      AND c.physical_base=m.delta_pieces AND c.on_hand_before=m.before_pieces AND c.on_hand_after=m.after_pieces,false) AS movement_valid
    FROM g16_pcs_quarantine_events q
    JOIN inventory_locations s ON s.shop_id=q.shop_id AND s.id=q.source_location_id
    JOIN inventory_locations d ON d.shop_id=q.shop_id AND d.id=q.destination_location_id
    LEFT JOIN stock_movements m ON m.shop_id=q.shop_id AND m.id=q.stock_movement_id
    LEFT JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id
    WHERE q.shop_id=$1 ORDER BY q.recorded_at,q.id LIMIT 25001`,[shop])).rows;
  if(receipts.length>25000)return reject();
  const used=proveHistoricalQuarantine(receipts,events,origins);
  return {used,evidence:receipts};
}
