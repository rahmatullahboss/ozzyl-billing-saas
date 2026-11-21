import type {PoolClient} from 'pg';
import {verifiedGrossMargin,summarizeVerifiedMarginPage,invalidateVerifiedMargin,type MarginInvoiceEvidence} from './ri06-verified-gross-margin.js';
import {allocateVerifiedProductMargin,summarizeVerifiedProductsOnPage} from './ri06-product-margin.js';
import {isUnitCode,quantityToBaseUnits} from '../../shared/quantity-units.js';

const MAX_PAGE_ROWS=25;
const MAX_JOIN_ROWS=5000;
export type MarginWindowDays=30|60|90;
type MarginSourceScanDays=MarginWindowDays|180;
export type MarginScanCursor=Readonly<{issuedAt:string;invoiceId:string}>;
/** Internal 180-day scan only; HTTP pagination still uses bounded page+offset. */
export type MarginInternalScan=Readonly<{totalInvoices:string;cursor:MarginScanCursor|null}>;
type InvoiceRow={
 id:string;invoice_no:string;created_at:Date|string;status:string;
 original_minor:string;discount_minor:string;tax_minor:string;tax_total_minor:string|null;credit_minor:string;refunded_minor:string;
 actual_refunded_minor:string;internal_credit_released_minor:string;
};
type LineRow={invoice_id:string;id:string;line_no:number;product_id:string|null;description:string;
 tracked:boolean;pending:boolean;quantity:string;unit_code:string;
 original_line_gross_minor:string;partial_credit_minor:string};
type EventRow={id:string;invoice_line_id:string;kind:string;delta_pieces:string;
 movement_product_id:string|null;evidence_product_id:string|null;evidence_line_id:string|null;
 evidence_id:string|null;cost_minor:string|null;unknown_reason:string|null;
 source_evidence:unknown};
const mapDays=(days:number):MarginSourceScanDays=>{
 if(days!==30&&days!==60&&days!==90&&days!==180)throw Error('RI06_INVALID_WINDOW');
 return days;
};

/** Bounded read-only tenant-scoped query. Authorization & RLS must be provided
 * by the caller's REPEATABLE READ read-only scopedTx.
 * A missing original physical cost or pending delivery never becomes zero cost.
 */
