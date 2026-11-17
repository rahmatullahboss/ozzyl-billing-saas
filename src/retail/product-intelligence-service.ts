import {scopedTx} from '../db.js';
import type {PoolClient} from 'pg';
import {
  classifyProduct,dhakaWindow,REORDER_ASSUMPTIONS,
  type ProductIntelligenceFilters,type ProductIntelligenceResponse,type RawProductVelocity
} from '../../shared/product-intelligence-contract.js';

export class ProductIntelligenceError extends Error {
  constructor(public statusCode:number,public code:string,message:string){
    super(message);this.name='ProductIntelligenceError';
  }
}
// Read-only, tenant-scoped. Query all matching catalog items before paging so
// FAST/SLOW/UNSOLD filters, total and page boundaries remain consistent.
const VELOCITY_SQL=String.raw`
WITH eligible AS MATERIALIZED (
 SELECT p.id,p.name,p.sku,p.unit_code,p.created_at,
        p.stock_on_hand::text AS on_hand_base,p.reserved_pieces::text AS reserved_base,
        (p.stock_on_hand-p.reserved_pieces)::text AS available_base,
        GREATEST(1,(($4::timestamptz AT TIME ZONE 'Asia/Dhaka')::date-
           (p.created_at AT TIME ZONE 'Asia/Dhaka')::date)+1)::int AS age_days
 FROM catalog_products p
 WHERE p.shop_id=$1::uuid AND p.active=true AND p.track_stock=true
   AND ($5::text='' OR p.name ILIKE ('%'||$5::text||'%')
        OR COALESCE(p.sku,'') ILIKE ('%'||$5::text||'%'))
),
-- Physical demand is attributed to movement date, not invoice issue date.
-- SALE, received RETURN, full REFUND and VOID are distinct from settlement.
sale_evidence AS (
 SELECT p.id AS product_id,
   COALESCE(SUM(-m.delta_pieces) FILTER(WHERE m.kind='SALE'),0)::numeric AS gross_base,
   COALESCE(SUM(m.delta_pieces) FILTER(
     WHERE m.kind IN ('RETURN','REFUND','VOID')),0)::numeric AS returned_base,
   COUNT(m.id) FILTER(WHERE (m.kind='SALE' AND m.delta_pieces>=0)
     OR (m.kind IN ('RETURN','REFUND','VOID') AND m.delta_pieces<=0))::numeric AS bad_direction
 FROM eligible p
 LEFT JOIN stock_movements m ON m.shop_id=$1::uuid AND m.product_id=p.id
   AND m.kind IN ('SALE','RETURN','REFUND','VOID')
   AND m.created_at >=$3::timestamptz AND m.created_at <=$4::timestamptz
 GROUP BY p.id
),
-- Reconcile every issued/delivered line to the cumulative exact physical
-- SALE quantity, including separate handovers. Missing, partial or wrong
-- dimension movements remain UNKNOWN; do not invent demand/reorder history.
unbacked_lines AS (
 SELECT l.product_id,COUNT(*)::numeric AS gap_count
 FROM invoices i
 JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id
 JOIN eligible p ON p.id=l.product_id
 LEFT JOIN LATERAL (
   SELECT COALESCE(SUM(-movement.delta_pieces),0)::numeric AS sale_base
   FROM stock_movements movement
   WHERE movement.shop_id=l.shop_id AND movement.invoice_line_id=l.id
     AND movement.kind='SALE'
 ) m ON true
 WHERE i.shop_id=$1::uuid AND i.status='POSTED'
   AND i.created_at >=$3::timestamptz AND i.created_at <=$4::timestamptz
   AND (CASE WHEN i.tracked_order THEN l.delivered_quantity ELSE l.quantity END)>0
   AND (
     (CASE WHEN i.tracked_order THEN l.delivered_quantity ELSE l.quantity END)::numeric
       * (CASE l.unit_code WHEN 'KG' THEN 1000 WHEN 'L' THEN 1000
          WHEN 'M' THEN 1000 WHEN 'CM' THEN 10 ELSE 1 END) <> m.sale_base
     OR CASE WHEN l.unit_code IN ('KG','G') THEN 'MASS'
       WHEN l.unit_code IN ('L','ML') THEN 'VOLUME'
       WHEN l.unit_code IN ('M','CM') THEN 'LENGTH' ELSE 'COUNT' END
       <> CASE WHEN p.unit_code IN ('KG','G') THEN 'MASS'
         WHEN p.unit_code IN ('L','ML') THEN 'VOLUME'
         WHEN p.unit_code IN ('M','CM') THEN 'LENGTH' ELSE 'COUNT' END
   )
 GROUP BY l.product_id
),
metrics AS (
 SELECT p.*,
   TRUNC(s.gross_base / CASE p.unit_code
     WHEN 'KG' THEN 1000 WHEN 'L' THEN 1000 WHEN 'M' THEN 1000
     WHEN 'CM' THEN 10 ELSE 1 END,3)::numeric(20,3)::text AS gross_quantity,
   TRUNC(s.returned_base / CASE p.unit_code
     WHEN 'KG' THEN 1000 WHEN 'L' THEN 1000 WHEN 'M' THEN 1000
     WHEN 'CM' THEN 10 ELSE 1 END,3)::numeric(20,3)::text AS returned_quantity,
   (s.bad_direction+COALESCE(u.gap_count,0))::text AS unit_mismatch_count,
   (s.gross_base-s.returned_base)/CASE p.unit_code
     WHEN 'KG' THEN 1000 WHEN 'L' THEN 1000 WHEN 'M' THEN 1000
     WHEN 'CM' THEN 10 ELSE 1 END AS net_quantity,
   LEAST($2::int,p.age_days) AS observed_days
 FROM eligible p JOIN sale_evidence s ON s.product_id=p.id
 LEFT JOIN unbacked_lines u ON u.product_id=p.id
),
classified AS (
 SELECT m.*,
   CASE
   WHEN m.unit_mismatch_count::numeric>0 OR m.returned_quantity::numeric>m.gross_quantity::numeric
     OR m.available_base::numeric<0 THEN 'UNKNOWN'
   WHEN m.age_days<30 THEN 'NEW'
   WHEN m.net_quantity=0 AND m.available_base::numeric>0 AND m.age_days>=90
     AND $2::int=90 THEN 'DEAD_STOCK'
   WHEN m.net_quantity=0 AND m.available_base::numeric>0 THEN 'UNSOLD'
   WHEN m.net_quantity=0 THEN 'ZERO_SALES'
   WHEN m.net_quantity>=m.observed_days::numeric THEN 'FAST'
   WHEN m.net_quantity*30<=m.observed_days::numeric*2 THEN 'SLOW'
   ELSE 'NORMAL' END AS movement_class
 FROM metrics m
),
filtered AS (
 SELECT * FROM classified
 WHERE ($6::text='ALL' OR movement_class=$6::text)
),
page_rows AS (
 SELECT id,name,sku,unit_code,created_at,age_days,on_hand_base,reserved_base,available_base,
        gross_quantity,returned_quantity,unit_mismatch_count
 FROM filtered ORDER BY unit_code,name,id LIMIT $7::int OFFSET $8::int
)
SELECT (SELECT COUNT(*)::int FROM filtered) AS total,
 COALESCE((SELECT jsonb_agg(to_jsonb(page_rows)) FROM page_rows),'[]'::jsonb) AS products
`;
type QueryResult={total:number;products:Array<RawProductVelocity>};
type ClockRow={as_of:Date|string};
export async function productIntelligenceWithinTx(
  tx:Pick<PoolClient,'query'>,shopId:string,actorId:string,filter:ProductIntelligenceFilters
):Promise<ProductIntelligenceResponse>{
  const permission=await tx.query(
    `SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 AND role='OWNER'
       AND active=true AND invite_revoked_at IS NULL LIMIT 1`,[shopId,actorId]);
  if(!permission.rowCount)throw new ProductIntelligenceError(403,'FORBIDDEN',
    'শুধু দোকানের মালিক পণ্যের বিশ্লেষণ দেখতে পারবেন');
  const tick=await tx.query<ClockRow>('SELECT transaction_timestamp() AS as_of');
  const asOf=new Date(tick.rows[0].as_of);
  const window=dhakaWindow(asOf,filter.windowDays);
  const data=await tx.query<QueryResult>(VELOCITY_SQL,[
    shopId,filter.windowDays,window.begin,asOf,filter.search,filter.view,
    filter.pageSize,(filter.page-1)*filter.pageSize
  ]);
  const products=data.rows[0].products.map(row=>classifyProduct(row,filter.windowDays));
  const total=data.rows[0].total;
  return {
    asOf:asOf.toISOString(),timezone:'Asia/Dhaka',from:window.from,to:window.to,
    windowDays:filter.windowDays,observedWindow:'CURRENT_DAY_INCLUSIVE',
    demandBasis:'PHYSICAL_STOCK_MOVEMENTS_NET_OF_RESTOCK',scope:'ACTIVE_TRACKED_ONLY',
    page:filter.page,pageSize:filter.pageSize,total,pages:Math.ceil(total/filter.pageSize),
    assumptions:REORDER_ASSUMPTIONS,products
  };
}
export function getProductIntelligence(shopId:string,actorId:string,filter:ProductIntelligenceFilters){
  return scopedTx(shopId,tx=>productIntelligenceWithinTx(tx,shopId,actorId,filter),
    {isolation:'REPEATABLE READ',readOnly:true});
}
