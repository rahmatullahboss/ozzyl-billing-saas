/** GL05AC — tracked original COGS source admission preflight, strictly READ-ONLY.
 * This does not grant any journal writer or infer an original accounting entry.
 * Every handover must map to one stock SALE and one matching G16 location event.
 * Prior immutable original COGS evidence is independently verified in
 * gl-return-cogs-source.ts, NOT from the mutable catalog WAC.
 */
import type {PoolClient} from 'pg';
import type {SaleProof} from './gl-return-cogs-source.js';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nonnegative=/^(0|[1-9][0-9]*)$/;
const MAX=9007199254740991n;
const utcSale=/^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]\.[0-9]{6}Z$/;
const num=(v:unknown):bigint|null=>
 typeof v==='string'&&nonnegative.test(v)&&BigInt(v)<=MAX?BigInt(v):null;

export type TrackedOriginalLine={
 lineId:string;productId:string|null;quantity:string;delivered:string;
 lineEligible:boolean;handoverCount:string;handoverPieces:string;
 verifiedHandoverCount:string;saleCount:string;salePieces:string;
};
export type TrackedOriginalHeader={
 exists:boolean;trackedOrder:boolean|null;status:string|null;
 voided:boolean;lineCount:string;invoiceTotalMinor:string|null;
 invoicePaidMinor:string|null;recordedPaymentMinor:string|null;
 badPaymentCount:string;returnDocumentCount:string;
};
export type TrackedOriginalAssessment={
 mode:'TRACKED_ORIGINAL_COGS_PREFLIGHT_READ_ONLY';
 status:'PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED'|'BLOCKED'|'NOT_TRACKED';
 invoiceId:string;lineCount:string;handoverCount:string;
 handoverPieces:string;physicalSaleEvents:number;
 historicalCostMinor:string|null;
 blockers:string[];originalInvoiceJournalAvailable:false;
 trackedOriginalCogsWriterAvailable:false;canPostJournal:false;
};

/** Validating the entire line scope avoids partial or phantom COGS.
 * Amount is physical historical COGS only, never sales revenue or net refund.
 * Even a positive result is not proof of already booked original accounting.
 */
