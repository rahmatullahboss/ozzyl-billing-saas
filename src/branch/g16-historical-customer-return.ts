import {createHash} from 'node:crypto';
import {g16Fail,type G16Tx} from './g16-common.js';
import type {ClosedEvent} from './g16-historical-closed-reservation.js';
type OrderLine={id:string;invoice_id:string;product_id:string;location_id:string;cashier_user_id:string;required:string;delivered:string;status:string;valid:boolean};
type Handover={id:string;invoice_line_id:string;actor_user_id:string;quantity:string;movement_id:string;valid:boolean};
type ReturnLine={return_id:string;invoice_id:string;invoice_line_id:string;actor_user_id:string;kind:'FULL'|'PARTIAL';quantity:string;released:string;restored:string;movement_id:string|null;valid:boolean};
type Header={id:string;invoice_id:string;kind:'FULL'|'PARTIAL';valid:boolean;refund_id:string|null;credit:string;refund:string};
const deny=()=>g16Fail('G16_OPENING_HISTORICAL_CUSTOMER_RETURN_HOLD');
const n=(s:string)=>{if(!/^\d+$/.test(s)||BigInt(s)>1000000000n)return deny();return BigInt(s);};
const releaseKey=(r:ReturnLine)=>r.kind==='FULL'?r.invoice_line_id:createHash('md5').update(r.return_id+':'+r.invoice_line_id).digest('hex').replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
export function proveHistoricalReturns(lines:OrderLine[],handovers:Handover[],returns:ReturnLine[],headers:Header[],events:ClosedEvent[]){
  const orders=new Map<string,OrderLine>(),states=new Map<string,{handed:bigint;released:bigint;restored:bigint;returned:bigint;full:boolean}>();
  const headerMap=new Map<string,Header>(),headerUsed=new Set<string>(),movementIds=new Set<string>(),refundIds=new Set<string>();
  const expected=new Map<string,{l:OrderLine;actor:string;physical:bigint;reserved:bigint}>();
  const expect=(kind:string,source:string,l:OrderLine,actor:string,physical:bigint,reserved:bigint)=>{
    const k=kind+':'+source;if(expected.has(k))return deny();expected.set(k,{l,actor,physical,reserved});
  };
  for(const h of headers){
    if(!h.valid||headerMap.has(h.id)||!['FULL','PARTIAL'].includes(h.kind)
      ||!/^\d+$/.test(h.credit)||!/^\d+$/.test(h.refund)||BigInt(h.credit)<1n||BigInt(h.credit)>9007199254740991n
      ||BigInt(h.refund)>BigInt(h.credit)||Boolean(h.refund_id)!==(BigInt(h.refund)>0n)
      ||(h.refund_id&&refundIds.has(h.refund_id)))return deny();
    headerMap.set(h.id,h);if(h.refund_id)refundIds.add(h.refund_id);
  }
  for(const l of lines){
    if(!l.valid||orders.has(l.id)||n(l.required)<1n||n(l.delivered)>n(l.required)||!['POSTED','REFUNDED'].includes(l.status))return deny();
    orders.set(l.id,l);states.set(l.id,{handed:0n,released:0n,restored:0n,returned:0n,full:false});
    expect('RESERVE',l.id,l,l.cashier_user_id,0n,n(l.required));
  }
  for(const h of handovers){
    const l=orders.get(h.invoice_line_id),s=states.get(h.invoice_line_id);
    if(!h.valid||!l||!s||!h.movement_id||movementIds.has(h.movement_id)||n(h.quantity)<1n)return deny();
    movementIds.add(h.movement_id);s.handed+=n(h.quantity);
    expect('HANDOVER',h.id,l,h.actor_user_id,-n(h.quantity),-n(h.quantity));
  }
  const returnedKeys=new Set<string>();
  for(const r of returns){
    const l=orders.get(r.invoice_line_id),s=states.get(r.invoice_line_id),h=headerMap.get(r.return_id),k=r.return_id+':'+r.invoice_line_id;
    if(!r.valid||!l||!s||!h||h.invoice_id!==l.invoice_id||r.invoice_id!==l.invoice_id||r.kind!==h.kind||returnedKeys.has(k)||s.full)return deny();
    returnedKeys.add(k);headerUsed.add(h.id);
    const q=n(r.quantity),rel=n(r.released),rest=n(r.restored);
    if(q<1n||q!==rel+rest||Boolean(r.movement_id)!==(rest>0n))return deny();
    if(r.kind==='FULL'){
      if(s.returned!==0n||q!==n(l.required)||l.status!=='REFUNDED')return deny();s.full=true;
    }
    s.released+=rel;s.restored+=rest;s.returned+=q;
    if(rel)expect('RELEASE',releaseKey(r),l,r.actor_user_id,0n,-rel);
    if(rest){
      if(!r.movement_id||movementIds.has(r.movement_id))return deny();
      movementIds.add(r.movement_id);expect('RETURN',r.movement_id,l,r.actor_user_id,rest,0n);
    }
  }
  for(const l of lines){
    const s=states.get(l.id)!;
    if(s.handed!==n(l.delivered)||s.handed+s.released!==n(l.required)||s.restored>s.handed||
       s.returned>n(l.required)||(l.status==='REFUNDED'&&s.returned!==n(l.required)))return deny();
  }
  if(headerUsed.size!==headers.length)return deny();
  const used=new Set<string>(),consumed=new Set<string>();
  for(const e of events){
    const k=e.source_kind+':'+e.source_id,x=expected.get(k);
    if(consumed.has(k))return deny();
    if(!x)continue;
    if(used.has(e.id)||e.product_id!==x.l.product_id||e.location_id!==x.l.location_id||
      e.actor_user_id!==x.actor||e.delta_physical_base!==String(x.physical)||e.delta_reserved_base!==String(x.reserved))return deny();
    expected.delete(k);consumed.add(k);used.add(e.id);
  }
  if(expected.size)return deny();
  return used;
}
export async function historicalCustomerReturnProofTx(tx:G16Tx,shop:string,events:ClosedEvent[]){
  const ready=(await tx.query<{ready:boolean}>(`SELECT has_column_privilege(current_user,'public.invoice_order_return_lines','physical_restocked_pieces','SELECT')
    AND has_column_privilege(current_user,'public.invoice_order_partial_return_lines','restocked_pieces','SELECT')
    AND has_column_privilege(current_user,'public.refund_records','refund_branch_id','SELECT') AS ready`)).rows[0]?.ready;
  if(!ready)return null;
  // Only wholly reservation-closed original tracked invoices; partially returned
  // invoices with still-open claims retain the existing fail-closed cutover gate.
  const invoices=(await tx.query<{id:string}>(`SELECT i.id FROM invoices i WHERE i.shop_id=$1 AND i.tracked_order
    AND EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id AND l.source_location_id IS NOT NULL)
    AND (EXISTS(SELECT 1 FROM invoice_order_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
       OR EXISTS(SELECT 1 FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id))
    AND NOT EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id AND l.reserved_pieces<>0)
    ORDER BY i.id LIMIT 25001`,[shop])).rows;
  if(invoices.length>25000)return deny();
  if(!invoices.length)return null;
  const ids=invoices.map(i=>i.id);
  const lines=(await tx.query<OrderLine>(`SELECT l.id,l.invoice_id,l.product_id,l.source_location_id AS location_id,i.cashier_user_id,
    trunc(l.quantity)::text required,trunc(l.delivered_quantity)::text delivered,i.status,
    COALESCE(l.product_id IS NOT NULL AND l.requires_delivery AND l.unit_code='PCS' AND COALESCE(l.selling_factor,1)=1
     AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL AND l.quantity=trunc(l.quantity)
     AND l.delivered_quantity=trunc(l.delivered_quantity) AND loc.kind='SALEABLE' AND loc.branch_id IS NOT NULL AND i.issue_branch_id IS NOT NULL
       AND (loc.branch_id=i.issue_branch_id OR (
         to_regprocedure('public.g16_cross_branch_order_admitted()') IS NOT NULL
         AND i.handover_method IN('PICKUP_LATER','SHIP_LATER')
         AND (to_regprocedure('public.g16_all_remote_issue_ready()') IS NOT NULL
           OR EXISTS(SELECT 1 FROM invoice_lines origin_line
              JOIN inventory_locations origin_loc ON origin_loc.shop_id=origin_line.shop_id AND origin_loc.id=origin_line.source_location_id
              WHERE origin_line.shop_id=i.shop_id AND origin_line.invoice_id=i.id
                AND origin_loc.branch_id=i.issue_branch_id AND origin_loc.active AND origin_loc.kind='SALEABLE'))))
     AND NOT EXISTS(SELECT 1 FROM line_location_reservations c WHERE c.shop_id=l.shop_id AND c.invoice_line_id=l.id)
     AND NOT EXISTS(SELECT 1 FROM stock_movements m WHERE m.shop_id=l.shop_id AND m.invoice_line_id=l.id AND m.kind NOT IN('SALE','RETURN'))
     AND (SELECT count(*) FROM stock_movements m WHERE m.shop_id=l.shop_id AND m.invoice_line_id=l.id AND m.kind='SALE')
      =(SELECT count(*) FROM invoice_handover_lines h WHERE h.shop_id=l.shop_id AND h.invoice_line_id=l.id),false) valid
    FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
    LEFT JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
    WHERE l.shop_id=$1 AND l.invoice_id=ANY($2::uuid[]) ORDER BY l.id LIMIT 25001`,[shop,ids])).rows;
  const handovers=(await tx.query<Handover>(`SELECT h.id,h.invoice_line_id,v.actor_user_id,trunc(h.quantity)::text quantity,m.id movement_id,
    COALESCE(h.quantity=trunc(h.quantity) AND v.invoice_id=l.invoice_id AND v.handover_branch_id=loc.branch_id
    AND m.kind='SALE' AND m.invoice_line_id=l.id AND m.product_id=l.product_id AND m.location_id=l.source_location_id
    AND m.actor_user_id=v.actor_user_id AND m.delta_pieces=-h.quantity AND m.before_pieces+m.delta_pieces=m.after_pieces,false) valid
    FROM invoice_handover_lines h JOIN invoice_lines l ON l.shop_id=h.shop_id AND l.id=h.invoice_line_id
    JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
    JOIN invoice_handovers v ON v.shop_id=h.shop_id AND v.id=h.handover_id AND v.invoice_id=h.invoice_id
    LEFT JOIN stock_movements m ON m.shop_id=h.shop_id AND m.handover_line_id=h.id
    WHERE h.shop_id=$1 AND h.invoice_id=ANY($2::uuid[]) ORDER BY h.id,m.id LIMIT 25001`,[shop,ids])).rows;
  const returns=(await tx.query<ReturnLine>(`SELECT r.id return_id,r.invoice_id,x.invoice_line_id,r.actor_user_id,'FULL'::text kind,
    trunc(x.quantity)::text quantity,x.released_pieces::text released,x.physical_restocked_pieces::text restored,m.id movement_id,
    COALESCE(x.quantity=l.quantity AND x.physical_restocked_pieces=l.delivered_quantity
     AND (CASE WHEN x.physical_restocked_pieces=0 THEN m.id IS NULL ELSE
     m.kind='RETURN' AND m.product_id=l.product_id AND m.location_id=l.source_location_id AND m.actor_user_id=r.actor_user_id
      AND m.delta_pieces=x.physical_restocked_pieces AND m.before_pieces+m.delta_pieces=m.after_pieces END),false) valid
    FROM invoice_order_returns r JOIN invoice_order_return_lines x ON x.shop_id=r.shop_id AND x.return_id=r.id AND x.invoice_id=r.invoice_id
    JOIN invoice_lines l ON l.shop_id=x.shop_id AND l.id=x.invoice_line_id AND l.invoice_id=x.invoice_id
    LEFT JOIN stock_movements m ON m.shop_id=x.shop_id AND m.order_return_id=r.id AND m.invoice_line_id=l.id
    WHERE r.shop_id=$1 AND r.invoice_id=ANY($2::uuid[])
    UNION ALL SELECT r.id,r.invoice_id,x.invoice_line_id,r.actor_user_id,'PARTIAL',
    trunc(x.quantity)::text,x.released_pieces::text,x.restocked_pieces::text,m.id,
    COALESCE(x.quantity=trunc(x.quantity) AND x.unhanded_quantity=x.released_pieces AND x.received_quantity=x.restocked_pieces
     AND ((x.received_quantity=0 AND NOT x.restockable) OR (x.received_quantity>0 AND x.inspected AND x.restockable))
     AND (CASE WHEN x.restocked_pieces=0 THEN m.id IS NULL ELSE
     m.kind='RETURN' AND m.product_id=l.product_id AND m.location_id=l.source_location_id AND m.actor_user_id=r.actor_user_id
      AND m.delta_pieces=x.restocked_pieces AND m.before_pieces+m.delta_pieces=m.after_pieces END),false)
    FROM invoice_order_partial_returns r JOIN invoice_order_partial_return_lines x ON x.shop_id=r.shop_id AND x.partial_return_id=r.id AND x.invoice_id=r.invoice_id
    JOIN invoice_lines l ON l.shop_id=x.shop_id AND l.id=x.invoice_line_id AND l.invoice_id=x.invoice_id
    LEFT JOIN stock_movements m ON m.shop_id=x.shop_id AND m.order_partial_return_id=r.id AND m.invoice_line_id=l.id AND to_jsonb(m)->>'nonstock_salvage_event_id' IS NULL
    WHERE r.shop_id=$1 AND r.invoice_id=ANY($2::uuid[]) ORDER BY return_id,invoice_line_id,movement_id LIMIT 25001`,[shop,ids])).rows;
  const headers=(await tx.query<Header>(`SELECT r.id,r.invoice_id,'FULL'::text kind,f.id refund_id,r.credit_minor::text credit,r.refund_minor::text refund,
    COALESCE(i.status='REFUNDED' AND r.scope IN('FULL_RETURN','FULL_UNDELIVERED') AND r.credit_minor=i.total_minor AND r.refund_minor=i.paid_minor
     AND NOT EXISTS(SELECT 1 FROM invoice_order_partial_returns p WHERE p.shop_id=r.shop_id AND p.invoice_id=r.invoice_id)
     AND (CASE WHEN r.refund_minor=0 THEN f.id IS NULL ELSE f.actor_user_id=r.actor_user_id AND f.original_cashier_user_id=i.cashier_user_id
       AND f.amount_minor=r.refund_minor AND f.refund_branch_id IS NOT NULL AND f.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE') END),false) valid
    FROM invoice_order_returns r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
    LEFT JOIN refund_records f ON f.shop_id=r.shop_id AND f.invoice_id=r.invoice_id AND f.partial_return_id IS NULL
    WHERE r.shop_id=$1 AND r.invoice_id=ANY($2::uuid[])
    UNION ALL SELECT r.id,r.invoice_id,'PARTIAL',f.id,r.credit_minor::text,r.refund_minor::text,
    COALESCE(r.credit_minor=(SELECT coalesce(sum(x.credit_minor),0) FROM invoice_order_partial_return_lines x WHERE x.shop_id=r.shop_id AND x.partial_return_id=r.id)
     AND NOT EXISTS(SELECT 1 FROM invoice_order_returns p WHERE p.shop_id=r.shop_id AND p.invoice_id=r.invoice_id)
     AND (CASE WHEN r.refund_minor=0 THEN f.id IS NULL ELSE f.actor_user_id=r.actor_user_id AND f.original_cashier_user_id=i.cashier_user_id
       AND f.amount_minor=r.refund_minor AND f.refund_branch_id IS NOT NULL AND f.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE') END),false)
    FROM invoice_order_partial_returns r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
    LEFT JOIN refund_records f ON f.shop_id=r.shop_id AND f.invoice_id=r.invoice_id AND f.partial_return_id=r.id
    WHERE r.shop_id=$1 AND r.invoice_id=ANY($2::uuid[]) ORDER BY id LIMIT 25001`,[shop,ids])).rows;
  if([lines,handovers,returns,headers].some(a=>a.length>25000))return deny();
  const coverage=(await tx.query<{valid:boolean}>(`SELECT COALESCE(bool_and(
    (SELECT coalesce(sum(p.amount_minor),0) FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id)=i.paid_minor
    AND (SELECT count(*) FROM refund_records f WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id AND f.id=ANY($3::uuid[]))
     =(SELECT count(*) FROM refund_records f WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id)
    AND (SELECT coalesce(sum(f.amount_minor),0) FROM refund_records f WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id)<=i.paid_minor
    AND (SELECT count(*) FROM stock_movements m JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id
      WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id AND m.kind='RETURN' AND to_jsonb(m)->>'nonstock_salvage_event_id' IS NULL AND NOT(m.id=ANY($4::uuid[])))=0
    AND (SELECT coalesce(sum(r.credit_minor),0) FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)<=i.total_minor
    AND (i.status<>'REFUNDED' OR (
      (SELECT coalesce(sum(f.amount_minor),0) FROM refund_records f WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id)=i.paid_minor
      AND ((SELECT coalesce(sum(r.credit_minor),0) FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
        +(SELECT coalesce(sum(r.credit_minor),0) FROM invoice_order_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id))=i.total_minor))
    ),false) valid FROM invoices i WHERE i.shop_id=$1 AND i.id=ANY($2::uuid[])`,[shop,ids,headers.flatMap(h=>h.refund_id?[h.refund_id]:[]),returns.flatMap(r=>r.movement_id?[r.movement_id]:[])])).rows[0]?.valid;
  if(!coverage)return deny();
  const used=proveHistoricalReturns(lines,handovers,returns,headers,events);
  return {used,lineIds:lines.map(l=>l.id),evidence:{lines,handovers,returns,headers}};
}
