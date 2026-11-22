import {g16Fail,type G16Tx} from './g16-common.js';

export type ClosedEvent={id:string;product_id:string;location_id:string;source_kind:string;source_id:string;delta_physical_base:string;delta_reserved_base:string;actor_user_id:string};
type ClosedLine={id:string;invoice_id:string;product_id:string;location_id:string;required_base:string;delivered_base:string;status:string;cashier_user_id:string;voided_by:string|null;valid:boolean};
type Handover={id:string;invoice_line_id:string;actor_user_id:string;quantity_base:string;movement_id:string|null;valid:boolean};
const reject=()=>g16Fail('G16_OPENING_HISTORICAL_CLOSED_RESERVATION_HOLD');
const integer=(x:string)=>{
  if(!/^\d+$/.test(x))return reject();
  return BigInt(x);
};
export function proveClosedReservations(lines:ClosedLine[],handovers:Handover[],events:ClosedEvent[]){
  const expected=new Map<string,{line:ClosedLine;kind:string;actor:string;physical:bigint;reserved:bigint}>();
  const state=new Map<string,{line:ClosedLine;required:bigint;handed:bigint}>();
  const used=new Set<string>(),movementIds=new Set<string>();
  for(const line of lines){
    if(!line.valid||state.has(line.id))return reject();
    const required=integer(line.required_base);
    if(required<=0n||required>1000000000n)return reject();
    state.set(line.id,{line,required,handed:0n});
    expected.set('RESERVE:'+line.id,{line,kind:'RESERVE',actor:line.cashier_user_id,physical:0n,reserved:required});
    if(line.status==='VOIDED'){
      if(!line.voided_by||integer(line.delivered_base)!==0n)return reject();
      expected.set('RELEASE:'+line.id,{line,kind:'RELEASE',actor:line.voided_by,physical:0n,reserved:-required});
    }else if(line.status!=='POSTED'||integer(line.delivered_base)!==required)return reject();
  }
  for(const h of handovers){
    const s=state.get(h.invoice_line_id),key='HANDOVER:'+h.id;
    if(!h.valid||!h.movement_id||movementIds.has(h.movement_id)||!s||s.line.status!=='POSTED'||expected.has(key))return reject();
    const q=integer(h.quantity_base);
    if(q<=0n||q>s.required)return reject();
    s.handed+=q;movementIds.add(h.movement_id);
    expected.set(key,{line:s.line,kind:'HANDOVER',actor:h.actor_user_id,physical:-q,reserved:-q});
  }
  for(const s of state.values())if(s.handed!==integer(s.line.delivered_base))return reject();
  const consumedKeys=new Set<string>();
  for(const ev of events){
    const key=ev.source_kind+':'+ev.source_id,e=expected.get(key);
    if(consumedKeys.has(key))return reject();
    if(!e)continue;
    if(used.has(ev.id)||ev.product_id!==e.line.product_id||ev.location_id!==e.line.location_id||
      ev.actor_user_id!==e.actor||ev.delta_physical_base!==String(e.physical)||ev.delta_reserved_base!==String(e.reserved))return reject();
    expected.delete(key);used.add(ev.id);consumedKeys.add(key);
  }
  if(expected.size)return reject();
  return used;
}
/** Read only from immutable original owner records. No reconstruction from
 * a closed status alone, and no implicit return/refund certification. */
