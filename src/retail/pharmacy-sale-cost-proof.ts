import type {PoolClient} from 'pg';
import type {CogsPhysicalEvidenceEntry} from './cogs-physical-evidence-audit.js';

type Lot={batchId:string;batchNumber:string;manufacturer:string|null;receiptLineId:string|null;pieces:string;originalBase:string|null;originalCostMinor:string|null;valid:boolean};
type Row={movementId:string;batchId:string|null;batchNumber:string|null;manufacturer:string|null;receiptLineId:string|null;pieces:string|null;originalBase:string|null;originalCostMinor:string|null;valid:boolean;posted:boolean};
const uint=/^(0|[1-9][0-9]*)$/;
const positive=(s:string|null):s is string=>s!==null&&uint.test(s)&&BigInt(s)>0n;
const gcd=(a:bigint,b:bigint):bigint=>{while(b){const t=a%b;a=b;b=t}return a;};
/** Exact rational purchase basis; only the canonical valuation event posts cost. */
export function acquisitionRational(lots:readonly Lot[],sold:bigint){
 if(!lots.length||lots.length>500||new Set(lots.map(l=>l.batchId)).size!==lots.length)return null;
 let base=0n,n=0n,d=1n;
 for(const l of lots){
  if(!l.valid||!positive(l.pieces)||!positive(l.originalBase)||l.originalCostMinor===null||
    !uint.test(l.originalCostMinor)||BigInt(l.pieces)>BigInt(l.originalBase))return null;
  const q=BigInt(l.pieces),b=BigInt(l.originalBase),c=BigInt(l.originalCostMinor);
  base+=q;
  const g=gcd(d,b);
  n=n*(b/g)+c*q*(d/g);d=d/g*b;
  const reduce=gcd(n,d);n/=reduce;d/=reduce;
 }
 if(base!==sold)return null;
 return {numeratorMinor:n.toString(),denominator:d.toString(),roundedComparisonMinor:((2n*n+d)/(2n*d)).toString()};
}
/** Optional owner-only finance projection for original medicine SALE movements.
 * It never changes WAC, lot balances or financial transactions. */
