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
type Group=Readonly<{id:string;factor:number;units:readonly string[]}>;
const trustedEvidence=new WeakSet<object>();
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
type Evidence=Readonly<{
  tx:PoolClient;xid:string;shopId:string;actorId:string;originalInvoiceId:string;originalLineId:string;
  locationId:string;branchId:string;originalProductId:string;replacementProductId:string;
  original:readonly Group[];replacement:readonly Group[];restockable:boolean;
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
 const seal=(groups:Group[]):readonly Group[]=>Object.freeze(groups.map(g=>Object.freeze({
  id:g.id,factor:g.factor,units:Object.freeze([...g.units])
 })));
 // The SQL-verified same-tx witness is private, unforgeable and immutable;
 // callers must not replace selected identities or switch return conditions
 // after the authenticated stock/serial locks have been acquired.
 const evidence=Object.freeze({
  tx,xid,shopId:shop,actorId:actor.id,originalInvoiceId:input.originalInvoiceId,originalLineId:line.id,
  locationId:line.source_location_id,branchId:ctx!.issueBranchId,originalProductId:line.product_id,
  replacementProductId:input.replacementProductId,original:seal(original),replacement:seal(replacement),
  restockable:input.restockable
 });
 trustedEvidence.add(evidence);
 return evidence;
}

type CostRow={id:string;kind:string;physical_base:string;on_hand_before:string;on_hand_after:string;
  asset_before:string;asset_after:string;unknown_before:string;unknown_after:string;
  cost_minor:string|null;unknown_reason:string|null;source_evidence:unknown};
const exactMinor=(v:unknown):bigint=>{
 if(typeof v!=='string'||!/^(0|[1-9][0-9]*)$/.test(v))fail('G10_PACK_COST_INVALID');
 return BigInt(v as string);
};
/** The original immutable valuation trigger, not a current catalog unit cost,
 * proves both physical asset changes. A missing/unknown sidecar is a HOLD. */
async function provePackMovementCostTx(tx:PoolClient,shop:string,movementId:string,kind:'SALE'|'RETURN',expectedPieces:number,xid:string){
 const rows=(await tx.query<CostRow>(`
 SELECT e.id,e.kind,e.physical_base::text,e.on_hand_before::text,e.on_hand_after::text,
 e.asset_before::text,e.asset_after::text,e.unknown_before::text,e.unknown_after::text,
 e.cost_minor::text,e.unknown_reason,e.source_evidence
 FROM stock_movements m JOIN cogs_stock_events e ON e.shop_id=m.shop_id
  AND e.stock_movement_id=m.id AND e.product_id=m.product_id AND e.invoice_line_id=m.invoice_line_id AND e.kind=m.kind
 WHERE m.shop_id=$1 AND m.id=$2 AND m.kind=$3 AND m.delta_pieces=$4
 AND m.xmin::text=$5
 `,[shop,movementId,kind,expectedPieces,xid])).rows;
 const e=rows[0];
 // COGS AFTER trigger uses a private exception subtransaction: its row xmin may
 // differ from the parent movement's xid. The immutable exact FK + movement
 // current-xid is the required proof; never compare the sidecar's xmin.
 if(rows.length!==1||!e||e.unknown_reason!==null||
 e.unknown_before!=='0'||e.unknown_after!=='0'||e.cost_minor===null||
 BigInt(e.physical_base)!==BigInt(expectedPieces)||
 BigInt(e.on_hand_after)-BigInt(e.on_hand_before)!==BigInt(expectedPieces)||
 !Array.isArray(e.source_evidence)||!e.source_evidence.length||
 (e.source_evidence as unknown[]).length>500||
 (e.source_evidence as unknown[]).some(s=>{
   if(!s||typeof s!=='object')return true;
   const r=s as Record<string,unknown>;
   return !['VERIFIED_RECEIPT','APPROVED_OPENING'].includes(String(r.kind))||
    typeof r.referenceId!=='string'||!/^[0-9a-f-]{36}$/i.test(r.referenceId)||
    typeof r.sourceVersion!=='string'||!r.sourceVersion.trim();
 }))fail('G10_PACK_COST_SOURCE_UNPROVEN');
 const delta=BigInt(e.asset_after)-BigInt(e.asset_before);
 const cost=exactMinor(e.cost_minor);
 if(delta!==(kind==='RETURN'?cost:-cost))fail('G10_PACK_COST_ASSET_DELTA_INVALID');
 return {evidenceId:e.id,costMinor:cost.toString(),sourceCount:(e.source_evidence as unknown[]).length};
}
/** Original invoice SALE and all cumulative physical returns must reconcile.
 * Multiple old partial receipts can exist, but cost is never recovered twice. */
