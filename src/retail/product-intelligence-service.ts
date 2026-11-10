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
sale_evidence AS (
 SELECT l.product_id,
  COALESCE(SUM(CASE WHEN i.tracked_order THEN l.delivered_quantity ELSE l.quantity END),0)::numeric AS gross_quantity,
  COALESCE(SUM(COALESCE(ret.received_qty,0)),0)::numeric AS returned_quantity,
  COUNT(*) FILTER(WHERE l.unit_code<>p.unit_code)::text AS unit_mismatch_count
 FROM invoices i
 JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id
 JOIN eligible p ON p.id=l.product_id
 LEFT JOIN LATERAL (
   SELECT COALESCE(SUM(rl.received_quantity),0)::numeric AS received_qty
   FROM invoice_order_partial_return_lines rl
   WHERE rl.shop_id=l.shop_id AND rl.invoice_id=l.invoice_id AND rl.invoice_line_id=l.id
 ) ret ON true
 WHERE i.shop_id=$1::uuid AND i.status='POSTED'
   AND i.created_at >= $3::timestamptz AND i.created_at <= $4::timestamptz
 GROUP BY l.product_id
),
metrics AS (
 SELECT p.*,COALESCE(s.gross_quantity,0)::text AS gross_quantity,
   COALESCE(s.returned_quantity,0)::text AS returned_quantity,
   COALESCE(s.unit_mismatch_count,'0') AS unit_mismatch_count,
   COALESCE(s.gross_quantity,0)-COALESCE(s.returned_quantity,0) AS net_quantity,
   LEAST($2::int,p.age_days) AS observed_days
 FROM eligible p LEFT JOIN sale_evidence s ON s.product_id=p.id
),
classified AS (
 SELECT m.*,
   CASE
   WHEN m.unit_mismatch_count::numeric>0 OR m.returned_quantity::numeric>m.gross_quantity::numeric
     OR m.available_base::numeric<0 THEN 'UNKNOWN'
   WHEN m.age_days<30 THEN 'NEW'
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
    demandBasis:'DELIVERED_NET_OF_RECEIVED_RETURNS',scope:'ACTIVE_TRACKED_ONLY',
    page:filter.page,pageSize:filter.pageSize,total,pages:Math.ceil(total/filter.pageSize),
    assumptions:REORDER_ASSUMPTIONS,products
  };
}
export function getProductIntelligence(shopId:string,actorId:string,filter:ProductIntelligenceFilters){
  return scopedTx(shopId,tx=>productIntelligenceWithinTx(tx,shopId,actorId,filter),
    {isolation:'REPEATABLE READ',readOnly:true});
}