export async function loadVerifiedMarginPage(
 tx:PoolClient,shopId:string,windowDays:number,page:number,limit:number,
 scan?:MarginInternalScan,branchPeriod?:Readonly<{branchId:string;from:string;to:string}>){
 const days=mapDays(windowDays);
 if(branchPeriod&&scan)throw Error('RI06_INVALID_BRANCH_SCAN');
 const periodMeta=branchPeriod?{branchId:branchPeriod.branchId,from:branchPeriod.from,to:branchPeriod.to}:{};
 const reportDays=branchPeriod?(Date.parse(branchPeriod.to)-Date.parse(branchPeriod.from))/86400000+1:days;
 if(!Number.isSafeInteger(page)||page<1||page>10000||
    !Number.isSafeInteger(limit)||limit<1||limit>MAX_PAGE_ROWS)
  throw Error('RI06_INVALID_PAGINATION');
 const cutoff=branchPeriod?"($2::date::timestamp AT TIME ZONE 'Asia/Dhaka')":"((transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date" +
    " - ($2::int-1))::timestamp AT TIME ZONE 'Asia/Dhaka'";
 const exclusiveUpper=branchPeriod?"(($3::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')":"(((transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date + 1)"+
    "::timestamp AT TIME ZONE 'Asia/Dhaka')";
 const scope=branchPeriod?[shopId,branchPeriod.from,branchPeriod.to,branchPeriod.branchId]:[shopId,days];
 if(scan){
   if(days!==180||!/^(0|[1-9]\d*)$/.test(scan.totalInvoices)||
      (scan.cursor!==null&&(!scan.cursor.invoiceId||
       !Number.isFinite(new Date(scan.cursor.issuedAt).getTime()))))
     throw Error('RI06_INVALID_SCAN_CURSOR');
 }
 const count=scan?{rows:[{n:scan.totalInvoices}]}:await tx.query<{n:string}>(
   'SELECT count(*)::text n FROM invoices WHERE shop_id=$1 AND created_at>='+cutoff+
   ' AND created_at<'+exclusiveUpper+' AND created_at<=transaction_timestamp()'+
   (branchPeriod?' AND issue_branch_id=$4::uuid':''),scope);
 const q=await tx.query<InvoiceRow>(
   "SELECT i.id,i.invoice_no::text,i.created_at,i.status,"+
   " i.total_minor::text AS original_minor,i.discount_minor::text AS discount_minor,"+
   " COALESCE(t.tax_minor,0)::text AS tax_minor,"+
   " t.total_minor::text AS tax_total_minor,"+
   " (COALESCE((SELECT SUM(r.credit_minor::numeric) FROM invoice_order_returns r"+
   " WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)"+
   " +COALESCE((SELECT SUM(p.credit_minor::numeric) FROM invoice_order_partial_returns p"+
   " WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id),0))::text AS credit_minor,"+
   " COALESCE((SELECT SUM(f.amount_minor::numeric) FROM refund_records f"+
   " WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id),0)::text AS refunded_minor,"+
   " COALESCE((SELECT SUM(f.amount_minor::numeric) FROM refund_records f"+
   " WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id"+
   " AND f.method<>'EXCHANGE_CREDIT'),0)::text AS actual_refunded_minor,"+
   " COALESCE((SELECT SUM(f.amount_minor::numeric) FROM refund_records f"+
   " WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id"+
   " AND f.method='EXCHANGE_CREDIT'),0)::text AS internal_credit_released_minor"+
   " FROM invoices i"+
   " LEFT JOIN invoice_tax_snapshots t ON t.shop_id=i.shop_id AND t.invoice_id=i.id"+
   " WHERE i.shop_id=$1 AND i.created_at>="+cutoff+
   " AND i.created_at<"+exclusiveUpper+
   " AND i.created_at<=transaction_timestamp()"+
   (branchPeriod?" AND i.issue_branch_id=$4::uuid":"")+
   (scan?" AND ($3::timestamptz IS NULL OR (i.created_at,i.id)<($3::timestamptz,$4::uuid))":"")+
   (scan?" ORDER BY i.created_at DESC,i.id DESC LIMIT $5":
     " ORDER BY i.created_at DESC,i.id DESC LIMIT $"+(scope.length+1)+" OFFSET $"+(scope.length+2)),
   scan?[...scope,scan.cursor?.issuedAt??null,scan.cursor?.invoiceId??null,limit]:
     [...scope,limit,(page-1)*limit]);
 const ids=q.rows.map(r=>r.id);
 if(!ids.length)return {
   shopId,windowDays:reportDays,page,limit,totalInvoices:count.rows[0].n,...periodMeta,
   reportWindowBasis:'INVOICE_ISSUED_AT_DHAKA_DAY' as const,
   returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT' as const,
   collectionIncluded:false as const,
   ...summarizeVerifiedMarginPage([]),
   ...summarizeVerifiedProductsOnPage([],{netRevenueMinor:'0',netPhysicalCogsMinor:'0',grossMarginMinor:'0'}),
   ...(scan?{scanCursor:null}:{}),invoices:[]
 };
 const lines=await tx.query<LineRow>(
   "SELECT l.invoice_id,l.id,l.line_no,l.product_id,l.description,"+
   " (l.product_id IS NOT NULL AND p.track_stock=true) AS tracked,"+
   " (l.requires_delivery=true AND l.delivered_quantity<l.quantity) AS pending,"+
   " l.quantity::text,l.unit_code,l.total_minor::text AS original_line_gross_minor,"+
   " COALESCE((SELECT SUM(prl.credit_minor::numeric) FROM invoice_order_partial_return_lines prl"+
   " WHERE prl.shop_id=l.shop_id AND prl.invoice_id=l.invoice_id"+
   " AND prl.invoice_line_id=l.id),0)::text AS partial_credit_minor"+
   " FROM invoice_lines l"+
   " LEFT JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id"+
   " WHERE l.shop_id=$1 AND l.invoice_id=ANY($2::uuid[])"+
   " ORDER BY l.invoice_id,l.line_no,l.id LIMIT $3",[shopId,ids,MAX_JOIN_ROWS+1]);
 if(lines.rowCount!==null&&lines.rowCount>MAX_JOIN_ROWS)
   throw Error('RI06_INCOMPLETE_LINE_SCAN');
 const events=await tx.query<EventRow>(
   "SELECT m.id,m.invoice_line_id,m.kind,m.delta_pieces::text,"+
   " m.product_id AS movement_product_id,e.product_id AS evidence_product_id,"+
   " e.invoice_line_id AS evidence_line_id,"+
   " e.id AS evidence_id,e.cost_minor::text,e.unknown_reason,e.source_evidence"+
   " FROM stock_movements m"+
   " JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id"+
   " LEFT JOIN cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id"+
   " WHERE m.shop_id=$1 AND l.invoice_id=ANY($2::uuid[])"+
   " AND m.kind IN ('SALE','RETURN')"+
   " ORDER BY l.invoice_id,m.id LIMIT $3",[shopId,ids,MAX_JOIN_ROWS+1]);
 if(events.rowCount!==null&&events.rowCount>MAX_JOIN_ROWS)
   throw Error('RI06_INCOMPLETE_EVENT_SCAN');
 const linesByInvoice=new Map<string,LineRow[]>();
 const invoiceByLine=new Map<string,string>();
 for(const row of lines.rows){
   invoiceByLine.set(row.id,row.invoice_id);
   const arr=linesByInvoice.get(row.invoice_id)??[];
   arr.push(row);linesByInvoice.set(row.invoice_id,arr);
 }
 const lineById=new Map(lines.rows.map(row=>[row.id,row]));
 const eventsByInvoice=new Map<string,EventRow[]>();
 for(const evt of events.rows){
   const id=invoiceByLine.get(evt.invoice_line_id);
   if(!id)throw Error('RI06_EVENT_LINE_SCOPE_MISMATCH');
   const arr=eventsByInvoice.get(id)??[];
   arr.push(evt);eventsByInvoice.set(id,arr);
 }
 const previews=q.rows.map(invoice=>{
   const invoiceLines=linesByInvoice.get(invoice.id)??[];
   const invoiceEvents=eventsByInvoice.get(invoice.id)??[];
   const soldBase=new Map<string,bigint>();
    const returnedBase=new Map<string,bigint>();
   let saleEvents=0,saleCost=0,verifiedSale=0,saleMinor=0n;
   let returnEvents=0,returnCost=0,verifiedReturn=0,returnMinor=0n;
   const saleCostByLine=new Map<string,bigint>();
   const returnCostByLine=new Map<string,bigint>();
   for(const evt of invoiceEvents){
     const isSale=evt.kind==='SALE';
     if(isSale){
       soldBase.set(evt.invoice_line_id,(soldBase.get(evt.invoice_line_id)??0n)-BigInt(evt.delta_pieces));
       saleEvents++;
     }
     else {
        returnedBase.set(evt.invoice_line_id,
          (returnedBase.get(evt.invoice_line_id)??0n)+BigInt(evt.delta_pieces));
        returnEvents++;
      }
     if(evt.evidence_id!==null && evt.cost_minor!==null){
       const cost=BigInt(evt.cost_minor);
       if(isSale){
         saleCost++;saleMinor+=cost;
         saleCostByLine.set(evt.invoice_line_id,(saleCostByLine.get(evt.invoice_line_id)??0n)+cost);
       }else{
         returnCost++;returnMinor+=cost;
         returnCostByLine.set(evt.invoice_line_id,(returnCostByLine.get(evt.invoice_line_id)??0n)+cost);
       }
       // A known cost must cite its original approved opening/receipt evidence,
       // and must have a valid physical stock direction and no unknown reason.
       const sources=evt.source_evidence;
       const line=lineById.get(evt.invoice_line_id);
       const provenanceMatchesLine=!!line&&line.product_id!==null&&
         evt.movement_product_id===line.product_id&&
         evt.evidence_product_id===line.product_id&&
         evt.evidence_line_id===line.id;
       const sourceBacked=provenanceMatchesLine&&evt.unknown_reason===null &&
         Array.isArray(sources)&&sources.length>0 &&
         sources.every(s=>s&&typeof s==='object'&&
           ['APPROVED_OPENING','VERIFIED_RECEIPT'].includes((s as {kind?:string}).kind??'')&&
           typeof (s as {referenceId?:unknown}).referenceId==='string'&&
            (s as {referenceId:string}).referenceId.trim().length>0&&
            typeof (s as {sourceVersion?:unknown}).sourceVersion==='string'&&
            (s as {sourceVersion:string}).sourceVersion.trim().length>0) &&
         (/^-\d+$/.test(evt.delta_pieces)===isSale);
       if(sourceBacked){if(isSale)verifiedSale++;else verifiedReturn++;}
     }
   }
   // Require every original sale line's ENTIRE physical quantity to be
   // accounted for. One incomplete handover or partial stock exit is UNKNOWN.
   const fullSoldLineCount=invoiceLines.filter(line=>{
     if(!isUnitCode(line.unit_code))return false;
     try{return soldBase.get(line.id)===BigInt(quantityToBaseUnits(line.quantity,line.unit_code));}
     catch{return false;}
   }).length;
   const overReturnedLineCount=invoiceLines.filter(line=>{
      const sold=soldBase.get(line.id)??0n;
      const returned=returnedBase.get(line.id)??0n;
      return sold<0n||returned<0n||returned>sold;
    }).length;
    // Invoice-level sum alone cannot detect cost recovered from the wrong
    // line (e.g. line A over-recovered while line B has unused sale cost).
    // Reject that inconsistency even if total recovered COGS <= total COGS.
    const overRecoveredLineCount=invoiceLines.filter(line=>
      (returnCostByLine.get(line.id)??0n)>(saleCostByLine.get(line.id)??0n)
    ).length;
    const evidence:MarginInvoiceEvidence={
     invoiceId:invoice.id,invoiceNumber:invoice.invoice_no,
     issuedAt:new Date(invoice.created_at).toISOString(),status:invoice.status,
     originalBilledMinor:invoice.original_minor,taxMinor:invoice.tax_minor,
     taxSnapshotTotalMinor:invoice.tax_total_minor,creditMinor:invoice.credit_minor,
     refundedMinor:invoice.refunded_minor,
     lineCount:invoiceLines.length,
     untrackedLineCount:invoiceLines.filter(x=>!x.tracked).length,
     pendingDeliveryLineCount:invoiceLines.filter(x=>x.pending).length,
     soldLineCount:fullSoldLineCount,saleEventCount:saleEvents,saleCostEventCount:saleCost,
     verifiedSaleCostEventCount:verifiedSale,saleCostMinor:saleMinor.toString(),
     returnEventCount:returnEvents,returnCostEventCount:returnCost,
     verifiedReturnCostEventCount:verifiedReturn,returnCostMinor:returnMinor.toString(),
      overReturnedLineCount,overRecoveredLineCount
   };
   // G10 EXCHANGE_CREDIT is a refund balance offset, NOT a physical refund.
   // Margin subtracts immutable original return credit once; never subtract
   // paired internal payment/refund as an additional revenue or COGS event.
   // Historical read-only mock fixtures predate this additive projection.
   // Actual PG query above always selects both columns; a legacy fixture
   // without them represents zero internal allocations, not a second refund.
   const actualRefund=BigInt(invoice.actual_refunded_minor??invoice.refunded_minor);
   const internalReleased=BigInt(invoice.internal_credit_released_minor??'0');
   if(actualRefund<0n||internalReleased<0n||
      actualRefund+internalReleased!==BigInt(invoice.refunded_minor)||
      internalReleased>BigInt(invoice.credit_minor))
     throw Error('RI06_EXCHANGE_RECONCILIATION_FAILED');
   const invoiceMargin={...verifiedGrossMargin(evidence),
     actualRefundRecordedMinor:actualRefund.toString(),
     internalCreditReleasedMinor:internalReleased.toString(),
     noncashExcludedFromMargin:true as const};
   if(invoiceMargin.coverage!=='KNOWN')return {invoice:invoiceMargin,products:[]};
   const allocation=allocateVerifiedProductMargin({
     invoiceTotalMinor:invoice.original_minor,invoiceDiscountMinor:invoice.discount_minor,
     invoiceTaxMinor:invoice.tax_minor,invoiceReturnCreditMinor:invoice.credit_minor,
     invoiceMargin,lines:invoiceLines.map(line=>({
       invoiceLineId:line.id,lineNo:line.line_no,productId:line.product_id,
       description:line.description,originalLineGrossMinor:line.original_line_gross_minor,
       partialReturnCreditMinor:line.partial_credit_minor,
       verifiedSaleCogsMinor:(saleCostByLine.get(line.id)??0n).toString(),
       verifiedRecoveredCogsMinor:(returnCostByLine.get(line.id)??0n).toString()
     }))
   });
   return allocation.coverage==='KNOWN'
     ?{invoice:invoiceMargin,products:allocation.products}
     :{invoice:invalidateVerifiedMargin(invoiceMargin),products:[]};
 });
 const summary=summarizeVerifiedMarginPage(previews.map(x=>x.invoice));
 const products=summarizeVerifiedProductsOnPage(previews.map(x=>x.products),
   summary.verifiedOnlyTotalsOnPage);
 return {
   shopId,windowDays:reportDays,page,limit,totalInvoices:count.rows[0].n,...periodMeta,
   reportWindowBasis:'INVOICE_ISSUED_AT_DHAKA_DAY' as const,
   returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT' as const,
   collectionIncluded:false as const,
   ...summary,...products,
   ...(scan?{scanCursor:{issuedAt:new Date(q.rows[q.rows.length-1].created_at).toISOString(),
     invoiceId:q.rows[q.rows.length-1].id}}:{}),
   invoices:previews.map(x=>x.invoice)
 };
}