export function assessTrackedOriginalSource(invoiceId:string,head:TrackedOriginalHeader,
 lines:readonly TrackedOriginalLine[],sales:readonly SaleProof[]):TrackedOriginalAssessment{
 const blockers=new Set<string>();
 const tracked=head.exists&&head.trackedOrder===true;
 if(!uuid.test(invoiceId)||!head.exists)blockers.add('TRACKED_ORIGINAL_INVOICE_NOT_FOUND');
 if(head.exists&&head.trackedOrder!==true)blockers.add('TRACKED_ORIGINAL_NOT_TRACKED');
 if(tracked&&(head.status!=='POSTED'||head.voided))
  blockers.add('TRACKED_ORIGINAL_LIFECYCLE_NOT_POSTED');
 const lineCount=num(head.lineCount),gross=num(head.invoiceTotalMinor),
  paid=num(head.invoicePaidMinor),recorded=num(head.recordedPaymentMinor),
  paymentErrors=num(head.badPaymentCount),returns=num(head.returnDocumentCount);
 if(!tracked||lineCount===null||lineCount<1n||lineCount>100n||
  lineCount!==BigInt(lines.length))blockers.add('TRACKED_ORIGINAL_LINE_SCOPE_INCOMPLETE');
 if(gross===null||gross<=0n||paid===null||recorded===null||paid>gross||
  recorded!==paid||paymentErrors!==0n)
  blockers.add('TRACKED_ORIGINAL_PAYMENT_SOURCE_UNRECONCILED');
 if(returns===null||returns!==0n)
  blockers.add('TRACKED_ORIGINAL_CORRECTION_OR_RETURN_PRESENT');
 const seenLines=new Set<string>(),salesByLine=new Map<string,SaleProof[]>();
 let totalCost=0n,handovers=0n,handed=0n;
 for(const sale of sales){
  const bucket=salesByLine.get(sale.invoiceLineId)??[];
  bucket.push(sale);salesByLine.set(sale.invoiceLineId,bucket);
 }
 const seenSales=new Set<string>(),seenEvidence=new Set<string>();
 for(const line of lines){
  const qty=num(line.quantity),delivered=num(line.delivered),
   hCount=num(line.handoverCount),hQty=num(line.handoverPieces),
   verified=num(line.verifiedHandoverCount),
   saleCount=num(line.saleCount),sold=num(line.salePieces);
  if(!uuid.test(line.lineId)||seenLines.has(line.lineId)||
   !uuid.test(line.productId??''))blockers.add('TRACKED_ORIGINAL_DUPLICATE_OR_INVALID_LINE');
  seenLines.add(line.lineId);
  if(!line.lineEligible||qty===null||qty<1n||qty>1000000000n||
   delivered!==qty||hCount===null||hCount<1n||hCount>500n||
   hQty!==qty||verified!==hCount||saleCount!==hCount||sold!==qty)
   blockers.add('TRACKED_ORIGINAL_HANDOVER_OR_SALE_MISMATCH');
  const lineSales=salesByLine.get(line.lineId)??[];
  if(saleCount!==BigInt(lineSales.length))blockers.add('TRACKED_ORIGINAL_UNMAPPED_STOCK_SALE');
  let physical=0n;
  for(const s of lineSales){
   const movement=num(s.deltaPieces.startsWith('-')?s.deltaPieces.slice(1):null),
    physicalBefore=num(s.beforePieces),physicalAfter=num(s.afterPieces),
    cost=num(s.costMinor),before=num(s.assetBefore),after=num(s.assetAfter),
    uBefore=num(s.unknownBefore),uAfter=num(s.unknownAfter);
   if(seenSales.has(s.id)||(s.evidenceId!==null&&seenEvidence.has(s.evidenceId))||
    !uuid.test(s.id)||s.productId!==line.productId||
    !s.sourceProven||!s.evidenceId||!uuid.test(s.evidenceId)||
    !s.deltaPieces.startsWith('-')||movement===null||movement===0n||
    physicalBefore===null||physicalAfter===null||
    physicalBefore-physicalAfter!==movement||
    typeof s.saleAt!=='string'||!utcSale.test(s.saleAt)||
    Number.isNaN(Date.parse(s.saleAt))||
    new Date(s.saleAt).toISOString().slice(0,19)!==s.saleAt.slice(0,19)||
    cost===null||cost===0n||before===null||after===null||
    before-after!==cost||uBefore!==0n||uAfter!==0n||
    !Array.isArray(s.sourceEvidence)||s.sourceEvidence.length<1)
    blockers.add('TRACKED_ORIGINAL_COGS_EVIDENCE_UNVERIFIED');
   seenSales.add(s.id);
   if(s.evidenceId)seenEvidence.add(s.evidenceId);
   physical+=movement??0n;totalCost+=cost??0n;
   if(totalCost>MAX)blockers.add('TRACKED_ORIGINAL_COST_OVERFLOW');
  }
  if(qty!==null&&physical!==qty)
   blockers.add('TRACKED_ORIGINAL_SALE_QUANTITY_NOT_RECONCILED');
  handovers+=hCount??0n;handed+=hQty??0n;
 }
 if(salesByLine.size!==seenLines.size||sales.some(s=>!seenLines.has(s.invoiceLineId))||
  sales.length===0||sales.length>500)
  blockers.add('TRACKED_ORIGINAL_SALE_LINE_COVERAGE_INCOMPLETE');
 if(handovers>500n||handed>MAX)
  blockers.add('TRACKED_ORIGINAL_HANDOVER_SCAN_LIMIT');
 const ready=tracked&&blockers.size===0;
 return {mode:'TRACKED_ORIGINAL_COGS_PREFLIGHT_READ_ONLY',
  status:!head.exists||head.trackedOrder===false?'NOT_TRACKED':
   ready?'PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED':'BLOCKED',
  invoiceId,lineCount:head.lineCount,handoverCount:handovers.toString(),
  handoverPieces:handed.toString(),physicalSaleEvents:sales.length,
  historicalCostMinor:ready?totalCost.toString():null,
  blockers:[...blockers],originalInvoiceJournalAvailable:false,
  trackedOriginalCogsWriterAvailable:false,canPostJournal:false};
}

/** Existing Owner scoped repeatable-read source transaction; no journal/table DML.
 * Deliberately limited to simple, fully delivered, single-piece PCS tracked lines.
 * MUS, serial, batch, nonstock, inter-branch and split-delivery complexity
 * requires a separately source-verified accounting writer.
 */
