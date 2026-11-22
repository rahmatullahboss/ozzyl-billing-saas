/**
 * Same-transaction custody evidence for the existing G10/G16 composition.
 * No invoice, payment, stock, serial, event or allocation mutation. The caller
 * MUST invoke the ORIGINAL return and checkout/handover writers and settle
 * their financial evidence before commit. This is not a standalone exchange.
 */
import type {PoolClient} from 'pg';
import {g16PrincipalTx,type G16Principal} from '../branch/g16-common.js';
import {resolveG16ExistingOrderTx} from '../branch/g16-tracked-order.js';
import {readG10ExactPackQuoteTx,G10PackEvidenceError} from './exchange-pack-evidence.js';
const fail=(code:string):never=>{throw new G10PackEvidenceError(code);};
type Group={id:string;factor:number;units:string[]};
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
type Evidence=Readonly<{
  tx:PoolClient;xid:string;shopId:string;actorId:string;originalInvoiceId:string;originalLineId:string;
  locationId:string;branchId:string;originalProductId:string;replacementProductId:string;
  original:Group[];replacement:Group[];restockable:boolean;
}>;
/** Establish original invoice and product locks in canonical order. Rely on
 * the existing G16 actor, grant and custody guards, not standalone locks on
 * privileged serial tables. Intended only for the server's original transaction. */
export async function lockG10PackTransitionTx(tx:PoolClient,principal:G16Principal,input:{
 originalInvoiceId:string;originalLineId:string;originalPhysicalPackIds:string[];
 replacementProductId:string;replacementSellingUnitId:string;replacementUnitVersion:number;
 replacementPhysicalPackIds:string[];restockable:boolean;
}):Promise<Evidence>{
 const {actor}=principal,shop=actor.shopId;
 await g16PrincipalTx(tx,principal,true);
 const line=(await tx.query<{
 id:string;product_id:string;source_location_id:string;selling_factor:string;selling_unit_code:string
 }>(`SELECT l.id,l.product_id,l.source_location_id,l.selling_factor::text,l.selling_unit_code
 FROM invoices i JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id
 WHERE i.shop_id=$1 AND i.id=$2 AND i.tracked_order AND i.status='POSTED' AND l.id=$3
 AND l.requires_delivery FOR UPDATE OF i`,[shop,input.originalInvoiceId,input.originalLineId])).rows[0];
 if(!line||!line.product_id||!line.source_location_id)fail('G10_PACK_TRANSITION_ORIGINAL_REQUIRED');
 const ctx=await resolveG16ExistingOrderTx(tx,shop,actor,principal.sessionHash,input.originalInvoiceId);
 if(!ctx||ctx.crossBranch||ctx.sourceLocationId!==line.source_location_id||
    new Set(Object.values(ctx.originalLineSources??{})).size!==1)fail('G10_PACK_TRANSITION_SINGLE_SOURCE_REQUIRED');
 const products=[...new Set([line.product_id,input.replacementProductId])].sort();
 const locked=await tx.query<{id:string}>(`SELECT id FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[])
 AND active AND track_stock AND unit_code='PCS' ORDER BY id FOR UPDATE`,[shop,products]);
 if(locked.rows.length!==products.length)fail('G10_PACK_TRANSITION_PRODUCT_REQUIRED');
 const replacementUnit=(await tx.query<{code:string;factor:string;version:number}>(`
 SELECT code,base_units_per_unit::text AS factor,version FROM product_selling_units
 WHERE shop_id=$1 AND product_id=$2 AND id=$3 AND active FOR SHARE
 `,[shop,input.replacementProductId,input.replacementSellingUnitId])).rows[0];
 if(!replacementUnit||replacementUnit.version!==input.replacementUnitVersion)fail('G10_PACK_TRANSITION_STALE_UNIT');
 const selection=await readG10ExactPackQuoteTx(tx,{shopId:shop,lineId:line.id,originalProductId:line.product_id,
 replacementProductId:input.replacementProductId,sourceLocationId:line.source_location_id,
 originalFactor:line.selling_factor,replacementFactor:replacementUnit.factor,originalCode:line.selling_unit_code,
 replacementCode:replacementUnit.code,originalQuantity:String(input.originalPhysicalPackIds.length),
 replacementQuantity:String(input.replacementPhysicalPackIds.length),originalSerialTracked:true,replacementSerialTracked:true,
 replacementSellingUnitId:input.replacementSellingUnitId,originalIds:input.originalPhysicalPackIds,replacementIds:input.replacementPhysicalPackIds});
 if(!selection?.selectionVerified||!selection.original.required||!selection.replacement.required)fail('G10_PACK_TRANSITION_EXACT_SELECTION_REQUIRED');
 const original=(await tx.query<Group>(`
 SELECT container_id AS id,selling_factor AS factor,unit_ids AS units FROM electronics_serial_pack_invoice_groups
 WHERE shop_id=$1 AND invoice_line_id=$2 AND container_id=ANY($3::uuid[]) ORDER BY container_id
 `,[shop,line.id,input.originalPhysicalPackIds])).rows;
 const replacement=(await tx.query<Group>(`
 SELECT c.id,count(*)::int AS factor,array_agg(m.unit_id ORDER BY m.unit_id) AS units
 FROM electronics_serial_pack_containers c
 JOIN electronics_serial_pack_containers b ON b.shop_id=c.shop_id AND coalesce(b.parent_carton_id,b.id)=c.id AND b.state='SEALED'
 JOIN electronics_serial_pack_memberships m ON m.shop_id=b.shop_id AND m.box_id=b.id
 WHERE c.shop_id=$1 AND c.id=ANY($2::uuid[]) AND c.product_id=$3 AND c.location_id=$4
 GROUP BY c.id ORDER BY c.id
 `,[shop,input.replacementPhysicalPackIds,input.replacementProductId,line.source_location_id])).rows;
 if(!same(original.map(g=>g.id),input.originalPhysicalPackIds)||!same(replacement.map(g=>g.id),input.replacementPhysicalPackIds)||
 original.some(g=>g.factor!==Number(line.selling_factor)||g.units.length!==g.factor)||
 replacement.some(g=>g.factor!==Number(replacementUnit.factor)||g.units.length!==g.factor))fail('G10_PACK_TRANSITION_MEMBER_PROOF_INVALID');
 const units=[...original,...replacement].flatMap(g=>g.units);
 if(new Set(units).size!==units.length)fail('G10_PACK_TRANSITION_MEMBER_OVERLAP');
 const xid=(await tx.query<{xid:string}>('SELECT pg_current_xact_id()::text AS xid')).rows[0]?.xid;
 if(!xid)fail('G10_PACK_TRANSITION_TRANSACTION_REQUIRED');
 return {tx,xid,shopId:shop,actorId:actor.id,originalInvoiceId:input.originalInvoiceId,originalLineId:line.id,
 locationId:line.source_location_id,branchId:ctx!.issueBranchId,originalProductId:line.product_id,
 replacementProductId:input.replacementProductId,original,replacement,restockable:input.restockable};
}
/** Exact physical receipts from the original writers, never inferred from totals.
 * This verifier only works with the locked evidence object in the SAME client.
 * Money, allocation, warranty and COMMIT certification remain separate. */
