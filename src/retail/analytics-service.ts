import {scopedTx} from '../db.js';
import type {RetailAnalyticsFilter,RetailAnalyticsResponse,TopRetailProduct,RetailDailySale} from './analytics-schema.js';
import {bangladeshDateWindow} from './analytics-schema.js';
import type {UnitCode} from '../../shared/quantity-units.js';

export class RetailAnalyticsError extends Error {
  constructor(public readonly statusCode:number,public readonly code:string,message:string){
    super(message);this.name='RetailAnalyticsError';
  }
}

type TopRow={
  product_id:string;name:string;sku:string|null;category_id:string|null;category_name:string|null;
  quantity_sold:string;sales_minor:string;unit_code:UnitCode
};
type DailyRow={day:string;quantity_sold:string;sales_minor:string};
type ValueRow={
  known_cost_value_minor:string;unknown_cost_products:number;unknown_cost_pieces:string;
  tracked_products:number;tracked_pieces:string;measured_products:number
};
type VerifiedInventoryRow={
  asset_minor:string;verified_products:number;unknown_products:number;
  unknown_base_units:string;tracked_products:number;
};

/** Read-only, tenant-scoped analytics. Never use current product price to reconstruct old revenue. */
export async function getRetailAnalytics(
  shopId:string,actorId:string,filter:RetailAnalyticsFilter
):Promise<RetailAnalyticsResponse>{
  const {begin,endExclusive}=bangladeshDateWindow(filter);
  const categoryId=filter.categoryId===undefined?null:filter.categoryId;
  return scopedTx(shopId,async tx=>{
    // Recheck permission within the shop-scoped transaction; not only at route entry.
    const auth=await tx.query<{role:string}>(
      'SELECT role FROM memberships WHERE shop_id=$1 AND user_id=$2 AND role=\'OWNER\' AND active=true AND invite_revoked_at IS NULL',
      [shopId,actorId]
    );
    if(!auth.rowCount)throw new RetailAnalyticsError(403,'FORBIDDEN','শুধু দোকানের মালিক এই রিপোর্ট দেখতে পারবেন');

    // Every invoice line is allocated its ORIGINAL net-of-discount amount
    // *before* category/product filters. The last line receives the integer-
    // poisha rounding remainder, matching the canonical tracked return writer.
    // Partial-return line credit/quantity are then subtracted ONCE; paired
    // EXCHANGE_CREDIT invoice payment/refund events are deliberately never
    // revenue events here. Thus exchanges cannot double-count sold units/revenue.
    const netLinesSql=`
      WITH invoice_lines_all AS (
        SELECT i.id AS invoice_id,i.created_at,i.total_minor::numeric AS invoice_minor,
          COALESCE(t.tax_minor,0)::numeric AS tax_minor,
          l.id AS invoice_line_id,l.shop_id,l.product_id,l.line_no,
          l.quantity::numeric AS sold_quantity,l.total_minor::numeric AS gross_line_minor,
          SUM(l.total_minor::numeric) OVER(PARTITION BY i.shop_id,i.id) AS gross_invoice_minor,
          ROW_NUMBER() OVER(PARTITION BY i.shop_id,i.id ORDER BY l.line_no DESC,l.id DESC) AS reverse_line_no
        FROM invoices i JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id
        LEFT JOIN invoice_tax_snapshots t ON t.shop_id=i.shop_id AND t.invoice_id=i.id
        WHERE i.shop_id=$1 AND i.status='POSTED'
          AND i.created_at >= $2 AND i.created_at < $3
      ), floors AS (
        SELECT x.*,
          FLOOR(x.gross_line_minor*(x.invoice_minor-x.tax_minor)/
            NULLIF(x.gross_invoice_minor,0)) AS floor_line_minor
        FROM invoice_lines_all x
      ), allocated AS (
        SELECT f.*,
          CASE WHEN f.reverse_line_no=1
            THEN (f.invoice_minor-f.tax_minor)-
              (SUM(f.floor_line_minor) OVER(PARTITION BY f.shop_id,f.invoice_id)-
               f.floor_line_minor)
            ELSE f.floor_line_minor END AS original_net_line_minor
        FROM floors f
      ), net_lines AS (
        SELECT a.*,
          a.sold_quantity-COALESCE(pr.returned_quantity,0) AS remaining_quantity,
          a.original_net_line_minor-COALESCE(pr.return_credit_minor,0) AS net_revenue_minor
        FROM allocated a
        LEFT JOIN LATERAL (
          SELECT COALESCE(SUM(prl.quantity),0)::numeric AS returned_quantity,
            COALESCE(SUM(prl.credit_minor),0)::numeric AS return_credit_minor
          FROM invoice_order_partial_return_lines prl
          WHERE prl.shop_id=a.shop_id AND prl.invoice_id=a.invoice_id
            AND prl.invoice_line_id=a.invoice_line_id
        ) pr ON true
      )
    `;
    const conditions=`
      n.shop_id=$1
      AND n.product_id IS NOT NULL
      AND n.remaining_quantity>=0 AND n.net_revenue_minor>=0
      AND p.shop_id=n.shop_id AND p.id=n.product_id
      AND ($4::uuid IS NULL OR p.category_id=$4::uuid)
      AND (NOT $5::boolean OR p.category_id IS NULL)`;
    const argumentsSql=[shopId,begin,endExclusive,
      categoryId==='uncategorized'?null:categoryId,
      categoryId==='uncategorized'];
    const top=await tx.query<TopRow>(`
      ${netLinesSql}
      SELECT p.id AS product_id,p.name,p.sku,p.category_id,c.name AS category_name,p.unit_code,
        SUM(n.remaining_quantity)::text AS quantity_sold,
        SUM(n.net_revenue_minor)::text AS sales_minor
      FROM net_lines n
      JOIN catalog_products p ON p.id=n.product_id AND p.shop_id=n.shop_id
      LEFT JOIN catalog_categories c ON c.id=p.category_id AND c.shop_id=p.shop_id
      WHERE ${conditions}
      GROUP BY p.id,p.name,p.sku,p.category_id,c.name,p.unit_code
      ORDER BY SUM(n.net_revenue_minor) DESC,SUM(n.remaining_quantity) DESC,p.id
      LIMIT 5`,argumentsSql);
    const byDay=await tx.query<DailyRow>(`
      ${netLinesSql}
      SELECT to_char((n.created_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS day,
        SUM(n.remaining_quantity)::text AS quantity_sold,
        SUM(n.net_revenue_minor)::text AS sales_minor
      FROM net_lines n
      JOIN catalog_products p ON p.id=n.product_id AND p.shop_id=n.shop_id
      WHERE ${conditions}
      GROUP BY 1 ORDER BY 1 LIMIT 367`,argumentsSql);
    // Current valuation is intentionally independent of the sales date/category filter.
    // NULL costs are NEVER converted into a fictitious zero-cost product.
    const values=await tx.query<ValueRow>(`
      WITH tracked AS (
        SELECT stock_on_hand::numeric AS base_quantity,cost_price_minor,unit_code,
          CASE unit_code WHEN 'KG' THEN 1000 WHEN 'L' THEN 1000 WHEN 'M' THEN 1000
            WHEN 'CM' THEN 10 ELSE 1 END AS unit_scale
        FROM catalog_products WHERE shop_id=$1 AND track_stock=true
      )
      SELECT
        COALESCE(SUM(ROUND(base_quantity*cost_price_minor::numeric/unit_scale))
          FILTER(WHERE cost_price_minor IS NOT NULL),0)::text AS known_cost_value_minor,
        COUNT(*) FILTER(WHERE cost_price_minor IS NULL)::int AS unknown_cost_products,
        COALESCE(SUM(base_quantity) FILTER(WHERE cost_price_minor IS NULL),0)::text AS unknown_cost_pieces,
        COUNT(*)::int AS tracked_products,
        COALESCE(SUM(base_quantity),0)::text AS tracked_pieces,
        COUNT(*) FILTER(WHERE unit_code<>'PCS')::int AS measured_products
      FROM tracked`,[shopId]);
    // Unlike the editable current catalog estimate, this read model uses the
    // immutable purchase/opening valuation sidecar. A missing, stale or mixed
    // source never becomes a zero-cost inventory asset. No financial writes.
    const verified=await tx.query<VerifiedInventoryRow>(`
      WITH products AS (
        SELECT p.id,p.stock_on_hand::numeric AS physical,
          v.on_hand_base::numeric AS valued_physical,
          v.unknown_base::numeric AS unknown,
          v.known_asset_minor::numeric AS asset,
          (EXISTS(SELECT 1 FROM cogs_opening_evidence o
             WHERE o.shop_id=p.shop_id AND o.product_id=p.id)
           OR EXISTS(SELECT 1 FROM cogs_stock_events e
             WHERE e.shop_id=p.shop_id AND e.product_id=p.id
               AND e.kind='PURCHASE'
               AND e.source_purchase_receipt_line_id IS NOT NULL)) AS has_source
        FROM catalog_products p
        LEFT JOIN cogs_product_valuations v
          ON v.shop_id=p.shop_id AND v.product_id=p.id
        WHERE p.shop_id=$1 AND p.track_stock=true
      ), coverage AS (
        SELECT *, ((physical=0 AND (valued_physical IS NULL OR
           (valued_physical=0 AND unknown=0 AND asset=0)))
          OR (physical>0 AND valued_physical=physical
            AND unknown=0 AND has_source)) AS verified FROM products
      )
      SELECT COALESCE(SUM(asset) FILTER(WHERE verified AND physical>0),0)::text
          AS asset_minor,
        COUNT(*) FILTER(WHERE verified)::int AS verified_products,
        COUNT(*) FILTER(WHERE NOT verified)::int AS unknown_products,
        COALESCE(SUM(physical) FILTER(WHERE NOT verified),0)::text
          AS unknown_base_units,
        COUNT(*)::int AS tracked_products
      FROM coverage`,[shopId]);
    const integrity=await tx.query<{bad:boolean}>(`
      ${netLinesSql}
      SELECT EXISTS(SELECT 1 FROM net_lines n
        WHERE n.remaining_quantity<0 OR n.net_revenue_minor<0 OR
          n.original_net_line_minor IS NULL) AS bad`,[shopId,begin,endExclusive]);
    if(integrity.rows[0]?.bad)throw new RetailAnalyticsError(409,
      'ANALYTICS_RETURN_EVIDENCE_INVALID','ফেরত ও মূল্যের ইতিহাস মেলেনি');
    const valuation=values.rows[0];
    const sourceCoverage=verified.rows[0];
    const measuredSales=await tx.query<{has_measured_sales:boolean}>(`
      ${netLinesSql}
      SELECT EXISTS(SELECT 1 FROM net_lines n
      JOIN catalog_products p ON p.id=n.product_id AND p.shop_id=n.shop_id
      WHERE ${conditions} AND n.remaining_quantity>0 AND p.unit_code<>'PCS') AS has_measured_sales`,argumentsSql);
    return {
      from:filter.from,to:filter.to,timezone:'Asia/Dhaka',categoryId,
      topProducts:top.rows.map((r):TopRetailProduct=>({
        productId:r.product_id,name:r.name,sku:r.sku??'',unitCode:r.unit_code,
        categoryId:r.category_id,categoryName:r.category_name,
        quantitySold:r.quantity_sold,salesMinor:r.sales_minor
      })),
      dailySales:byDay.rows.map((r):RetailDailySale=>({
        date:r.day,quantitySold:r.quantity_sold,salesMinor:r.sales_minor
      })),hasMeasuredSales:measuredSales.rows[0].has_measured_sales,
      valuation:{
        knownCostValueMinor:valuation.known_cost_value_minor,
        unknownCostProducts:valuation.unknown_cost_products,
        unknownCostPieces:valuation.unknown_cost_pieces,
        trackedProducts:valuation.tracked_products,
        trackedPieces:valuation.tracked_pieces,hasMeasuredStock:valuation.measured_products>0,
        costBasis:'CURRENT_COST',asOf:new Date().toISOString()
      },
      verifiedValuation:{
        basis:'IMMUTABLE_OPENING_OR_ACCEPTED_RECEIPT',
        verifiedOnlyAssetMinor:sourceCoverage.asset_minor,
        completeAssetMinor:sourceCoverage.unknown_products===0
          ?sourceCoverage.asset_minor:null,
        verifiedProducts:sourceCoverage.verified_products,
        unknownProducts:sourceCoverage.unknown_products,
        unknownBaseUnits:sourceCoverage.unknown_base_units,
        trackedProducts:sourceCoverage.tracked_products,
        complete:sourceCoverage.unknown_products===0,
        netProfitMinor:null
      },
      statusContract:'POSTED_ONLY',partialRefundSupport:'FULL_REFUNDS_EXCLUDED'
    };
  },{isolation:'REPEATABLE READ',readOnly:true});
}
