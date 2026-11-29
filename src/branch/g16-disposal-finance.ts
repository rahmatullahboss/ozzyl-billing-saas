import {g16Fail,type G16Tx} from './g16-common.js';
type Row={scope:string;total:string;known:string;unknown:string;minor:string};
/** Only immutable original PCS quarantine disposal receipts. This is shop WAC
 * expense evidence attributed to the physical disposal location, never a
 * claim of branch-specific acquisition cost or actual cash/expense payment. */
export async function g16DisposalFinanceTx(tx:G16Tx,shop:string,branch:string,from:string,to:string){
 const ready=(await tx.query<{ready:boolean}>(`SELECT to_regclass('public.g16_pcs_quarantine_events') IS NOT NULL
 AND EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.g16_pcs_quarantine_events')
 AND attname='stock_movement_id' AND NOT attisdropped
 AND has_column_privilege(current_user,attrelid,attnum,'SELECT')) AS ready`)).rows[0]?.ready;
 if(!ready)return null;
 const pharmacyReady=(await tx.query<{ready:boolean}>(`SELECT to_regclass('public.pharmacy_lot_custody_actions') IS NOT NULL
 AND EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.pharmacy_lot_custody_actions')
 AND attname='location_id' AND NOT attisdropped AND has_column_privilege(current_user,attrelid,attnum,'SELECT')) AS ready`)).rows[0]?.ready===true;
 const {rows}=await tx.query<Row>(`
 WITH receipts AS (
 SELECT q.shop_id,q.product_id,q.actor_user_id,q.source_location_id,q.quantity_base,q.stock_movement_id,q.recorded_at
 FROM g16_pcs_quarantine_events q WHERE q.shop_id=$1 AND q.action='DISPOSE'
 ${pharmacyReady?`UNION ALL
 SELECT a.shop_id,a.product_id,a.actor_user_id,a.location_id,a.pieces,a.stock_movement_id,a.recorded_at
 FROM pharmacy_lot_custody_actions a WHERE a.shop_id=$1 AND a.kind='DISPOSE' AND a.location_id IS NOT NULL`:''}
 ), evidence AS (
 SELECT loc.branch_id AS branch,
 CASE WHEN m.kind='DAMAGE' AND m.product_id=q.product_id AND m.actor_user_id=q.actor_user_id AND m.location_id=q.source_location_id
   AND m.delta_pieces=-q.quantity_base AND m.before_pieces+m.delta_pieces=m.after_pieces
   AND c.kind='DAMAGE' AND c.product_id=m.product_id AND c.physical_base=m.delta_pieces
   AND c.on_hand_before=m.before_pieces AND c.on_hand_after=m.after_pieces
   AND c.unknown_before=0 AND c.unknown_after=0 AND c.unknown_reason IS NULL
   AND c.cost_minor>=0 AND c.asset_before-c.asset_after=c.cost_minor
   AND jsonb_array_length(c.source_evidence) BETWEEN 1 AND 500
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(c.source_evidence) s
     WHERE NOT COALESCE(
        (s->>'kind'='APPROVED_OPENING' AND EXISTS(SELECT 1 FROM cogs_opening_evidence o
          WHERE o.shop_id=m.shop_id AND o.product_id=m.product_id
          AND o.id::text=s->>'referenceId' AND o.recorded_at::text=s->>'sourceVersion'))
        OR (s->>'kind'='VERIFIED_RECEIPT' AND EXISTS(SELECT 1 FROM cogs_stock_events p
          JOIN purchase_receipt_lines r ON r.shop_id=p.shop_id AND r.id=p.source_purchase_receipt_line_id AND r.product_id=p.product_id
          JOIN purchase_order_lines pol ON pol.shop_id=r.shop_id
            AND pol.id=r.purchase_order_line_id AND pol.purchase_order_id=r.order_id
            AND pol.product_id=r.product_id
            AND r.received_pack_quantity*pol.base_units_per_pack=r.received_base_units
            AND r.received_cost_minor=ROUND(r.received_pack_quantity*pol.unit_cost_minor)
          JOIN stock_movements sm ON sm.shop_id=p.shop_id AND sm.id=p.stock_movement_id AND sm.kind='PURCHASE'
            AND sm.product_id=p.product_id AND sm.purchase_receipt_line_id=r.id
            AND sm.delta_pieces=r.received_base_units AND sm.before_pieces=r.stock_before AND sm.after_pieces=r.stock_after
          WHERE p.shop_id=m.shop_id AND p.product_id=m.product_id AND p.kind='PURCHASE'
            AND r.id::text=s->>'referenceId' AND p.valuation_version::text=s->>'sourceVersion'
            AND p.physical_base=sm.delta_pieces
            AND p.on_hand_before=sm.before_pieces
            AND p.on_hand_after=sm.after_pieces
            AND p.valuation_version>=2
            AND p.cost_minor IS NULL AND p.unknown_reason='NON_SALE_PURCHASE_ASSET'
            AND p.asset_after-p.asset_before=r.received_cost_minor)),false))
   AND (SELECT count(*) FROM receipts x WHERE x.shop_id=q.shop_id AND x.stock_movement_id=q.stock_movement_id)=1
 THEN c.cost_minor::numeric ELSE NULL END AS cost
 FROM receipts q
 LEFT JOIN inventory_locations loc ON loc.shop_id=q.shop_id AND loc.id=q.source_location_id
 LEFT JOIN stock_movements m ON m.shop_id=q.shop_id AND m.id=q.stock_movement_id
 LEFT JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id
 WHERE q.shop_id=$1
 AND q.recorded_at>=($3::date::timestamp AT TIME ZONE 'Asia/Dhaka')
 AND q.recorded_at<(($4::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')
 ), scopes AS (SELECT unnest(ARRAY['branch','attributed','unattributed','shop']) AS scope)
 SELECT s.scope, count(e.cost_present)::text AS total,count(e.cost)::text AS known,
 (count(e.cost_present)-count(e.cost))::text AS unknown,COALESCE(sum(e.cost),0)::text AS minor
 FROM scopes s LEFT JOIN (SELECT *,true AS cost_present FROM evidence) e ON
 (s.scope='shop' OR (s.scope='branch' AND e.branch=$2) OR
 (s.scope='attributed' AND e.branch IS NOT NULL) OR (s.scope='unattributed' AND e.branch IS NULL))
 GROUP BY s.scope`,[shop,branch,from,to]);
 const by=Object.fromEntries(rows.map(r=>[r.scope,r]));
 if(rows.length!==4||['branch','attributed','unattributed','shop'].some(s=>!by[s])||
 rows.some(r=>[r.total,r.known,r.unknown,r.minor].some(v=>!/^(0|[1-9]\d*)$/.test(v))||
 BigInt(r.known)+BigInt(r.unknown)!==BigInt(r.total)))return g16Fail('G16_DISPOSAL_FINANCE_INCOMPLETE');
 for(const key of ['total','known','unknown','minor'] as const){
   if(BigInt(by.branch[key])>BigInt(by.attributed[key])||BigInt(by.attributed[key])+BigInt(by.unattributed[key])!==BigInt(by.shop[key]))
     return g16Fail('G16_DISPOSAL_FINANCE_RECONCILIATION_FAILED');
 }
 const bucket=(r:Row)=>({total:r.total,known:r.known,unknown:r.unknown,verifiedWriteOffMinor:r.minor,exactWriteOffMinor:r.unknown==='0'?r.minor:null});
 return {basis:pharmacyReady?'ORIGINAL_PCS_AND_PHARMACY_QUARANTINE_DISPOSAL_SHOP_WAC' as const:'ORIGINAL_PCS_QUARANTINE_DISPOSAL_SHOP_WAC' as const,cashPosted:false as const,
   branch:bucket(by.branch),attributed:bucket(by.attributed),unattributed:bucket(by.unattributed),shop:bucket(by.shop)};
}
