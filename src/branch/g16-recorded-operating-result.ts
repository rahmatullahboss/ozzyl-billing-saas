import {hrFinanceProjectionTx} from '../hr/finance-period-projection.js';
import type {PoolClient} from 'pg';
import {verifiedOriginalSoldBase} from '../retail/ri06-verified-margin-service.js';
import {verifiedImmediateRefundInvoices} from '../retail/ri06-immediate-refund-margin.js';
import {g16Fail} from './g16-common.js';

type Totals={kind:string;shop:{count:string;minor:string}};
type Loss={total:string;unknown:string;verifiedWriteOffMinor:string;exactWriteOffMinor:string|null};
type Supplier={total:string;unknown:string;exactVarianceMinor:string|null;verifiedVarianceMinor:string};
const unsigned=/^(0|[1-9]\d*)$/;
const signed=/^(?:0|-?[1-9]\d*)$/;
const amount=(v:string,allowSigned=false):bigint=>{
 if(!(allowSigned?signed:unsigned).test(v))return g16Fail('G16_OPERATING_RESULT_INVALID_AMOUNT');
 return BigInt(v);
};
const periodRevenueSql=`
 WITH bounds AS (
 SELECT $2::date::timestamp AT TIME ZONE 'Asia/Dhaka' AS lo,
 LEAST(($3::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp()) AS hi
 ), ev AS (
 SELECT i.id invoice_id,'INVOICE_ISSUED'::text kind,i.total_minor::numeric gross,1 AS direction,false AS immediate_refund
 FROM invoices i CROSS JOIN bounds b WHERE i.shop_id=$1 AND i.created_at>=b.lo AND i.created_at<b.hi
 UNION ALL
 SELECT i.id,'INVOICE_VOIDED',i.total_minor::numeric,-1,false FROM invoices i CROSS JOIN bounds b
 WHERE i.shop_id=$1 AND i.status='VOIDED' AND i.voided_at>=b.lo AND i.voided_at<b.hi
 UNION ALL
 SELECT r.invoice_id,'RETURN_CREDIT',r.credit_minor::numeric,-1,false FROM invoice_order_returns r CROSS JOIN bounds b
 WHERE r.shop_id=$1 AND r.recorded_at>=b.lo AND r.recorded_at<b.hi
 UNION ALL
 SELECT r.invoice_id,'RETURN_CREDIT',r.credit_minor::numeric,-1,false FROM invoice_order_partial_returns r CROSS JOIN bounds b
 WHERE r.shop_id=$1 AND r.recorded_at>=b.lo AND r.recorded_at<b.hi
 UNION ALL
 SELECT i.id,'RETURN_CREDIT',r.amount_minor::numeric,-1,true FROM refund_records r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
 CROSS JOIN bounds b WHERE r.shop_id=$1 AND NOT i.tracked_order AND i.status='REFUNDED'
 AND r.partial_return_id IS NULL AND r.amount_minor=i.total_minor AND i.paid_minor=i.total_minor
 AND r.method<>'EXCHANGE_CREDIT' AND r.recorded_at>=b.lo AND r.recorded_at<b.hi
 )
 SELECT e.invoice_id,e.kind,e.gross::text,e.direction,e.immediate_refund,
 COALESCE(t.tax_minor,0)::text tax,
 (i.total_minor>=COALESCE(t.tax_minor,0) AND (t.invoice_id IS NULL OR t.total_minor=i.total_minor)
 AND EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id)
 AND (SELECT COALESCE(sum(l.total_minor::numeric),0) FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id)
   - i.discount_minor+COALESCE(t.tax_minor,0)=i.total_minor) AS valid
 FROM ev e JOIN invoices i ON i.shop_id=$1 AND i.id=e.invoice_id
 LEFT JOIN invoice_tax_snapshots t ON t.shop_id=i.shop_id AND t.invoice_id=i.id
 ORDER BY e.invoice_id,e.kind LIMIT 5001`;

