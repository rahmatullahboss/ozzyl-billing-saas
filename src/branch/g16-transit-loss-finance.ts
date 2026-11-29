import {g16Fail,type G16Tx} from './g16-common.js';
type Row={scope:string;total:string;known:string;unknown:string;minor:string};
/** Original receive-event date and destination custody branch, not inferred
 * acquisition branch or cash payment. Historical missing cost stays unknown. */
export async function g16TransitLossFinanceTx(tx:G16Tx,shop:string,branch:string,from:string,to:string){
 const {rows}=await tx.query<Row>(`
 WITH events AS (
 SELECT ev.shop_id,ev.id,ev.actor_user_id,loc.branch_id AS branch,l.product_id,
 CASE WHEN j->>'lostBase'~'^[1-9][0-9]{0,9}$' THEN (j->>'lostBase')::bigint ELSE NULL END AS qty
 FROM branch_transfer_events ev
 JOIN branch_transfers t ON t.shop_id=ev.shop_id AND t.id=ev.transfer_id
 JOIN branch_transfer_lines l ON l.shop_id=t.shop_id AND l.transfer_id=t.id
 JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ev.event_detail->'lines')='array'
   THEN ev.event_detail->'lines' ELSE '[]'::jsonb END) j ON j->>'lineId'=l.id::text
 LEFT JOIN inventory_locations loc ON loc.shop_id=t.shop_id AND loc.id=t.destination_location_id
 WHERE ev.shop_id=$1 AND ev.action='RECEIVE' AND length(btrim(ev.event_detail->>'inspectionEvidence'))>=12
 AND ev.created_at>=($3::date::timestamp AT TIME ZONE 'Asia/Dhaka')
 AND ev.created_at<(($4::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')
 ), evidence AS (
 SELECT ev.branch,CASE WHEN m.n=1 THEN m.cost ELSE NULL END AS cost,true AS present
 FROM events ev LEFT JOIN LATERAL (
 SELECT count(*) n, max(CASE WHEN c.kind='OUT' AND c.product_id=s.product_id
   AND c.physical_base=s.delta_pieces AND c.on_hand_before=s.before_pieces AND c.on_hand_after=s.after_pieces
   AND c.unknown_before=0 AND c.unknown_after=0 AND c.unknown_reason IS NULL
   AND c.cost_minor>=0 AND c.asset_before-c.asset_after=c.cost_minor
   AND jsonb_array_length(c.source_evidence) BETWEEN 1 AND 500
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(c.source_evidence) x WHERE NOT COALESCE(
     (x->>'kind'='APPROVED_OPENING' AND EXISTS(SELECT 1 FROM cogs_opening_evidence o WHERE o.shop_id=ev.shop_id
       AND o.product_id=ev.product_id AND o.id::text=x->>'referenceId' AND o.recorded_at::text=x->>'sourceVersion'))
     OR (x->>'kind'='VERIFIED_RECEIPT' AND EXISTS(SELECT 1 FROM cogs_stock_events p JOIN purchase_receipt_lines r
       ON r.shop_id=p.shop_id AND r.id=p.source_purchase_receipt_line_id AND r.product_id=p.product_id
       JOIN purchase_order_lines pol ON pol.shop_id=r.shop_id
        AND pol.id=r.purchase_order_line_id AND pol.purchase_order_id=r.order_id
        AND pol.product_id=r.product_id
        AND r.received_pack_quantity*pol.base_units_per_pack=r.received_base_units
        AND r.received_cost_minor=ROUND(r.received_pack_quantity*pol.unit_cost_minor)
       JOIN stock_movements sm ON sm.shop_id=p.shop_id AND sm.id=p.stock_movement_id AND sm.kind='PURCHASE'
       AND sm.purchase_receipt_line_id=r.id AND sm.product_id=r.product_id AND sm.delta_pieces=r.received_base_units
       AND sm.before_pieces=r.stock_before AND sm.after_pieces=r.stock_after
       WHERE p.shop_id=ev.shop_id AND p.product_id=ev.product_id AND p.kind='PURCHASE'
       AND r.id::text=x->>'referenceId' AND p.valuation_version::text=x->>'sourceVersion'
            AND p.physical_base=sm.delta_pieces
            AND p.on_hand_before=sm.before_pieces
            AND p.on_hand_after=sm.after_pieces
            AND p.valuation_version>=2
            AND p.cost_minor IS NULL AND p.unknown_reason='NON_SALE_PURCHASE_ASSET'
            AND p.asset_after-p.asset_before=r.received_cost_minor)),false))
 THEN c.cost_minor::numeric ELSE NULL END) cost
 FROM stock_movements s LEFT JOIN cogs_stock_events c ON c.shop_id=s.shop_id AND c.stock_movement_id=s.id
 WHERE s.shop_id=ev.shop_id AND s.product_id=ev.product_id AND s.kind='OUT' AND s.actor_user_id=ev.actor_user_id
 AND s.delta_pieces=-ev.qty AND s.location_id IS NULL AND s.reason='G16 approved transfer loss '||ev.id::text
 ) m ON true WHERE ev.qty BETWEEN 1 AND 1000000000
 ), scopes AS (SELECT unnest(ARRAY['branch','attributed','unattributed','shop']) AS scope)
 SELECT s.scope,count(e.present)::text total,count(e.cost)::text known,
 (count(e.present)-count(e.cost))::text unknown,COALESCE(sum(e.cost),0)::text minor
 FROM scopes s LEFT JOIN evidence e ON (s.scope='shop' OR (s.scope='branch' AND e.branch=$2)
 OR (s.scope='attributed' AND e.branch IS NOT NULL) OR (s.scope='unattributed' AND e.branch IS NULL))
 GROUP BY s.scope`,[shop,branch,from,to]);
 const by=Object.fromEntries(rows.map(r=>[r.scope,r]));
 if(rows.length!==4||['branch','attributed','unattributed','shop'].some(s=>!by[s])||
 rows.some(r=>[r.total,r.known,r.unknown,r.minor].some(v=>!/^(0|[1-9]\d*)$/.test(v))||
 BigInt(r.known)+BigInt(r.unknown)!==BigInt(r.total)))return g16Fail('G16_TRANSIT_LOSS_FINANCE_INCOMPLETE');
 for(const key of ['total','known','unknown','minor'] as const){
  if(BigInt(by.branch[key])>BigInt(by.attributed[key])||BigInt(by.attributed[key])+BigInt(by.unattributed[key])!==BigInt(by.shop[key]))
   return g16Fail('G16_TRANSIT_LOSS_FINANCE_RECONCILIATION_FAILED');
 }
 const bucket=(r:Row)=>({total:r.total,known:r.known,unknown:r.unknown,verifiedWriteOffMinor:r.minor,exactWriteOffMinor:r.unknown==='0'?r.minor:null});
 return {basis:'ORIGINAL_TRANSFER_RECEIVE_DESTINATION_SHOP_WAC' as const,cashPosted:false as const,
 branch:bucket(by.branch),attributed:bucket(by.attributed),unattributed:bucket(by.unattributed),shop:bucket(by.shop)};
}