export async function proveG10PackTransitionTx(tx:PoolClient,e:Evidence,input:{returnId:string;replacementInvoiceId:string;replacementLineId:string}){
 if(tx!==e.tx||input.replacementInvoiceId===e.originalInvoiceId||(await tx.query<{xid:string}>('SELECT pg_current_xact_id()::text AS xid')).rows[0]?.xid!==e.xid)fail('G10_PACK_TRANSITION_TRANSACTION_REQUIRED');
 const oldCount=e.original.reduce((n,g)=>n+g.factor,0),newCount=e.replacement.reduce((n,g)=>n+g.factor,0);
 const returned=(await tx.query<{container_id:string;unit_id:string;state:string;return_event_id:string}>(`
 SELECT q.container_id,q.unit_id,u.state,ev.id AS return_event_id
 FROM invoice_order_partial_returns r JOIN invoice_order_partial_return_lines l
 ON l.shop_id=r.shop_id AND l.partial_return_id=r.id AND l.invoice_id=r.invoice_id
 JOIN electronics_serial_partial_return_units q ON q.shop_id=l.shop_id AND q.partial_return_id=l.partial_return_id AND q.invoice_line_id=l.invoice_line_id
 JOIN electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.unit_id AND u.product_id=$6
 JOIN electronics_serial_events ev ON ev.shop_id=q.shop_id AND ev.unit_id=q.unit_id AND ev.invoice_line_id=q.invoice_line_id
  AND ev.order_partial_return_id=q.partial_return_id AND ev.handover_line_id=q.handover_line_id AND ev.event_type='RETURNED'
 WHERE r.shop_id=$1 AND r.id=$2 AND r.invoice_id=$3 AND r.actor_user_id=$4 AND l.invoice_line_id=$5
  AND r.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text
  AND l.inspected AND l.restockable=$7 AND l.restocked_pieces=$8 AND l.released_pieces=0
  AND q.action='RECEIVED' AND q.actor_user_id=r.actor_user_id AND ev.actor_user_id=r.actor_user_id
 `,[e.shopId,input.returnId,e.originalInvoiceId,e.actorId,e.originalLineId,e.originalProductId,e.restockable,e.restockable?oldCount:0])).rows;
 if(returned.length!==oldCount||e.original.some(g=>!same(returned.filter(x=>x.container_id===g.id).map(x=>x.unit_id),g.units))||
 returned.some(r=>r.state!==(e.restockable?'AVAILABLE':'RETURN_NONSTOCK')))fail('G10_PACK_TRANSITION_RETURN_RECEIPT_INVALID');
 const delivered=(await tx.query<{container_id:string;unit_id:string;handover_line_id:string;event_id:string}>(`
 SELECT g.container_id,u.id AS unit_id,h.id AS handover_line_id,ev.id AS event_id
 FROM invoices i JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id
 JOIN electronics_serial_pack_invoice_groups g ON g.shop_id=l.shop_id AND g.invoice_line_id=l.id
 JOIN electronics_serial_units u ON u.shop_id=g.shop_id AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=l.id
 JOIN invoice_handover_lines h ON h.shop_id=u.shop_id AND h.id=u.handover_line_id AND h.invoice_line_id=l.id AND h.invoice_id=i.id
 JOIN electronics_serial_events ev ON ev.shop_id=u.shop_id AND ev.unit_id=u.id AND ev.invoice_line_id=l.id AND ev.handover_line_id=h.id AND ev.event_type='DELIVERED'
 WHERE i.shop_id=$1 AND i.id=$2 AND l.id=$3 AND i.tracked_order AND i.status='POSTED' AND i.cashier_user_id=$4
 AND i.issue_branch_id=$5 AND l.source_location_id=$6 AND l.product_id=$7
 AND i.xmin::text=pg_current_xact_id()::text AND g.xmin::text=pg_current_xact_id()::text
 AND g.source_kind='RESERVE' AND g.actor_user_id=$4 AND g.location_id=$6 AND g.product_id=$7 AND u.state='DELIVERED' AND ev.actor_user_id=$4
 `,[e.shopId,input.replacementInvoiceId,input.replacementLineId,e.actorId,e.branchId,e.locationId,e.replacementProductId])).rows;
 if(delivered.length!==newCount||e.replacement.some(g=>!same(delivered.filter(r=>r.container_id===g.id).map(r=>r.unit_id),g.units))||
 new Set(delivered.map(r=>r.handover_line_id)).size!==1)fail('G10_PACK_TRANSITION_REPLACEMENT_RECEIPT_INVALID');
 const movement=async(kind:'RETURN'|'SALE',line:string,source:string,product:string,want:number)=>{
  const rows=(await tx.query<{id:string;delta:number;location_event_id:string}>(`
    SELECT m.id,m.delta_pieces::int AS delta,le.id AS location_event_id
    FROM stock_movements m JOIN location_stock_events le ON le.shop_id=m.shop_id AND le.location_id=m.location_id AND le.product_id=m.product_id
     AND le.source_kind=CASE WHEN m.kind='RETURN' THEN 'RETURN' ELSE 'HANDOVER' END
     AND le.source_id=CASE WHEN m.kind='RETURN' THEN m.id ELSE m.handover_line_id END
     AND le.delta_physical_base=m.delta_pieces AND le.actor_user_id=m.actor_user_id
    WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind=$3 AND m.actor_user_id=$4 AND m.location_id=$5 AND m.product_id=$6
    AND (CASE WHEN m.kind='RETURN' THEN m.order_partial_return_id ELSE m.handover_line_id END)=$7
    AND m.xmin::text=pg_current_xact_id()::text
  `,[e.shopId,line,kind,e.actorId,e.locationId,product,source])).rows;
  if(want===0){
   const actual=await tx.query("SELECT 1 FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=$2 AND order_partial_return_id=$3 AND kind='RETURN'",[e.shopId,line,source]);
   if(rows.length||actual.rowCount)fail('G10_PACK_TRANSITION_UNEXPECTED_STOCK');
   return null;
  }
  if(rows.length!==1||rows[0].delta!==want)fail('G10_PACK_TRANSITION_STOCK_RECEIPT_INVALID');
  return rows[0];
 };
 const returnMovement=await movement('RETURN',e.originalLineId,input.returnId,e.originalProductId,e.restockable?oldCount:0);
 const replacementMovement=await movement('SALE',input.replacementLineId,delivered[0].handover_line_id,e.replacementProductId,-newCount);
 return {original:e.original,replacement:e.replacement,returned,delivered,returnMovement,replacementMovement,locationId:e.locationId};
}
