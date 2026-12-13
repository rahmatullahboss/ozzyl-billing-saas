import {hrFinanceProjectionTx} from './hr/finance-period-projection.js';
import type {PoolClient} from 'pg';

/** Owner-only event-date export. Every value remains an exact BIGINT decimal string.
 * A recorded refund is evidence of an instruction/record, not provider settlement.
 * Credit adjustments are non-cash and must never be subtracted twice.
 */
export type FinancialEventRow={
  event_day:string;recorded_at:Date;kind:string;source_id:string;
  invoice_no:string|null;description:string|null;method:string|null;
  collection_minor:string;refund_minor:string;expense_minor:string;credit_minor:string;
  /** Signed paired internal transfer: applied +, released -. Not a refund or credit adjustment. */
  internal_allocation_minor:string;
  payroll_cash_minor?:string;payroll_expense_adjustment_minor?:string;
};
export async function financialEventsForExport(
  tx:PoolClient,shopId:string,from:string,to:string,includeExpenses=true
):Promise<FinancialEventRow[]>{
  const result=await tx.query<FinancialEventRow>(`
    SELECT to_char(event_day,'YYYY-MM-DD') AS event_day,recorded_at,kind,source_id,invoice_no,description,method,
           collection_minor,refund_minor,expense_minor,credit_minor,internal_allocation_minor
    FROM (
      SELECT COALESCE(p.received_on,(i.created_at AT TIME ZONE 'Asia/Dhaka')::date) AS event_day,
        COALESCE(p.received_at,i.created_at) AS recorded_at,
        CASE WHEN p.method='EXCHANGE_CREDIT' THEN 'EXCHANGE_CREDIT_APPLIED'
             ELSE 'COLLECTION' END::text AS kind,p.id::text AS source_id,
        i.invoice_no::text AS invoice_no,i.customer_name::text AS description,p.method::text AS method,
        CASE WHEN p.method='EXCHANGE_CREDIT' THEN '0' ELSE p.amount_minor::text END AS collection_minor,
        '0'::text AS refund_minor,'0'::text AS expense_minor,'0'::text AS credit_minor,
        CASE WHEN p.method='EXCHANGE_CREDIT' THEN p.amount_minor::text ELSE '0' END AS internal_allocation_minor
      FROM invoice_payments p
      JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
      WHERE p.shop_id=$1
      UNION ALL
      SELECT (r.recorded_at AT TIME ZONE 'Asia/Dhaka')::date,r.recorded_at,
        CASE WHEN r.method='EXCHANGE_CREDIT' THEN 'EXCHANGE_CREDIT_RELEASED' ELSE 'REFUND_RECORDED' END,
        r.id::text,i.invoice_no::text,i.customer_name::text,r.method::text,
        '0',CASE WHEN r.method='EXCHANGE_CREDIT' THEN '0' ELSE r.amount_minor::text END,'0','0',
        CASE WHEN r.method='EXCHANGE_CREDIT' THEN '-'||r.amount_minor::text ELSE '0' END
      FROM refund_records r
      JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
      WHERE r.shop_id=$1
      UNION ALL
      SELECT p.paid_on,p.created_at,'EXPENSE_PAID',p.id::text,
        NULL::text,e.title::text,p.method::text,
        '0','0',p.amount_minor::text,'0','0'
      FROM expense_payments p
      JOIN expenses e ON e.shop_id=p.shop_id AND e.id=p.expense_id
      WHERE p.shop_id=$1 AND e.status='ACTIVE'
      UNION ALL
      SELECT (r.recorded_at AT TIME ZONE 'Asia/Dhaka')::date,r.recorded_at,
        'CREDIT_ADJUSTMENT',r.id::text,i.invoice_no::text,i.customer_name::text,NULL::text,
        '0','0','0',r.credit_minor::text,'0'
      FROM invoice_order_returns r
      JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
      WHERE r.shop_id=$1
      UNION ALL
      SELECT (r.recorded_at AT TIME ZONE 'Asia/Dhaka')::date,r.recorded_at,
        'CREDIT_ADJUSTMENT',r.id::text,i.invoice_no::text,i.customer_name::text,NULL::text,
        '0','0','0',r.credit_minor::text,'0'
      FROM invoice_order_partial_returns r
      JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
      WHERE r.shop_id=$1
    ) events
    WHERE event_day BETWEEN $2::date AND $3::date
      AND ($4::boolean OR kind <> 'EXPENSE_PAID')
    ORDER BY event_day,recorded_at,kind,source_id LIMIT 10001
  `,[shopId,from,to,includeExpenses]);
  if(!includeExpenses||result.rows.length>10000)return result.rows;
  const projection=await hrFinanceProjectionTx(tx,shopId,from,to);
  if(!projection)return result.rows;
  const additional=await tx.query<FinancialEventRow>(`SELECT to_char(event_day,'YYYY-MM-DD') AS event_day,recorded_at,kind,source_id,NULL::text AS invoice_no,NULL::text AS description,method,'0' AS collection_minor,'0' AS refund_minor,'0' AS expense_minor,'0' AS credit_minor,'0' AS internal_allocation_minor,payroll_cash_minor,payroll_expense_adjustment_minor FROM public.g17_hr_finance_export_events($1,$2::date,$3::date)`,[shopId,projection.from,projection.to]);
  const all=[...result.rows,...additional.rows];if(all.length>10000)return all;
  const total=(rows:FinancialEventRow[],field:keyof FinancialEventRow)=>rows.reduce((n,r)=>n+BigInt(String(r[field]??'0')),0n);
  if(total(additional.rows,'payroll_cash_minor')!==BigInt(projection.combinedRecordedOutflowMinor)-BigInt(projection.legacyPaidMinor)||total(additional.rows,'payroll_expense_adjustment_minor')!==BigInt(projection.combinedExpenseMinor)-BigInt(projection.legacyExpenseMinor)||total(result.rows,'expense_minor')!==BigInt(projection.legacyPaidMinor))throw Error('HR_FINANCE_EXPORT_TOTAL_MISMATCH');
  return all.sort((a,b)=>a.event_day.localeCompare(b.event_day)||new Date(a.recorded_at).getTime()-new Date(b.recorded_at).getTime()||a.kind.localeCompare(b.kind)||a.source_id.localeCompare(b.source_id));
}