async function proveOriginalPackCostBoundTx(tx:PoolClient,e:Evidence){
 const rows=(await tx.query<{sold_base:string;sold_cost:string;sold_n:string;valid_sales:boolean;
 returned_base:string;returned_cost:string;returned_n:string;valid_returns:boolean}>(`
 SELECT
 (SELECT coalesce(sum(-m.delta_pieces),0)::text FROM stock_movements m WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='SALE') AS sold_base,
 (SELECT coalesce(sum(c.cost_minor),0)::text FROM stock_movements m JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id AND c.kind='SALE'
   WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='SALE') AS sold_cost,
 (SELECT count(*)::text FROM stock_movements m WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='SALE') AS sold_n,
 (SELECT coalesce(bool_and(c.id IS NOT NULL AND c.cost_minor IS NOT NULL AND c.unknown_reason IS NULL AND c.unknown_before=0 AND c.unknown_after=0 AND
  c.physical_base=m.delta_pieces AND c.on_hand_before=m.before_pieces AND c.on_hand_after=m.after_pieces AND
  c.asset_before-c.asset_after=c.cost_minor AND jsonb_array_length(c.source_evidence)>0),false)
  FROM stock_movements m LEFT JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id AND c.kind='SALE'
  WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='SALE') AS valid_sales,
 (SELECT coalesce(sum(m.delta_pieces),0)::text FROM stock_movements m WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='RETURN') AS returned_base,
 (SELECT coalesce(sum(c.cost_minor),0)::text FROM stock_movements m JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id AND c.kind='RETURN'
  WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='RETURN') AS returned_cost,
 (SELECT count(*)::text FROM stock_movements m WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='RETURN') AS returned_n,
 (SELECT coalesce(bool_and(c.id IS NOT NULL AND c.cost_minor IS NOT NULL AND c.unknown_reason IS NULL AND c.unknown_before=0 AND c.unknown_after=0 AND
  c.physical_base=m.delta_pieces AND c.on_hand_before=m.before_pieces AND c.on_hand_after=m.after_pieces AND
  c.asset_after-c.asset_before=c.cost_minor AND jsonb_array_length(c.source_evidence)>0),true)
  FROM stock_movements m LEFT JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id AND c.kind='RETURN'
  WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='RETURN') AS valid_returns
 `,[e.shopId,e.originalLineId])).rows;
 const p=rows[0];
 if(!p||!p.valid_sales||!p.valid_returns||BigInt(p.sold_n)<1n||BigInt(p.sold_base)<BigInt(e.original.reduce((n,g)=>n+g.factor,0))||
 BigInt(p.returned_base)>BigInt(p.sold_base)||BigInt(p.returned_cost)>BigInt(p.sold_cost))fail('G10_PACK_ORIGINAL_COST_BOUND_INVALID');
 return {originalSoldCostMinor:p.sold_cost,originalRecoveredCostMinor:p.returned_cost,
  originalNetPhysicalCostMinor:(BigInt(p.sold_cost)-BigInt(p.returned_cost)).toString()};
}

/** Exact physical receipts from the original writers, never inferred from totals.
 * This verifier only works with the locked evidence object in the SAME client.
 * Money, allocation, warranty and COMMIT certification remain separate. */
export async function proveG10PackTransitionTx(tx:PoolClient,e:Evidence,input:{returnId:string;replacementInvoiceId:string;replacementLineId:string}){
 if(!trustedEvidence.has(e)||tx!==e.tx||input.replacementInvoiceId===e.originalInvoiceId||
  (await tx.query<{xid:string}>('SELECT pg_current_xact_id()::text AS xid')).rows[0]?.xid!==e.xid)
  fail('G10_PACK_TRANSITION_TRANSACTION_REQUIRED');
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
 const returnCost=returnMovement?await provePackMovementCostTx(tx,e.shopId,returnMovement.id,'RETURN',oldCount,e.xid):null;
 const replacementCost=await provePackMovementCostTx(tx,e.shopId,replacementMovement!.id,'SALE',-newCount,e.xid);
 const originalCostBound=await proveOriginalPackCostBoundTx(tx,e);
 return {original:e.original,replacement:e.replacement,returned,delivered,returnMovement,replacementMovement,returnCost,replacementCost,originalCostBound,locationId:e.locationId};
}