const periodCostSql=`
 WITH bounds AS (
 SELECT $2::date::timestamp AT TIME ZONE 'Asia/Dhaka' AS lo,
 LEAST(($3::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp()) AS hi
 ), movement AS (
 SELECT m.id,m.kind,m.product_id,m.invoice_line_id,m.created_at,l.invoice_id,m.delta_pieces,
 CASE WHEN c.kind=m.kind AND c.product_id=m.product_id AND c.invoice_line_id=m.invoice_line_id
 AND l.product_id=m.product_id AND c.physical_base=m.delta_pieces
 AND c.on_hand_before=m.before_pieces AND c.on_hand_after=m.after_pieces
 AND c.unknown_before=0 AND c.unknown_after=0 AND c.unknown_reason IS NULL AND c.cost_minor>=0
 AND ((m.kind='SALE' AND m.delta_pieces<0 AND c.asset_before-c.asset_after=c.cost_minor)
   OR (m.kind IN('RETURN','REFUND','VOID') AND m.delta_pieces>0 AND c.asset_after-c.asset_before=c.cost_minor))
 AND (m.kind<>'VOID' OR (s.kind='SALE' AND s.product_id=m.product_id AND s.invoice_line_id=m.invoice_line_id
   AND s.delta_pieces=-m.delta_pieces AND o.kind='SALE' AND o.product_id=s.product_id AND o.invoice_line_id=s.invoice_line_id
   AND o.cost_minor=c.cost_minor AND o.unknown_before=0 AND o.unknown_after=0 AND o.unknown_reason IS NULL
   AND o.physical_base=s.delta_pieces AND o.on_hand_before=s.before_pieces AND o.on_hand_after=s.after_pieces
   AND o.asset_before-o.asset_after=o.cost_minor))
 AND jsonb_array_length(CASE WHEN m.kind='VOID' THEN o.source_evidence ELSE c.source_evidence END) BETWEEN 1 AND 500
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN m.kind='VOID' THEN o.source_evidence ELSE c.source_evidence END) x
   WHERE NOT COALESCE(
   (x->>'kind'='APPROVED_OPENING' AND EXISTS(SELECT 1 FROM cogs_opening_evidence a
     WHERE a.shop_id=m.shop_id AND a.product_id=m.product_id AND a.id::text=x->>'referenceId' AND a.recorded_at::text=x->>'sourceVersion'))
   OR (x->>'kind'='VERIFIED_RECEIPT' AND EXISTS(SELECT 1 FROM cogs_stock_events p JOIN purchase_receipt_lines r
     ON r.shop_id=p.shop_id AND r.id=p.source_purchase_receipt_line_id AND r.product_id=p.product_id
     JOIN purchase_order_lines pol ON pol.shop_id=r.shop_id
       AND pol.id=r.purchase_order_line_id AND pol.purchase_order_id=r.order_id
       AND pol.product_id=r.product_id
       AND r.received_pack_quantity*pol.base_units_per_pack=r.received_base_units
       AND r.received_cost_minor=ROUND(r.received_pack_quantity*pol.unit_cost_minor)
     JOIN stock_movements sm ON sm.shop_id=p.shop_id AND sm.id=p.stock_movement_id AND sm.kind='PURCHASE'
       AND sm.product_id=p.product_id AND sm.purchase_receipt_line_id=r.id AND sm.delta_pieces=r.received_base_units
       AND sm.before_pieces=r.stock_before AND sm.after_pieces=r.stock_after
     WHERE p.shop_id=m.shop_id AND p.product_id=m.product_id AND p.kind='PURCHASE'
     AND r.id::text=x->>'referenceId' AND p.valuation_version::text=x->>'sourceVersion'
            AND p.physical_base=sm.delta_pieces
            AND p.on_hand_before=sm.before_pieces
            AND p.on_hand_after=sm.after_pieces
            AND p.valuation_version>=2
            AND p.cost_minor IS NULL AND p.unknown_reason='NON_SALE_PURCHASE_ASSET'
            AND p.asset_after-p.asset_before=r.received_cost_minor)),false))
 THEN c.cost_minor::text ELSE NULL END AS cost
 FROM stock_movements m CROSS JOIN bounds b
 LEFT JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id
 LEFT JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id
 LEFT JOIN stock_movements s ON s.shop_id=m.shop_id AND s.id=m.reverses_id
 LEFT JOIN cogs_stock_events o ON o.shop_id=s.shop_id AND o.stock_movement_id=s.id
 WHERE m.shop_id=$1 AND m.created_at>=b.lo AND m.created_at<b.hi
 AND m.kind IN('SALE','RETURN','REFUND','VOID','OUT','DAMAGE','SUPPLIER_RETURN','IN','CORRECTION')
 )
 SELECT id,kind,invoice_id,cost FROM movement ORDER BY id LIMIT 10001`;