export async function loadTrackedOriginalSourceTx(
 tx:PoolClient,shop:string,invoiceId:string,sales:readonly SaleProof[]
):Promise<TrackedOriginalAssessment>{
 if(!uuid.test(shop)||!uuid.test(invoiceId))throw Error('GL05AC_INVALID_ID');
 const h=await tx.query<{
  id:string;trackedOrder:boolean;status:string;voided:boolean;
  lineCount:string;invoiceTotalMinor:string;invoicePaidMinor:string;
  recordedPaymentMinor:string;badPaymentCount:string;returnDocumentCount:string;
 }>(`SELECT i.id,i.tracked_order AS "trackedOrder",i.status,
  (i.voided_at IS NOT NULL) AS voided,
  (SELECT count(*)::text FROM public.invoice_lines l
    WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id) AS "lineCount",
  i.total_minor::text AS "invoiceTotalMinor",i.paid_minor::text AS "invoicePaidMinor",
  (SELECT COALESCE(sum(p.amount_minor),0)::text FROM public.invoice_payments p
    WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id) AS "recordedPaymentMinor",
  (SELECT count(*)::text FROM public.invoice_payments p
    WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id AND
     (p.amount_minor<=0 OR p.g16_correction_source_payment_id IS NOT NULL
      OR p.g16_correction_paired_payment_id IS NOT NULL)) AS "badPaymentCount",
  ((SELECT count(*) FROM public.refund_records r
    WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
   +(SELECT count(*) FROM public.invoice_order_returns d
    WHERE d.shop_id=i.shop_id AND d.invoice_id=i.id)
   +(SELECT count(*) FROM public.invoice_order_partial_returns d
    WHERE d.shop_id=i.shop_id AND d.invoice_id=i.id))::text AS "returnDocumentCount"
  FROM public.invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shop,invoiceId]);
 const head=h.rows[0];
 const header:TrackedOriginalHeader=head?{
  exists:true,trackedOrder:head.trackedOrder,status:head.status,voided:head.voided,
  lineCount:head.lineCount,invoiceTotalMinor:head.invoiceTotalMinor,
  invoicePaidMinor:head.invoicePaidMinor,recordedPaymentMinor:head.recordedPaymentMinor,
  badPaymentCount:head.badPaymentCount,returnDocumentCount:head.returnDocumentCount
 }:{exists:false,trackedOrder:null,status:null,voided:false,lineCount:'0',
   invoiceTotalMinor:null,invoicePaidMinor:null,recordedPaymentMinor:null,
   badPaymentCount:'0',returnDocumentCount:'0'};
 if(!head||head.trackedOrder!==true)
  return assessTrackedOriginalSource(invoiceId,header,[],[]);
 const lines=await tx.query<TrackedOriginalLine>(`SELECT
  l.id AS "lineId",l.product_id AS "productId",
  l.quantity::text AS quantity,l.delivered_quantity::text AS delivered,
  COALESCE(p.track_stock IS TRUE AND l.requires_delivery IS TRUE
   AND l.unit_code='PCS' AND l.product_id IS NOT NULL
   AND l.source_location_id IS NOT NULL AND l.quantity>0
   AND l.quantity=trunc(l.quantity)
   AND l.delivered_quantity=l.quantity AND l.reserved_pieces=0
   AND l.selling_unit_id IS NULL AND l.selling_factor IS NULL
   AND l.base_stock_units IS NULL AND l.bundle_base_factor IS NULL
   AND l.scale_base_units IS NULL
   AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
       WHERE pc.shop_id=l.shop_id AND pc.product_id=l.product_id)
   AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_units su
       WHERE su.shop_id=l.shop_id AND su.product_id=l.product_id),false) AS "lineEligible",
  (SELECT count(*)::text FROM public.invoice_handover_lines hl
   WHERE hl.shop_id=l.shop_id AND hl.invoice_id=l.invoice_id
    AND hl.invoice_line_id=l.id) AS "handoverCount",
  (SELECT COALESCE(sum(hl.quantity),0)::text FROM public.invoice_handover_lines hl
   WHERE hl.shop_id=l.shop_id AND hl.invoice_id=l.invoice_id
    AND hl.invoice_line_id=l.id) AS "handoverPieces",
  (SELECT count(*)::text FROM public.invoice_handover_lines hl
   JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id
     AND h.id=hl.handover_id AND h.invoice_id=l.invoice_id
   JOIN public.inventory_locations loc ON loc.shop_id=l.shop_id
     AND loc.id=l.source_location_id
   WHERE hl.shop_id=l.shop_id AND hl.invoice_id=l.invoice_id
    AND hl.invoice_line_id=l.id AND hl.quantity>0
    AND h.handover_branch_id=loc.branch_id
    AND (SELECT count(*) FROM public.stock_movements m
     WHERE m.shop_id=hl.shop_id AND m.handover_line_id=hl.id
      AND m.invoice_line_id=l.id AND m.product_id=l.product_id
      AND m.kind='SALE' AND m.delta_pieces=-hl.quantity
      AND m.location_id=l.source_location_id
      AND m.actor_user_id=h.actor_user_id
      AND (SELECT count(*) FROM public.location_stock_events le
       WHERE le.shop_id=m.shop_id AND le.product_id=m.product_id
        AND le.source_kind='HANDOVER' AND le.source_id=hl.id
        AND le.location_id=m.location_id AND le.actor_user_id=h.actor_user_id
        AND le.delta_physical_base=m.delta_pieces
        AND le.delta_reserved_base=m.delta_pieces)=1)=1
   ) AS "verifiedHandoverCount",
  (SELECT count(*)::text FROM public.stock_movements m
   WHERE m.shop_id=l.shop_id AND m.invoice_line_id=l.id
    AND m.kind='SALE') AS "saleCount",
  (SELECT COALESCE(sum(-m.delta_pieces),0)::text FROM public.stock_movements m
   WHERE m.shop_id=l.shop_id AND m.invoice_line_id=l.id
    AND m.kind='SALE') AS "salePieces"
 FROM public.invoice_lines l
 JOIN public.catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
 WHERE l.shop_id=$1 AND l.invoice_id=$2
 ORDER BY l.id LIMIT 101`,[shop,invoiceId]);
 return assessTrackedOriginalSource(invoiceId,header,lines.rows,sales);
}
