import {g16Fail,type G16Tx} from './g16-common.js';
type Row={scope:string;total:string;known:string;unknown:string;credit:string;knownCredit:string;cost:string};
/** Physical supplier return credit is not cash and is not necessarily the
 * carrying cost of merchandise. Separate event-date source reconciliation. */
export async function g16SupplierReturnFinanceTx(tx:G16Tx,shop:string,branch:string,from:string,to:string){
 const {rows}=await tx.query<Row>(`
 WITH evidence AS (
 SELECT loc.branch_id AS branch,r.credit_minor::numeric credit,
 CASE WHEN m.product_id=r.product_id AND m.actor_user_id=r.recorded_by
   AND m.delta_pieces=-r.returned_base_units AND m.before_pieces=r.stock_before AND m.after_pieces=r.stock_after
   AND m.location_id IS NOT NULL AND EXISTS(SELECT 1 FROM location_stock_events e WHERE e.shop_id=r.shop_id AND e.source_kind='RETURN'
      AND e.source_id=r.id AND e.location_id=m.location_id AND e.product_id=r.product_id AND e.delta_physical_base=m.delta_pieces
      AND e.delta_reserved_base=0 AND e.actor_user_id=r.recorded_by)
   AND a.ap_offset_minor+a.receivable_minor=r.credit_minor
   AND c.kind='SUPPLIER_RETURN' AND c.product_id=m.product_id AND c.physical_base=m.delta_pieces
   AND c.on_hand_before=m.before_pieces AND c.on_hand_after=m.after_pieces
   AND c.unknown_before=0 AND c.unknown_after=0 AND c.unknown_reason IS NULL
   AND c.cost_minor>=0 AND c.asset_before-c.asset_after=c.cost_minor
   AND jsonb_array_length(c.source_evidence) BETWEEN 1 AND 500
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(c.source_evidence) s
     WHERE NOT COALESCE(
       (s->>'kind'='APPROVED_OPENING' AND EXISTS(SELECT 1 FROM cogs_opening_evidence o WHERE o.shop_id=r.shop_id AND o.product_id=r.product_id
         AND o.id::text=s->>'referenceId' AND o.recorded_at::text=s->>'sourceVersion'))
       OR (s->>'kind'='VERIFIED_RECEIPT' AND EXISTS(SELECT 1 FROM cogs_stock_events p JOIN purchase_receipt_lines l
         ON l.shop_id=p.shop_id AND l.id=p.source_purchase_receipt_line_id AND l.product_id=p.product_id
         JOIN purchase_order_lines pol ON pol.shop_id=l.shop_id
           AND pol.id=l.purchase_order_line_id AND pol.purchase_order_id=l.order_id
           AND pol.product_id=l.product_id
           AND l.received_pack_quantity*pol.base_units_per_pack=l.received_base_units
           AND l.received_cost_minor=ROUND(l.received_pack_quantity*pol.unit_cost_minor)
         JOIN stock_movements sm ON sm.shop_id=p.shop_id AND sm.id=p.stock_movement_id AND sm.kind='PURCHASE'
         AND sm.product_id=p.product_id AND sm.purchase_receipt_line_id=l.id
         AND sm.delta_pieces=l.received_base_units AND sm.before_pieces=l.stock_before AND sm.after_pieces=l.stock_after
         WHERE p.shop_id=r.shop_id AND p.product_id=r.product_id AND p.kind='PURCHASE'
          AND l.id::text=s->>'referenceId' AND p.valuation_version::text=s->>'sourceVersion'
            AND p.physical_base=sm.delta_pieces
            AND p.on_hand_before=sm.before_pieces
            AND p.on_hand_after=sm.after_pieces
            AND p.valuation_version>=2
            AND p.cost_minor IS NULL AND p.unknown_reason='NON_SALE_PURCHASE_ASSET'
            AND p.asset_after-p.asset_before=l.received_cost_minor)),false))
 THEN c.cost_minor::numeric ELSE NULL END AS cost
 FROM purchase_supplier_returns r
 LEFT JOIN stock_movements m ON m.shop_id=r.shop_id AND m.purchase_supplier_return_id=r.id AND m.kind='SUPPLIER_RETURN'
 LEFT JOIN inventory_locations loc ON loc.shop_id=m.shop_id AND loc.id=m.location_id
 LEFT JOIN purchase_supplier_return_allocations a ON a.shop_id=r.shop_id AND a.return_id=r.id AND a.payable_id=r.payable_id
 LEFT JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id
 WHERE r.shop_id=$1 AND r.recorded_at>=($3::date::timestamp AT TIME ZONE 'Asia/Dhaka')
 AND r.recorded_at<(($4::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')
 ), scopes AS (SELECT unnest(ARRAY['branch','attributed','unattributed','shop']) AS scope)
 SELECT s.scope,count(e.credit)::text total,count(e.cost)::text known,(count(e.credit)-count(e.cost))::text unknown,
 COALESCE(sum(e.credit),0)::text credit,COALESCE(sum(e.credit) FILTER(WHERE e.cost IS NOT NULL),0)::text "knownCredit",
 COALESCE(sum(e.cost),0)::text cost FROM scopes s LEFT JOIN evidence e ON
 (s.scope='shop' OR (s.scope='branch' AND e.branch=$2) OR
 (s.scope='attributed' AND e.branch IS NOT NULL) OR (s.scope='unattributed' AND e.branch IS NULL))
 GROUP BY s.scope`,[shop,branch,from,to]);
 const by=Object.fromEntries(rows.map(r=>[r.scope,r]));
 if(rows.length!==4||['branch','attributed','unattributed','shop'].some(s=>!by[s])||
 rows.some(r=>[r.total,r.known,r.unknown,r.credit,r.knownCredit,r.cost].some(v=>!/^(0|[1-9]\d*)$/.test(v))||
 BigInt(r.known)+BigInt(r.unknown)!==BigInt(r.total)||BigInt(r.knownCredit)>BigInt(r.credit)))
 return g16Fail('G16_SUPPLIER_RETURN_FINANCE_INCOMPLETE');
 for(const key of ['total','known','unknown','credit','knownCredit','cost'] as const){
   if(BigInt(by.branch[key])>BigInt(by.attributed[key])||BigInt(by.attributed[key])+BigInt(by.unattributed[key])!==BigInt(by.shop[key]))
     return g16Fail('G16_SUPPLIER_RETURN_FINANCE_RECONCILIATION_FAILED');
 }
 const bucket=(r:Row)=>({total:r.total,known:r.known,unknown:r.unknown,creditMinor:r.credit,verifiedCreditMinor:r.knownCredit,
 verifiedCarryingCostMinor:r.cost,exactCarryingCostMinor:r.unknown==='0'?r.cost:null,
 verifiedVarianceMinor:String(BigInt(r.knownCredit)-BigInt(r.cost)),
 exactVarianceMinor:r.unknown==='0'?String(BigInt(r.credit)-BigInt(r.cost)):null});
 return {basis:'ORIGINAL_SUPPLIER_RETURN_CREDIT_VS_SHOP_CARRYING_COST' as const,cashIncluded:false as const,
 branch:bucket(by.branch),attributed:bucket(by.attributed),unattributed:bucket(by.unattributed),shop:bucket(by.shop)};
}
