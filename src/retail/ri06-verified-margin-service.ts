import type {PoolClient} from 'pg';
import {verifiedGrossMargin,type MarginInvoiceEvidence} from './ri06-verified-gross-margin.js';
import {isUnitCode,quantityToBaseUnits} from '../../shared/quantity-units.js';

const MAX_PAGE_ROWS=25;
const MAX_JOIN_ROWS=5000;
export type MarginWindowDays=30|60|90;
type InvoiceRow={
 id:string;invoice_no:string;created_at:Date|string;status:string;
 original_minor:string;tax_minor:string;tax_total_minor:string|null;credit_minor:string;refunded_minor:string;
};
type LineRow={invoice_id:string;id:string;tracked:boolean;pending:boolean;quantity:string;unit_code:string};
type EventRow={id:string;invoice_line_id:string;kind:string;delta_pieces:string;
 evidence_id:string|null;cost_minor:string|null;unknown_reason:string|null;
 source_evidence:unknown};
const mapDays=(days:number):MarginWindowDays=>{
 if(days!==30&&days!==60&&days!==90)throw Error('RI06_INVALID_WINDOW');
 return days;
};

/** Bounded read-only tenant-scoped query. Authorization & RLS must be provided
 * by the caller's REPEATABLE READ read-only scopedTx.
 * A missing original physical cost or pending delivery never becomes zero cost.
 */
export async function loadVerifiedMarginPage(
 tx:PoolClient,shopId:string,windowDays:number,page:number,limit:number){
 const days=mapDays(windowDays);
 if(!Number.isSafeInteger(page)||page<1||page>10000||
    !Number.isSafeInteger(limit)||limit<1||limit>MAX_PAGE_ROWS)
  throw Error('RI06_INVALID_PAGINATION');
 const cutoff="((transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date" +
    " - ($2::int-1))::timestamp AT TIME ZONE 'Asia/Dhaka'";
 const scope=[shopId,days];
 const count=await tx.query<{n:string}>(
   'SELECT count(*)::text n FROM invoices WHERE shop_id=$1 AND created_at>='+cutoff,scope);
 const q=await tx.query<InvoiceRow>(
   "SELECT i.id,i.invoice_no::text,i.created_at,i.status,"+
   " i.total_minor::text AS original_minor,"+
   " COALESCE(t.tax_minor,0)::text AS tax_minor,"+
   " t.total_minor::text AS tax_total_minor,"+
   " (COALESCE((SELECT SUM(r.credit_minor::numeric) FROM invoice_order_returns r"+
   " WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)"+
   " +COALESCE((SELECT SUM(p.credit_minor::numeric) FROM invoice_order_partial_returns p"+
   " WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id),0))::text AS credit_minor,"+
   " COALESCE((SELECT SUM(f.amount_minor::numeric) FROM refund_records f"+
   " WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id),0)::text AS refunded_minor"+
   " FROM invoices i"+
   " LEFT JOIN invoice_tax_snapshots t ON t.shop_id=i.shop_id AND t.invoice_id=i.id"+
   " WHERE i.shop_id=$1 AND i.created_at>="+cutoff+
   " ORDER BY i.created_at DESC,i.id DESC LIMIT $3 OFFSET $4",
   [...scope,limit,(page-1)*limit]);
 const ids=q.rows.map(r=>r.id);
 if(!ids.length)return {
   shopId,windowDays:days,page,limit,totalInvoices:count.rows[0].n,
   verifiedInvoicesOnPage:0,unknownInvoicesOnPage:0,
   invoices:[],auditedNetProfit:false as const,
   coverageBasis:'CURRENT_PAGE_ONLY' as const
 };
 const lines=await tx.query<LineRow>(
   "SELECT l.invoice_id,l.id,(l.product_id IS NOT NULL AND p.track_stock=true) AS tracked,"+
   " (l.requires_delivery=true AND l.delivered_quantity<l.quantity) AS pending,"+
   " l.quantity::text,l.unit_code"+
   " FROM invoice_lines l"+
   " LEFT JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id"+
   " WHERE l.shop_id=$1 AND l.invoice_id=ANY($2::uuid[])"+
   " ORDER BY l.invoice_id,l.id LIMIT $3",[shopId,ids,MAX_JOIN_ROWS+1]);
 if(lines.rowCount!==null&&lines.rowCount>MAX_JOIN_ROWS)
   throw Error('RI06_INCOMPLETE_LINE_SCAN');
 const events=await tx.query<EventRow>(
   "SELECT m.id,m.invoice_line_id,m.kind,m.delta_pieces::text,"+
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
       if(isSale){saleCost++;saleMinor+=BigInt(evt.cost_minor);}
       else {returnCost++;returnMinor+=BigInt(evt.cost_minor);}
       // A known cost must cite its original approved opening/receipt evidence,
       // and must have a valid physical stock direction and no unknown reason.
       const sources=evt.source_evidence;
       const sourceBacked=evt.unknown_reason===null &&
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
      overReturnedLineCount
   };
   return verifiedGrossMargin(evidence);
 });
 const known=previews.filter(x=>x.coverage==='KNOWN').length;
 return {
   shopId,windowDays:days,page,limit,totalInvoices:count.rows[0].n,
   verifiedInvoicesOnPage:known,unknownInvoicesOnPage:previews.length-known,
   invoices:previews,auditedNetProfit:false as const,
   coverageBasis:'CURRENT_PAGE_ONLY' as const
 };
}

