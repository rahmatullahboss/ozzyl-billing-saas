/** GL-05K: exact, nonposting original sale cost admission.
 * Reuses RI06's original PURCHASE/GRN/opening-source proof. Ineligible evidence
 * never becomes a zero monetary entry or an invented inventory balance.
 */
import type {PoolClient} from 'pg';
import {verifiedOriginalSoldBase} from './ri06-verified-margin-service.js';
import {originalCogsSourceProofSql} from './original-cogs-source-proof.js';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const amount=/^(0|[1-9][0-9]*)$/;
const MAX=9007199254740991n;

export type CogsInvoice={id:string;shop_id:string;status:string;tracked_order:boolean|null;
  created_at:Date|string;refund_count:string;return_count:string;correction_count:string};
export type CogsLine={id:string;product_id:string|null;tracked:boolean;pending:boolean;
  quantity:string;unit_code:string;selling_unit_id:string|null;selling_factor:string|null;
  base_stock_units:string|null;bundle_base_factor:string|null;scale_base_units:string|null};
export type CogsEvent={id:string;invoice_line_id:string;kind:string;delta_pieces:string;
  before_pieces:string;after_pieces:string;created_at:string;
  movement_product_id:string|null;evidence_id:string|null;evidence_product_id:string|null;
  evidence_line_id:string|null;physical_base:string|null;asset_before:string|null;
  asset_after:string|null;cost_minor:string|null;unknown_reason:string|null;
  source_evidence:unknown;source_verified:boolean};