type RevenueRow={invoice_id:string;kind:string;gross:string;direction:number;immediate_refund:boolean;tax:string;valid:boolean};
type CostRow={id:string;kind:string;invoice_id:string|null;cost:string|null};
type CoverageLine={invoice_id:string;id:string;quantity:string;unit_code:string;selling_unit_id:string|null;selling_factor:string|null;base_stock_units:string|null;bundle_base_factor:string|null;scale_base_units:string|null;tracked:boolean;tracked_order:boolean;sold:string;released:string;voided_unhanded:boolean};

/** Original recorded-date accrual components, and explicitly the current
 * expense ledger's incurred business dates. Not a bank settlement or audited
 * statutory net-profit claim. Never apportion shop expenses to a branch. */
export async function g16RecordedOperatingResultTx(tx:PoolClient,shop:string,from:string,to:string,events:readonly Totals[],
 disposal:Loss|null,transit:Loss,supplier:Supplier){
 const revenue=await tx.query<RevenueRow>(periodRevenueSql,[shop,from,to]);
 const cost=await tx.query<CostRow>(periodCostSql,[shop,from,to]);
 const expenses=await tx.query<{incurred:string;paid:string;count:string;as_of:Date}>(`
    SELECT (SELECT COALESCE(sum(amount_minor::numeric),0)::text FROM expenses WHERE shop_id=$1 AND status='ACTIVE'
      AND spent_on BETWEEN $2::date AND $3::date) incurred,
    (SELECT COALESCE(sum(p.amount_minor::numeric),0)::text FROM expense_payments p JOIN expenses e ON e.shop_id=p.shop_id AND e.id=p.expense_id
      WHERE p.shop_id=$1 AND e.status='ACTIVE' AND p.paid_on BETWEEN $2::date AND $3::date) paid,
    (SELECT count(*)::text FROM expenses WHERE shop_id=$1 AND status='ACTIVE' AND spent_on BETWEEN $2::date AND $3::date) count,
    transaction_timestamp() AS as_of`,[shop,from,to]);
 const blockers=new Set<string>(), exp=expenses.rows[0];
 const historicalExpense=amount(exp.incurred),historicalPaid=amount(exp.paid);amount(exp.count);
 const payroll=await hrFinanceProjectionTx(tx,shop,from,to);
 if(payroll&&(amount(payroll.legacyExpenseMinor)!==historicalExpense||amount(payroll.legacyPaidMinor)!==historicalPaid))return g16Fail('G16_HR_EXPENSE_SNAPSHOT_MISMATCH');
 const expense=payroll?amount(payroll.combinedExpenseMinor,true):historicalExpense;
 const expensePaid=payroll?historicalPaid+amount(payroll.classified.salaryPaidMinor,true)-amount(payroll.legacyPayrollReturnedMinor):historicalPaid;
 if(revenue.rows.length>5000||cost.rows.length>10000)blockers.add('PERIOD_SOURCE_SCAN_LIMIT');
 let issued=0n,voided=0n,credited=0n,tax=0n;
 const knownRefunds=await verifiedImmediateRefundInvoices(tx,shop,[...new Set(revenue.rows.filter(r=>r.immediate_refund).map(r=>r.invoice_id))]);
 for(const row of revenue.rows){
   const gross=amount(row.gross),t=amount(row.tax);
   if(!row.valid||t>gross&&row.kind!=='RETURN_CREDIT')blockers.add('REVENUE_SOURCE_INCOMPLETE');
   if(row.kind==='INVOICE_ISSUED')issued+=gross;
   else if(row.kind==='INVOICE_VOIDED')voided+=gross;
   else if(row.kind==='RETURN_CREDIT')credited+=gross;
   else return g16Fail('G16_OPERATING_RESULT_UNEXPECTED_REVENUE');
   if(row.immediate_refund&&!knownRefunds.has(row.invoice_id))blockers.add('IMMEDIATE_REFUND_CUSTODY_OR_COST_UNKNOWN');
   if(row.kind==='RETURN_CREDIT'&&!row.immediate_refund){
     if(t!==0n)blockers.add('TRACKED_TAX_CREDIT_ALLOCATION_UNKNOWN');
   }else tax+=BigInt(row.direction)*t;
 }
 for(const [kind,total] of [['INVOICE_ISSUED',issued],['INVOICE_VOIDED',voided],['RETURN_CREDIT',credited]] as const){
   const fact=events.find(e=>e.kind===kind);
   if(!fact||amount(fact.shop.minor)!==total||amount(fact.shop.count)!==BigInt(revenue.rows.filter(r=>r.kind===kind).length))
    blockers.add('PERIOD_REVENUE_SOURCE_RECONCILIATION');
 }
 const ids=[...new Set([...revenue.rows.map(r=>r.invoice_id),...cost.rows.filter(r=>r.invoice_id).map(r=>r.invoice_id!)])];
 if(ids.length<=5000&&ids.length){
   const lines=await tx.query<CoverageLine>(`
    WITH bound AS (SELECT LEAST(($3::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp()) hi)
    SELECT l.invoice_id,l.id,l.quantity::text,l.unit_code,to_jsonb(l)->>'selling_unit_id' selling_unit_id,
    to_jsonb(l)->>'selling_factor' selling_factor,to_jsonb(l)->>'base_stock_units' base_stock_units,
    to_jsonb(l)->>'bundle_base_factor' bundle_base_factor,to_jsonb(l)->>'scale_base_units' scale_base_units,
    COALESCE(p.track_stock,false) tracked,i.tracked_order,
    COALESCE((SELECT sum(-m.delta_pieces::numeric) FROM stock_movements m WHERE m.shop_id=l.shop_id AND m.invoice_line_id=l.id
      AND m.product_id=l.product_id AND m.kind='SALE' AND m.created_at<b.hi),0)::text sold,
    (COALESCE((SELECT sum(x.released_pieces::numeric) FROM invoice_order_return_lines x JOIN invoice_order_returns r
      ON r.shop_id=x.shop_id AND r.id=x.return_id AND r.invoice_id=x.invoice_id
      WHERE x.shop_id=l.shop_id AND x.invoice_line_id=l.id AND r.recorded_at<b.hi),0)
      +COALESCE((SELECT sum(x.released_pieces::numeric) FROM invoice_order_partial_return_lines x JOIN invoice_order_partial_returns r
      ON r.shop_id=x.shop_id AND r.id=x.partial_return_id AND r.invoice_id=x.invoice_id
      WHERE x.shop_id=l.shop_id AND x.invoice_line_id=l.id AND r.recorded_at<b.hi),0))::text released,
    (i.tracked_order AND i.status='VOIDED' AND i.voided_at<b.hi AND i.paid_minor=0) AS voided_unhanded
    FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
    LEFT JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id CROSS JOIN bound b
    WHERE l.shop_id=$1 AND l.invoice_id=ANY($2::uuid[]) ORDER BY l.invoice_id,l.id LIMIT 10001`,[shop,ids,to]);
   if(lines.rows.length>10000||new Set(lines.rows.map(l=>l.invoice_id)).size!==ids.length)blockers.add('PHYSICAL_LINE_SCOPE_INCOMPLETE');
   const integrity=await tx.query<{n:string}>(`
    WITH b AS (SELECT LEAST(($3::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp()) hi),
    facts AS (
    SELECT i.id,i.tracked_order,i.total_minor,i.status,i.voided_at,b.hi,
    COALESCE((SELECT sum(r.credit_minor::numeric) FROM invoice_order_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id AND r.recorded_at<b.hi),0)
      +COALESCE((SELECT sum(r.credit_minor::numeric) FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id AND r.recorded_at<b.hi),0) credit,
    COALESCE((SELECT sum(r.refund_minor::numeric) FROM invoice_order_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id AND r.recorded_at<b.hi),0)
      +COALESCE((SELECT sum(r.refund_minor::numeric) FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id AND r.recorded_at<b.hi),0) expected_refund,
    COALESCE((SELECT sum(r.amount_minor::numeric) FROM refund_records r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id AND r.recorded_at<b.hi),0) actual_refund
    FROM invoices i CROSS JOIN b WHERE i.shop_id=$1 AND i.id=ANY($2::uuid[])
    )
    SELECT count(*)::text n FROM facts WHERE credit>total_minor OR expected_refund>credit
     OR (tracked_order AND actual_refund<>expected_refund)
     OR (NOT tracked_order AND (credit<>0 OR expected_refund<>0 OR actual_refund NOT IN(0,total_minor)))
     OR (status='VOIDED' AND voided_at<hi AND (credit<>0 OR actual_refund<>0))
   `,[shop,ids,to]);
   if(amount(integrity.rows[0].n)>0n)blockers.add('ORIGINAL_CREDIT_REFUND_TOTAL_MISMATCH');
   // Matched refund totals do not certify original source-level settlement.
   // Preserve an explicit unknown operating result on attribution drift.
   const refundAllocation=await tx.query<{n:string}>(`
     SELECT count(*)::text n FROM refund_records r
     JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
     WHERE r.shop_id=$1 AND i.tracked_order AND r.invoice_id=ANY($2::uuid[])
       AND r.recorded_at<LEAST(($3::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp())
       AND r.amount_minor<>(SELECT COALESCE(SUM(a.amount_minor),0)
         FROM g16_refund_payment_allocations a WHERE a.shop_id=r.shop_id AND a.refund_id=r.id)
   `,[shop,ids,to]);
   if(amount(refundAllocation.rows[0].n)>0n)blockers.add('ORIGINAL_REFUND_ALLOCATION_INCOMPLETE');
   for(const l of lines.rows){
     const expected=verifiedOriginalSoldBase(l),sold=amount(l.sold),released=amount(l.released);
     if(!l.tracked||expected===null||expected<=0n||!(sold+released===expected||l.voided_unhanded&&sold===0n&&released===0n))
       blockers.add('UNTRACKED_PENDING_OR_UNVERIFIED_PHYSICAL_LINE');
   }
 }else if(ids.length>5000)blockers.add('PERIOD_SOURCE_SCAN_LIMIT');
 let sale=0n,recovery=0n,missingCost=0,lossRows=0,supplierRows=0,otherRows=0;
 for(const c of cost.rows){
   if(['SALE','RETURN','REFUND','VOID'].includes(c.kind)){
     if(c.cost===null||!c.invoice_id){missingCost++;continue;}
     if(c.kind==='SALE')sale+=amount(c.cost);else recovery+=amount(c.cost);
   }else if(c.kind==='OUT'||c.kind==='DAMAGE')lossRows++;
   else if(c.kind==='SUPPLIER_RETURN')supplierRows++;
   else otherRows++;
 }
 if(missingCost)blockers.add('PHYSICAL_COGS_UNKNOWN');
 if(otherRows)blockers.add('UNCLASSIFIED_STOCK_ADJUSTMENT');
 if(!disposal||disposal.exactWriteOffMinor===null||transit.exactWriteOffMinor===null)blockers.add('INVENTORY_LOSS_COST_UNKNOWN');
 if(!disposal||amount(disposal?.total??'0')+amount(transit.total)!==BigInt(lossRows))blockers.add('LOSS_EVENT_SCOPE_INCOMPLETE');
 if(supplier.exactVarianceMinor===null||amount(supplier.total)!==BigInt(supplierRows))blockers.add('SUPPLIER_RETURN_COST_OR_SCOPE_UNKNOWN');
 // Every original refund must have a recognized return credit source. Internal
 // exchange offsets are already part of the original tracked credit, not cost.
 const orphans=await tx.query<{n:string}>(`
 SELECT count(*)::text n FROM refund_records r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
 WHERE r.shop_id=$1 AND r.recorded_at>=$2::date::timestamp AT TIME ZONE 'Asia/Dhaka'
 AND r.recorded_at<LEAST(($3::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp())
 AND NOT ((NOT i.tracked_order AND i.status='REFUNDED' AND r.partial_return_id IS NULL
   AND r.amount_minor=i.total_minor AND i.paid_minor=i.total_minor AND r.method<>'EXCHANGE_CREDIT')
 OR (i.tracked_order AND r.partial_return_id IS NOT NULL AND EXISTS(SELECT 1 FROM invoice_order_partial_returns p
     WHERE p.shop_id=r.shop_id AND p.id=r.partial_return_id AND p.invoice_id=r.invoice_id AND p.refund_minor>=r.amount_minor))
 OR (i.tracked_order AND r.partial_return_id IS NULL AND EXISTS(SELECT 1 FROM invoice_order_returns f
     WHERE f.shop_id=r.shop_id AND f.invoice_id=r.invoice_id AND f.refund_minor>=r.amount_minor)))`,[shop,from,to]);
 if(amount(orphans.rows[0].n)>0n)blockers.add('REFUND_CREDIT_SOURCE_INCOMPLETE');
 // Display authoritative event sums rather than truncated scan subtotals.
 const authoritative=(kind:string)=>events.find(e=>e.kind===kind)?.shop.minor??'0';
 const netRevenue=issued-voided-credited-tax,cogs=sale-recovery,gross=netRevenue-cogs;
 const complete=blockers.size===0;
 const exact=complete?gross-expense-amount(disposal!.exactWriteOffMinor!)-amount(transit.exactWriteOffMinor!)+amount(supplier.exactVarianceMinor!,true):null;
 return {scope:'SHOP' as const,basis:'ISSUE_CREDIT_TAX_AND_PHYSICAL_COST_EVENT_DATES_CURRENT_EXPENSE_INCURRED' as const,
   from,to,asOf:exp.as_of.toISOString(),coverage:complete?'COMPLETE_RECORDED_SOURCES' as const:'INCOMPLETE_UNKNOWN' as const,
   blockers:[...blockers].sort(),issuedMinor:authoritative('INVOICE_ISSUED'),voidedMinor:authoritative('INVOICE_VOIDED'),returnCreditMinor:authoritative('RETURN_CREDIT'),
   netTaxMinor:complete?tax.toString():null,netRevenueMinor:complete?netRevenue.toString():null,
   verifiedSaleCogsMinor:sale.toString(),verifiedRecoveredCogsMinor:recovery.toString(),
   physicalCogsMinor:complete?cogs.toString():null,grossMarginMinor:complete?gross.toString():null,
   expenseIncurredMinor:expense.toString(),expensePaidMinor:expensePaid.toString(),expenseCount:exp.count,
   ...(payroll?{expenseCoverage:'LEGACY_PLUS_REVIEWED_PAYROLL' as const,payrollRecordedOutflowMinor:payroll.combinedRecordedOutflowMinor,legacyExpenseCount:exp.count}:{}),
   disposalWriteOffMinor:disposal?.exactWriteOffMinor??null,transitWriteOffMinor:transit.exactWriteOffMinor,
   supplierReturnVarianceMinor:supplier.exactVarianceMinor,recordedOperatingResultMinor:exact?.toString()??null,
   bankSettlementIncluded:false as const,auditedNetProfit:false as const,branchExpenseAllocated:false as const};
}
