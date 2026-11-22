import {g16Fail,type G16Tx} from './g16-common.js';

type Header={id:string;source_location_id:string;destination_location_id:string;requested_by:string;approved_by:string|null;status:string;revision:string;reason:string};
type Line={id:string;transfer_id:string;product_id:string;unit_code_snapshot:string;requested_base:string;approved_base:string;dispatched_base:string;accepted_base:string;quarantined_base:string;lost_base:string;returned_base:string;return_received_base:string};
type Event={id:string;transfer_id:string;actor_user_id:string;action:string;request_key:string;event_detail:Record<string,unknown>;recorded:string};
type Loss={id:string;reason:string;product_id:string;actor_user_id:string;delta:string;valid:boolean};
type Effect={id:string;source_id:string;source_kind:string;product_id:string;location_id:string;actor_user_id:string;delta_physical_base:string;delta_reserved_base:string};
const fail=()=>g16Fail('G16_OPENING_HISTORICAL_TRANSFER_HOLD');
function qty(x:unknown):bigint{
  if(typeof x!=='number'||!Number.isSafeInteger(x)||x<0||x>1000000000)return fail();
  return BigInt(x);
}
function list(x:unknown):Record<string,unknown>[]{
  if(!Array.isArray(x)||!x.length||!x.every(v=>v&&typeof v==='object'&&!Array.isArray(v)))return fail();
  return x;
}
/** Replay the original completed transfer with exact recognized loss evidence, not a reconstructed stock ledger.
 * A terminal flag or aggregate equality alone does not establish custody. */