export type CogsAdmission={
  mode:'COGS_SOURCE_ADMISSION_ONLY';status:'SOURCE_VERIFIED'|'BLOCKED';
  invoiceId:string;sourceCostMinor:string|null;lineCount:number;eventCount:number;
  blockers:string[];invoiceJournalConfirmed:false;canPostJournal:false;
  inventoryLedgerReconciled:false;returnsCovered:false;
};
function validMoney(x:unknown):x is string{
 return typeof x==='string'&&amount.test(x)&&BigInt(x)<=MAX;
}
export function assessCogsSource(invoice:CogsInvoice|null,lines:readonly CogsLine[],
 events:readonly CogsEvent[],invoiceId:string):CogsAdmission{
 const blockers=new Set<string>();
 if(!invoice||invoice.id!==invoiceId||!uuid.test(invoiceId)||
    invoice.status!=='POSTED'||invoice.tracked_order!==false||
    ![invoice.refund_count,invoice.return_count,invoice.correction_count].every(x=>x==='0'))
   blockers.add('INVOICE_LIFECYCLE_OR_CORRECTION_UNSUPPORTED');
 if(lines.length===0||lines.length>100)blockers.add('INVOICE_LINES_INCOMPLETE');
 if(events.length===0||events.length>500)blockers.add('SALE_EVENTS_INCOMPLETE');
 const lineIds=new Set<string>(),eventIds=new Set<string>();
 const sold=new Map<string,bigint>();
 let total=0n;
 for(const l of lines){
   if(lineIds.has(l.id))blockers.add('DUPLICATE_INVOICE_LINE');
   lineIds.add(l.id);
   if(!l.product_id||!l.tracked||l.pending)blockers.add('UNTRACKED_OR_UNDELIVERED_LINE');
   if(verifiedOriginalSoldBase(l)===null)blockers.add('ORIGINAL_BASE_QUANTITY_UNVERIFIED');
 }
 for(const e of events){
   if(eventIds.has(e.id))blockers.add('DUPLICATE_STOCK_MOVEMENT');
   eventIds.add(e.id);
   const line=lines.find(l=>l.id===e.invoice_line_id);
   if(!line||!line.product_id||e.kind!=='SALE'||
     e.movement_product_id!==line.product_id||
     e.evidence_product_id!==line.product_id||
     e.evidence_line_id!==line.id||
     !e.evidence_id||e.source_verified!==true||
     e.unknown_reason!==null||!validMoney(e.cost_minor)||
     !validMoney(e.asset_before)||!validMoney(e.asset_after)||
     !Array.isArray(e.source_evidence)||e.source_evidence.length<1||
     e.source_evidence.length>500||
     !e.source_evidence.every(s=>s!==null&&typeof s==='object'&&
        ['APPROVED_OPENING','VERIFIED_RECEIPT'].includes((s as {kind?:string}).kind??'')&&
        typeof (s as {referenceId?:unknown}).referenceId==='string'&&
        (s as {referenceId:string}).referenceId.length>0&&
        typeof (s as {sourceVersion?:unknown}).sourceVersion==='string'&&
        (s as {sourceVersion:string}).sourceVersion.length>0)){
     blockers.add('ORIGINAL_COGS_EVIDENCE_UNVERIFIED');continue;
   }
   if(!/^-?[1-9][0-9]*$/.test(e.delta_pieces)||!amount.test(e.before_pieces)||
     !amount.test(e.after_pieces)||e.physical_base!==e.delta_pieces||
     BigInt(e.delta_pieces)>=0n||BigInt(e.before_pieces)+BigInt(e.delta_pieces)!==BigInt(e.after_pieces)||
     BigInt(e.asset_before)-BigInt(e.asset_after)!==BigInt(e.cost_minor)){
     blockers.add('SALE_COST_OR_PHYSICAL_MOVEMENT_MISMATCH');continue;
   }
   const qty=-BigInt(e.delta_pieces);
   sold.set(line.id,(sold.get(line.id)??0n)+qty);
   total+=BigInt(e.cost_minor);
   if(total>MAX)blockers.add('COST_AGGREGATE_OVERFLOW');
 }
 for(const l of lines){
   const target=verifiedOriginalSoldBase(l);
   if(target===null||sold.get(l.id)!==target)
     blockers.add('ORIGINAL_SOLD_QUANTITY_INCOMPLETE');
 }
 if(total===0n)blockers.add('ZERO_COST_JOURNAL_NOT_SUPPORTED');
 const safe=blockers.size===0;
 return {mode:'COGS_SOURCE_ADMISSION_ONLY',status:safe?'SOURCE_VERIFIED':'BLOCKED',
   invoiceId,sourceCostMinor:safe?total.toString():null,lineCount:lines.length,
   eventCount:events.length,blockers:[...blockers],
   invoiceJournalConfirmed:false,canPostJournal:false,
   inventoryLedgerReconciled:false,returnsCovered:false};
}
export async function loadCogsSourceAdmissionTx(tx:PoolClient,shopId:string,invoiceId:string):Promise<CogsAdmission>{
 if(!uuid.test(shopId)||!uuid.test(invoiceId))throw Error('GL_COGS_INVALID_ID');
 const inv=await tx.query<CogsInvoice>(`SELECT i.id,i.shop_id,i.status,i.tracked_order,i.created_at,
   (SELECT count(*)::text FROM refund_records r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id) refund_count,
   ((SELECT count(*) FROM invoice_order_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
     +(SELECT count(*) FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id))::text return_count,
   (SELECT count(*)::text FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id
     AND (p.amount_minor<=0 OR p.g16_correction_source_payment_id IS NOT NULL OR
       p.g16_correction_paired_payment_id IS NOT NULL)) correction_count
   FROM invoices i WHERE i.shop_id=$1::uuid AND i.id=$2::uuid`,[shopId,invoiceId]);
 const found=inv.rows[0]??null;
 if(!found)return assessCogsSource(null,[],[],invoiceId);
 // A bounded, exact snapshot. A deliberately narrow pathway excludes
 // service/untracked lines, mixed returns, complex MUS and unknown valuation.
 const ls=await tx.query<CogsLine>(`SELECT l.id,l.product_id,
    (p.track_stock IS TRUE) tracked,
    (l.requires_delivery IS TRUE AND (l.delivered_quantity IS NULL OR l.delivered_quantity<l.quantity)) pending,
    l.quantity::text quantity,l.unit_code,
    to_jsonb(l)->>'selling_unit_id' selling_unit_id,
    to_jsonb(l)->>'selling_factor' selling_factor,
    to_jsonb(l)->>'base_stock_units' base_stock_units,
    to_jsonb(l)->>'bundle_base_factor' bundle_base_factor,
    to_jsonb(l)->>'scale_base_units' scale_base_units
   FROM invoice_lines l
   LEFT JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
   WHERE l.shop_id=$1::uuid AND l.invoice_id=$2::uuid
   ORDER BY l.id LIMIT 101`,[shopId,invoiceId]);
 if(ls.rows.length>100)return assessCogsSource(found,ls.rows,[],invoiceId);
 const es=await tx.query<CogsEvent>(`SELECT m.id,m.invoice_line_id,m.kind,
     m.delta_pieces::text delta_pieces,m.before_pieces::text before_pieces,
     m.after_pieces::text after_pieces,
     m.created_at::text created_at,m.product_id movement_product_id,
     e.id evidence_id,e.product_id evidence_product_id,
     e.invoice_line_id evidence_line_id,e.physical_base::text physical_base,
     e.asset_before::text asset_before,e.asset_after::text asset_after,
     e.cost_minor::text cost_minor,e.unknown_reason,e.source_evidence,
     (${originalCogsSourceProofSql('m','e')}) source_verified
   FROM stock_movements m
   JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id
   LEFT JOIN cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
   WHERE m.shop_id=$1::uuid AND l.invoice_id=$2::uuid
   ORDER BY m.id LIMIT 501`,[shopId,invoiceId]);
 return assessCogsSource(found,ls.rows,es.rows,invoiceId);
}
