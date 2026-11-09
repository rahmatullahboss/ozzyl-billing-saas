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

    const conditions=`
      i.shop_id=$1
      AND i.status='POSTED'
      AND i.created_at >= $2 AND i.created_at < $3
      AND l.shop_id=i.shop_id AND l.invoice_id=i.id
      AND l.product_id IS NOT NULL
      AND p.shop_id=l.shop_id AND p.id=l.product_id
      AND ($4::uuid IS NULL OR p.category_id=$4::uuid)
      AND (NOT $5::boolean OR p.category_id IS NULL)`;
    const argumentsSql=[shopId,begin,endExclusive,
      categoryId==='uncategorized'?null:categoryId,
      categoryId==='uncategorized'];
    // Invoice-line quantity, amount and product_id are historical posted-sale evidence.
    // Live product name, SKU and category are descriptive catalog metadata only.
    const top=await tx.query<TopRow>(`
      SELECT p.id AS product_id,p.name,p.sku,p.category_id,c.name AS category_name,p.unit_code,
        SUM(l.quantity)::text AS quantity_sold,
        SUM(l.total_minor::numeric)::text AS sales_minor
      FROM invoices i
      JOIN invoice_lines l ON l.invoice_id=i.id AND l.shop_id=i.shop_id
      JOIN catalog_products p ON p.id=l.product_id AND p.shop_id=l.shop_id
      LEFT JOIN catalog_categories c ON c.id=p.category_id AND c.shop_id=p.shop_id
      WHERE ${conditions}
      GROUP BY p.id,p.name,p.sku,p.category_id,c.name,p.unit_code
      ORDER BY SUM(l.total_minor::numeric) DESC, SUM(l.quantity) DESC, p.id
      LIMIT 5`,argumentsSql);
    const byDay=await tx.query<DailyRow>(`
      SELECT to_char((i.created_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS day,
        SUM(l.quantity)::text AS quantity_sold,
        SUM(l.total_minor::numeric)::text AS sales_minor
      FROM invoices i
      JOIN invoice_lines l ON l.invoice_id=i.id AND l.shop_id=i.shop_id
      JOIN catalog_products p ON p.id=l.product_id AND p.shop_id=l.shop_id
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
    const valuation=values.rows[0];
    const measuredSales=await tx.query<{has_measured_sales:boolean}>(`
      SELECT EXISTS(SELECT 1 FROM invoices i
      JOIN invoice_lines l ON l.invoice_id=i.id AND l.shop_id=i.shop_id
      JOIN catalog_products p ON p.id=l.product_id AND p.shop_id=l.shop_id
      WHERE ${conditions} AND l.unit_code<>'PCS') AS has_measured_sales`,argumentsSql);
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
      statusContract:'POSTED_ONLY',partialRefundSupport:'FULL_REFUNDS_EXCLUDED'
    };
  },{isolation:'REPEATABLE READ',readOnly:true});
}