export async function loadPharmacySaleCostProof(tx:PoolClient,shop:string,product:string,entries:readonly CogsPhysicalEvidenceEntry[]){
 const ids=entries.filter(e=>e.movementKind==='SALE').map(e=>e.movementId);
 if(!ids.length)return null;
 const ready=(await tx.query<{ready:boolean}>(`SELECT to_regclass('public.pharmacy_original_grn_cost_evidence') IS NOT NULL
 AND to_regclass('public.pharmacy_product_controls') IS NOT NULL AS ready`)).rows[0]?.ready;
 if(!ready)return null;
 const rows=(await tx.query<Row>(`
 SELECT m.id AS "movementId",b.id AS "batchId",b.batch_number AS "batchNumber",
   c.manufacturer_snapshot AS manufacturer,c.purchase_receipt_line_id AS "receiptLineId",
   e.pieces::text,c.original_base::text AS "originalBase",c.original_cost_minor::text AS "originalCostMinor",
   COALESCE(e.kind='SALE' AND e.product_id=m.product_id AND e.saleable_delta=-e.pieces
    AND e.quarantine_delta=0 AND e.original_sale_event_id IS NULL AND b.product_id=m.product_id
    AND c.product_id=m.product_id AND c.purchase_receipt_line_id=b.purchase_receipt_line_id
    AND pol.id IS NOT NULL AND c.original_base=l.received_base_units
    AND c.original_cost_minor=l.received_cost_minor
    AND c.original_base>=e.pieces AND c.original_cost_minor>=0
    AND (SELECT count(*) FROM pharmacy_original_grn_cost_evidence x WHERE x.shop_id=c.shop_id AND x.batch_id=c.batch_id)=1
    AND (SELECT sum(x.pieces) FROM pharmacy_batch_events x WHERE x.shop_id=e.shop_id AND x.batch_id=e.batch_id AND x.kind='SALE')
      <=c.original_base + COALESCE((SELECT sum(x.pieces) FROM pharmacy_batch_events x WHERE x.shop_id=e.shop_id AND x.batch_id=e.batch_id AND x.kind='QUARANTINE_RETURN'),0),false) AS valid,
   COALESCE(v.kind='SALE' AND v.product_id=m.product_id AND v.invoice_line_id=m.invoice_line_id
    AND v.physical_base=m.delta_pieces AND v.on_hand_before=m.before_pieces AND v.on_hand_after=m.after_pieces
    AND v.unknown_before=0 AND v.unknown_after=0 AND v.unknown_reason IS NULL AND v.cost_minor>=0
    AND v.asset_before-v.asset_after=v.cost_minor,false) AS posted
 FROM stock_movements m
 JOIN pharmacy_product_controls p ON p.shop_id=m.shop_id AND p.product_id=m.product_id
 LEFT JOIN pharmacy_batch_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id AND e.kind='SALE'
 LEFT JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id AND b.product_id=e.product_id
 LEFT JOIN pharmacy_original_grn_cost_evidence c ON c.shop_id=b.shop_id AND c.batch_id=b.id
 LEFT JOIN purchase_receipt_lines l ON l.shop_id=c.shop_id AND l.id=c.purchase_receipt_line_id
   AND l.order_id=c.order_id AND l.product_id=c.product_id
 LEFT JOIN purchase_order_lines pol ON pol.shop_id=l.shop_id
   AND pol.id=l.purchase_order_line_id AND pol.purchase_order_id=l.order_id
   AND pol.product_id=l.product_id
   AND l.received_pack_quantity*pol.base_units_per_pack=l.received_base_units
   AND l.received_cost_minor=ROUND(l.received_pack_quantity*pol.unit_cost_minor)
 LEFT JOIN cogs_stock_events v ON v.shop_id=m.shop_id AND v.stock_movement_id=m.id
 WHERE m.shop_id=$1 AND m.product_id=$2 AND m.id=ANY($3::uuid[]) AND m.kind='SALE'
 ORDER BY m.id,e.id LIMIT 5001`,[shop,product,ids])).rows;
 if(rows.length>5000)return {state:'TOO_LARGE' as const,movements:[]};
 const grouped=new Map<string,Row[]>();
 for(const row of rows){const list=grouped.get(row.movementId)??[];list.push(row);grouped.set(row.movementId,list)}
 return {state:'COMPLETE_SCAN' as const,movements:entries.filter(e=>grouped.has(e.movementId)).map(e=>{
  const found=grouped.get(e.movementId)!;
  const lots:Lot[]=found.filter(r=>r.batchId!==null).map(r=>({batchId:r.batchId!,batchNumber:r.batchNumber!,
    manufacturer:r.manufacturer,receiptLineId:r.receiptLineId,pieces:r.pieces!,originalBase:r.originalBase,
    originalCostMinor:r.originalCostMinor,valid:r.valid}));
  // A mathematically valid lot price is not a VERIFIED acquisition report
   // when another original PURCHASE source in the WAC pool is malformed.
   // One invalid imported COGS event invalidates the entire sale proof.
   const acquisition=e.inventoryAssetDeltaVerified
     ?acquisitionRational(lots,-BigInt(e.movementBase)):null;
  const posted=found.every(r=>r.posted)&&e.inventoryAssetDeltaVerified?e.verifiedPhysicalCostMinor:null;
  return {movementId:e.movementId,originalSoldBase:String(-BigInt(e.movementBase)),lots,
    acquisition,postedWacMinor:posted,roundedAcquisitionMinusWacMinor:acquisition&&posted!==null?
     (BigInt(acquisition.roundedComparisonMinor)-BigInt(posted)).toString():null,
    acquisitionBasis:'ORIGINAL_GRN_RATIONAL_NOT_POSTED_COGS' as const,postedCostBasis:'ORIGINAL_SHOP_MOVING_WAC' as const};
 })};
}