export async function historicalClosedReservationsTx(tx:G16Tx,shop:string,events:ClosedEvent[],provedReturnedLineIds:string[]=[]){
  const ready=(await tx.query<{ready:boolean}>(`SELECT
    has_column_privilege(current_user,'public.invoice_handover_lines','invoice_line_id','SELECT')
    AND has_column_privilege(current_user,'public.invoice_handovers','handover_branch_id','SELECT')
    AND has_column_privilege(current_user,'public.invoice_order_partial_returns','invoice_id','SELECT')
    AND has_column_privilege(current_user,'public.invoice_order_returns','invoice_id','SELECT')
    AND has_column_privilege(current_user,'public.invoice_payments','invoice_id','SELECT') AS ready`)).rows[0]?.ready;
  if(!ready)return null; // Existing pre-admission behavior remains fail closed on closed sources.
  const lines=(await tx.query<ClosedLine>(`SELECT l.id,l.invoice_id,l.product_id,l.source_location_id AS location_id,
      trunc(l.quantity*COALESCE(l.selling_factor,1))::text AS required_base,
      trunc(l.delivered_quantity*COALESCE(l.selling_factor,1))::text AS delivered_base,
      i.status,i.cashier_user_id,i.voided_by,
      COALESCE(l.product_id IS NOT NULL AND l.unit_code='PCS' AND COALESCE(l.selling_factor,1)=1
       AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
       AND l.quantity=trunc(l.quantity) AND l.delivered_quantity=trunc(l.delivered_quantity)
       AND loc.active AND loc.kind='SALEABLE' AND loc.branch_id IS NOT NULL AND i.issue_branch_id IS NOT NULL
       AND (loc.branch_id=i.issue_branch_id OR (
         to_regprocedure('public.g16_cross_branch_order_admitted()') IS NOT NULL
         AND i.handover_method IN('PICKUP_LATER','SHIP_LATER')
         AND (to_regprocedure('public.g16_all_remote_issue_ready()') IS NOT NULL
           OR EXISTS(SELECT 1 FROM invoice_lines origin_line
              JOIN inventory_locations origin_loc ON origin_loc.shop_id=origin_line.shop_id AND origin_loc.id=origin_line.source_location_id
              WHERE origin_line.shop_id=i.shop_id AND origin_line.invoice_id=i.id
                AND origin_loc.branch_id=i.issue_branch_id AND origin_loc.active AND origin_loc.kind='SALEABLE'))))
       AND NOT EXISTS(SELECT 1 FROM line_location_reservations r WHERE r.shop_id=l.shop_id AND r.invoice_line_id=l.id)
       AND NOT EXISTS(SELECT 1 FROM invoice_order_partial_returns r WHERE r.shop_id=l.shop_id AND r.invoice_id=l.invoice_id)
       AND NOT EXISTS(SELECT 1 FROM invoice_order_returns r WHERE r.shop_id=l.shop_id AND r.invoice_id=l.invoice_id)
       AND NOT EXISTS(SELECT 1 FROM stock_movements m WHERE m.shop_id=l.shop_id AND m.invoice_line_id=l.id AND m.kind<>'SALE')
       AND (i.status='POSTED' AND l.delivered_quantity=l.quantity
           OR i.status='VOIDED' AND i.delivery_stage='CANCELLED' AND i.voided_at IS NOT NULL
           AND i.void_branch_id=i.issue_branch_id AND i.paid_minor=0
           AND NOT EXISTS(SELECT 1 FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id))
       AND (SELECT count(*) FROM stock_movements m WHERE m.shop_id=l.shop_id AND m.invoice_line_id=l.id AND m.kind='SALE')
         =(SELECT count(*) FROM invoice_handover_lines h WHERE h.shop_id=l.shop_id AND h.invoice_line_id=l.id),false) AS valid
    FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
    LEFT JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
    WHERE l.shop_id=$1 AND i.tracked_order AND l.requires_delivery AND l.source_location_id IS NOT NULL AND l.reserved_pieces=0 AND NOT(l.id=ANY($2::uuid[]))
    ORDER BY l.id LIMIT 25001`,[shop,provedReturnedLineIds])).rows;
  if(lines.length>25000)return reject();
  const handovers=(await tx.query<Handover>(`SELECT h.id,h.invoice_line_id,v.actor_user_id,
      trunc(h.quantity)::text AS quantity_base,m.id AS movement_id,
      COALESCE(h.quantity=trunc(h.quantity) AND v.invoice_id=l.invoice_id AND v.handover_branch_id=loc.branch_id
        AND m.kind='SALE' AND m.invoice_line_id=l.id AND m.product_id=l.product_id AND m.location_id=l.source_location_id
        AND m.actor_user_id=v.actor_user_id AND m.delta_pieces=-h.quantity
        AND m.before_pieces+m.delta_pieces=m.after_pieces,false) AS valid
    FROM invoice_handover_lines h JOIN invoice_lines l ON l.shop_id=h.shop_id AND l.id=h.invoice_line_id
    JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
    JOIN invoice_handovers v ON v.shop_id=h.shop_id AND v.id=h.handover_id AND v.invoice_id=h.invoice_id
    LEFT JOIN stock_movements m ON m.shop_id=h.shop_id AND m.handover_line_id=h.id
    WHERE h.shop_id=$1 AND h.invoice_line_id=ANY($2::uuid[]) ORDER BY h.id,m.id LIMIT 25001`,[shop,lines.map(l=>l.id)])).rows;
  if(handovers.length>25000)return reject();
  const used=proveClosedReservations(lines,handovers,events);
  return {used,evidence:{lines,handovers}};
}