export function proveCompletedTransfers(headers:Header[],lines:Line[],events:Event[],effects:Effect[],wanted:Set<string>,quarantineRoutes=new Set<string>(),losses:Loss[]=[]){
  const lossBySource=new Map<string,Loss>(),usedLosses=new Set<string>();
  for(const l of losses){const k=l.reason+':'+l.product_id;if(!l.valid||lossBySource.has(k))return fail();lossBySource.set(k,l);}
  if(!headers.length)return fail();
  const used=new Set<string>();
  const ids=new Set(headers.map(h=>h.id));
  if(ids.size!==headers.length||lines.some(l=>!ids.has(l.transfer_id))||events.some(e=>!ids.has(e.transfer_id)))return fail();
  const effectMap=new Map<string,Effect[]>();
  for(const e of effects){const a=effectMap.get(e.source_id)??[];a.push(e);effectMap.set(e.source_id,a);}
  const lineGroups=new Map<string,Line[]>(),eventGroups=new Map<string,Event[]>();
  for(const l of lines){const group=lineGroups.get(l.transfer_id)??[];group.push(l);lineGroups.set(l.transfer_id,group);}
  for(const e of events){const group=eventGroups.get(e.transfer_id)??[];group.push(e);eventGroups.set(e.transfer_id,group);}
  for(const h of headers){
    const ls=lineGroups.get(h.id)??[],es=eventGroups.get(h.id)??[];
    if(h.status!=='RECEIVED'||!h.approved_by||h.approved_by===h.requested_by||h.source_location_id===h.destination_location_id||
       !ls.length||BigInt(h.revision)!==BigInt(es.length)||es.length<4||es[0].action!=='REQUEST'||es[1].action!=='APPROVE')return fail();
    const state=new Map(ls.map(l=>[l.id,{line:l,request:0n,approved:0n,dispatch:0n,accept:0n,quarantine:0n,loss:0n,returning:0n,back:0n}]));
    const byProduct=new Map(ls.map(l=>[l.product_id,l.id]));
    if(state.size!==ls.length||byProduct.size!==ls.length||ls.some(l=>l.unit_code_snapshot!=='PCS'||
      !wanted.has(l.product_id+':'+h.source_location_id)||!wanted.has(l.product_id+':'+h.destination_location_id)))return fail();
    for(let index=0;index<es.length;index++){
      const ev=es[index],d=ev.event_detail;
      if(!d||typeof d!=='object'||(index>0&&ev.recorded<=es[index-1].recorded))return fail();
      const items=list(d.lines),seen=new Set<string>();
      const expected=new Map<string,{kind:string;loc:string;delta:bigint}>();
      if(index===0&&(ev.actor_user_id!==h.requested_by||d.sourceLocationId!==h.source_location_id||d.destinationLocationId!==h.destination_location_id||d.reason!==h.reason))return fail();
      if(index===1&&ev.actor_user_id!==h.approved_by)return fail();
      if(index<2&&items.length!==ls.length)return fail();
      if(index>1&&!['DISPATCH','RECEIVE','RETURN_RECEIVE'].includes(ev.action))return fail();
      for(const item of items){
        const id=index===0?byProduct.get(String(item.productId)):String(item.lineId);
        const s=id?state.get(id):undefined;
        if(!id||!s||seen.has(id)||Object.keys(item).some(k=>k.endsWith('SerialIds')))return fail();
        seen.add(id);
        if(index===0){s.request=qty(item.requestedBase);if(s.request<1n)return fail();}
        else if(index===1){s.approved=qty(item.approvedBase);if(s.approved>s.request)return fail();}
        else if(ev.action==='DISPATCH'){
          const q=qty(item.dispatchBase);s.dispatch+=q;
          if(q<1n||s.dispatch>s.approved)return fail();
          expected.set(s.line.product_id+':TRANSFER_DISPATCH',{kind:'TRANSFER_DISPATCH',loc:h.source_location_id,delta:-q});
        }else if(ev.action==='RECEIVE'){
          const a=qty(item.acceptedBase),r=qty(item.returnedBase),q=qty(item.quarantinedBase),lost=qty(item.lostBase);
          if(a+r+q+lost<1n||typeof d.inspectionEvidence!=='string'||!d.inspectionEvidence.trim())return fail();
          if(lost){
            const movement=lossBySource.get('G16 approved transfer loss '+ev.id+':'+s.line.product_id);
            if(d.inspectionEvidence.trim().length<12||!movement||usedLosses.has(movement.id)||movement.actor_user_id!==ev.actor_user_id||movement.delta!==String(-lost))return fail();
            usedLosses.add(movement.id);
          }
          s.accept+=a;s.returning+=r;s.quarantine+=q;s.loss+=lost;
          if(s.accept+s.returning+s.quarantine+s.loss>s.dispatch)return fail();
          if(a)expected.set(s.line.product_id+':TRANSFER_ACCEPT',{kind:'TRANSFER_ACCEPT',loc:h.destination_location_id,delta:a});
          if(q){
            const loc=String(d.quarantineLocationId);
            if(!quarantineRoutes.has(h.destination_location_id+':'+loc)||!wanted.has(s.line.product_id+':'+loc))return fail();
            expected.set(s.line.product_id+':TRANSFER_QUARANTINE',{kind:'TRANSFER_QUARANTINE',loc,delta:q});
          }
        }else{
          const q=qty(item.receivedBackBase);s.back+=q;
          if(q<1n||s.back>s.returning||d.sourceLocationId!==h.source_location_id||typeof d.inspectionEvidence!=='string'||d.inspectionEvidence.trim().length<12)return fail();
          expected.set(s.line.product_id+':TRANSFER_RETURN',{kind:'TRANSFER_RETURN',loc:h.source_location_id,delta:q});
        }
      }
      const actual=effectMap.get(ev.id)??[];
      if(actual.length!==expected.size)return fail();
      for(const row of actual){
        const key=row.product_id+':'+row.source_kind,e=expected.get(key);
        if(!e||used.has(row.id)||row.source_kind!==e.kind||row.location_id!==e.loc||
           row.actor_user_id!==ev.actor_user_id||row.delta_reserved_base!=='0'||BigInt(row.delta_physical_base)!==e.delta)return fail();
        expected.delete(key);used.add(row.id);
      }
    }
    if(![...state.values()].some(s=>s.approved>0n))return fail();
    for(const s of state.values()){
      const l=s.line;
      if(s.request!==BigInt(l.requested_base)||s.approved!==BigInt(l.approved_base)||s.dispatch!==BigInt(l.dispatched_base)||
         s.accept!==BigInt(l.accepted_base)||s.quarantine!==BigInt(l.quarantined_base)||s.loss!==BigInt(l.lost_base)||s.returning!==BigInt(l.returned_base)||s.back!==BigInt(l.return_received_base)||
         s.approved!==s.dispatch||s.dispatch!==s.accept+s.returning+s.quarantine+s.loss||s.returning!==s.back)return fail();
    }
  }
  if(used.size!==effects.length||usedLosses.size!==losses.length)return fail();
  return used;
}
export async function historicalTransferProofTx(tx:G16Tx,shop:string,wanted:Set<string>){
  const headers=(await tx.query<Header>(`SELECT id,source_location_id,destination_location_id,requested_by,approved_by,status,revision::text,reason
    FROM branch_transfers WHERE shop_id=$1 ORDER BY id LIMIT 25001`,[shop])).rows;
  const lines=(await tx.query<Line>(`SELECT id,transfer_id,product_id,unit_code_snapshot,requested_base::text,approved_base::text,
    dispatched_base::text,accepted_base::text,quarantined_base::text,lost_base::text,returned_base::text,return_received_base::text
    FROM branch_transfer_lines WHERE shop_id=$1 ORDER BY transfer_id,id LIMIT 25001`,[shop])).rows;
  const events=(await tx.query<Event>(`SELECT id,transfer_id,actor_user_id,action,request_key,event_detail,
    to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS.US') AS recorded
    FROM branch_transfer_events WHERE shop_id=$1 ORDER BY transfer_id,created_at,id LIMIT 25001`,[shop])).rows;
  const effects=(await tx.query<Effect>(`SELECT id,source_id,source_kind,product_id,location_id,actor_user_id,delta_physical_base::text,delta_reserved_base::text
    FROM location_stock_events WHERE shop_id=$1 AND source_kind IN('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN')
    ORDER BY id LIMIT 25001`,[shop])).rows;
  if([headers,lines,events,effects].some(a=>a.length>25000))return fail();
  const routes=effects.some(e=>e.source_kind==='TRANSFER_QUARANTINE')?(await tx.query<{destination:string;quarantine:string}>(`SELECT DISTINCT h.destination_location_id AS destination,e.location_id AS quarantine
    FROM location_stock_events e JOIN branch_transfer_events t ON t.shop_id=e.shop_id AND t.id=e.source_id
    JOIN branch_transfers h ON h.shop_id=t.shop_id AND h.id=t.transfer_id
    JOIN inventory_locations d ON d.shop_id=h.shop_id AND d.id=h.destination_location_id
    JOIN inventory_locations q ON q.shop_id=e.shop_id AND q.id=e.location_id
    WHERE e.shop_id=$1 AND e.source_kind='TRANSFER_QUARANTINE' AND q.kind='QUARANTINE'
      AND d.branch_id IS NOT DISTINCT FROM q.branch_id AND d.id<>q.id ORDER BY destination,quarantine LIMIT 25001`,[shop])).rows:[];
  if(routes.length>25000)return fail();
  const losses=(await tx.query<Loss>(`SELECT m.id,m.reason,m.product_id,m.actor_user_id,m.delta_pieces::text AS delta,
    COALESCE(m.kind='OUT' AND m.location_id IS NULL AND m.delta_pieces<0 AND m.before_pieces+m.delta_pieces=m.after_pieces,false) AS valid
    FROM stock_movements m WHERE m.shop_id=$1 AND m.reason LIKE 'G16 approved transfer loss %'
    ORDER BY m.id LIMIT 25001`,[shop])).rows;
  if(losses.length>25000)return fail();
  const used=proveCompletedTransfers(headers,lines,events,effects,wanted,new Set(routes.map(r=>r.destination+':'+r.quarantine)),losses);
  const receiving=new Map(headers.map(h=>[h.id,h.destination_location_id]));
  const eventDest=new Map(events.map(e=>[e.id,{destination:receiving.get(e.transfer_id)!,recorded:e.recorded}]));
  const quarantineOrigins=effects.filter(e=>e.source_kind==='TRANSFER_QUARANTINE').map(e=>({
    id:e.source_id,product_id:e.product_id,location_id:e.location_id,...eventDest.get(e.source_id)!,quantity:e.delta_physical_base}));
  return {used,quarantineOrigins,evidence:{headers,lines,events,effects,...(routes.length?{routes}:{}),...(losses.length?{losses}:{})}};
}
