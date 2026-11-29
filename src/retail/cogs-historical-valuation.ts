import type {PoolClient} from 'pg';
import {validateFinancePeriod} from '../branch/g16-finance-period.js';

/** Shop-wide physical valuation for ONE original product, never an allocated
 * branch asset or inventory ledger. Reconstruct an exact recorded-time state
 * only if original stock and immutable sidecar evidence agree. */
type HistoryRow={
 id:string;kind:string;occurred:Date|string;recorded:Date|string|null;
 before:string;after:string;delta:string;version:string|null;
 evidenceBefore:string|null;evidenceAfter:string|null;evidenceDelta:string|null;
 assetBefore:string|null;assetAfter:string|null;unknownBefore:string|null;unknownAfter:string|null;
 cost:string|null;purchaseReason:string|null;receiptCost:string|null;sourceEvidence:unknown;sourceReceipt:string|null;sourceVerified:boolean;
 reversedCost:string|null;reversedSaleValid:boolean;
};
type Opening={id:string;physical:string;asset:string;recorded:Date|string};
const UNSIGNED=/^(0|[1-9]\d*)$/,SIGNED=/^(0|-?[1-9]\d*)$/;
const micros=(x:Date|string)=>{
 const ms=new Date(x).getTime();
 if(!Number.isFinite(ms))return NaN;
 const fraction=typeof x==='string'?/\.(\d{1,6})Z$/.exec(x)?.[1]:undefined;
 const value=ms*1000+(fraction?Number(fraction.padEnd(6,'0').slice(3)):0);
 return Number.isSafeInteger(value)?value:NaN;
};
const exact=(s:string|null)=>s!==null&&UNSIGNED.test(s)?BigInt(s):null;
type State={physical:bigint;asset:bigint;unknown:bigint;version:bigint|null};
const result=(status:string,state:State|null,reason:string|null)=>({
 status,reason,physicalBase:state?.physical.toString()??null,
 unknownBase:state?.unknown.toString()??null,
 exactAssetMinor:status==='KNOWN'&&state?state.asset.toString():null,
 // A tainted WAC pool's residual asset balance is not a verified subtotal.
 valuationVersion:state?.version?.toString()??null
});
export function reconcileHistoricalValuation(opening:Opening|null,rows:readonly HistoryRow[],cutoff:Date|string){
 const at=micros(cutoff),anchor=opening?micros(opening.recorded):-Infinity;
 if(!Number.isFinite(at)||opening&&(!Number.isFinite(anchor)||anchor>=at))return result('UNKNOWN',null,'INVALID_TIME');
 let state:State|null=null;
 if(opening){
  const physical=exact(opening.physical),asset=exact(opening.asset);
  if(physical===null||asset===null||physical<=0n)return result('UNKNOWN',null,'INVALID_OPENING');
  state={physical,asset,unknown:0n,version:null};
 }
 // A movement before the cutoff with missing sidecar, or a transaction whose
 // two recorded times straddle a cutoff/approved opening, cannot be guessed.
 const relevant=rows.filter(r=>Math.max(micros(r.occurred),r.recorded?micros(r.recorded):-Infinity)>=anchor);
 if(relevant.some(r=>!Number.isFinite(micros(r.occurred))||r.recorded===null||
    !Number.isFinite(micros(r.recorded))||micros(r.occurred)>=at||micros(r.recorded)>=at||
    (opening&&(micros(r.occurred)<anchor)!==(micros(r.recorded)<anchor))))
   return result('UNKNOWN',null,'MISSING_OR_AMBIGUOUS_MOVEMENT_TIME');
 const sorted=[...relevant].sort((a,b)=>{
   const av=exact(a.version),bv=exact(b.version);
   return av===null||bv===null?0:av<bv?-1:av>bv?1:0;
 });
 if(!state&&sorted.length===0)return result('UNKNOWN',null,'NO_ORIGINAL_SOURCE');
 for(const r of sorted){
  const before=exact(r.before),after=exact(r.after),version=exact(r.version),
    ab=exact(r.assetBefore),aa=exact(r.assetAfter),ub=exact(r.unknownBefore),ua=exact(r.unknownAfter);
  if(before===null||after===null||version===null||ab===null||aa===null||ub===null||ua===null||
   !SIGNED.test(r.delta)||before+BigInt(r.delta)!==after||
   r.evidenceBefore!==r.before||r.evidenceAfter!==r.after||r.evidenceDelta!==r.delta||
   ub>before||ua>after||version<2n||(after===0n&&(aa!==0n||ua!==0n)))
   return result('UNKNOWN',null,'INVALID_MOVEMENT_EVIDENCE');
  if(!state){
    // No approved opening: first canonical zero balance may be used. A
    // historical nonzero unverified opening is not an invented cost.
    if(version!==2n||ub!==before||ab!==0n)return result('UNKNOWN',null,'MISSING_OPENING_CHAIN');
    state={physical:before,asset:ab,unknown:ub,version:1n};
  }
  if(state.physical!==before||state.asset!==ab||state.unknown!==ub||
    (state.version!==null&&state.version+1n!==version))
    return result('UNKNOWN',null,'VALUATION_CHAIN_GAP');
  // A known nonzero balance must result from a verified opening or an
  // original receipt/cost movement; arbitrary adjustment remains unknown.
  if(ua===0n&&after>0n){
    const cost=exact(r.cost),receipt=exact(r.receiptCost),reversed=exact(r.reversedCost);
    const source=r.sourceVerified&&Array.isArray(r.sourceEvidence)&&r.sourceEvidence.length>0&&
      r.sourceEvidence.every(v=>v&&typeof v.referenceId==='string'&&typeof v.sourceVersion==='string'&&
       ['APPROVED_OPENING','VERIFIED_RECEIPT'].includes(v.kind));
    const valid=ub===0n&&(
      (r.kind==='PURCHASE'&&r.cost===null&&r.purchaseReason==='NON_SALE_PURCHASE_ASSET'&&receipt!==null&&r.sourceReceipt!==null&&aa===ab+receipt)||
      (r.kind==='SALE'&&cost!==null&&source&&BigInt(r.delta)<0n&&aa===ab-cost)||
      (r.kind==='RETURN'&&cost!==null&&source&&BigInt(r.delta)>0n&&aa===ab+cost)||
      (r.kind==='VOID'&&cost!==null&&r.reversedSaleValid&&reversed===cost&&aa===ab+cost));
    if(!valid)return result('UNKNOWN',null,'UNVERIFIED_ASSET_CHANGE');
  }
  state={physical:after,asset:aa,unknown:ua,version};
 }
 return state&&state.unknown===0n?result('KNOWN',state,null):result('UNKNOWN',state,'UNVERIFIED_COST_POOL');
}

export async function loadHistoricalProductValuation(tx:PoolClient,shopId:string,productId:string,through:string){
 validateFinancePeriod(through,through);
 const meta=(await tx.query<{name:string;unit_code:string;cutoff:string;future:boolean;completeDay:boolean;created_at:string;stock_on_hand:string}>(`
  SELECT name,unit_code,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,stock_on_hand::text,
    to_char(LEAST(($3::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp()) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cutoff,
    $3::date>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date AS future,
    $3::date<(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date AS "completeDay"
  FROM catalog_products WHERE shop_id=$1 AND id=$2
 `,[shopId,productId,through])).rows[0];
 if(!meta)return null;
 if(meta.future)throw Error('COGS_HISTORICAL_FUTURE_DATE');
 const basis={shopId,productId,productName:meta.name,unitCode:meta.unit_code,through,
  cutoff:meta.cutoff,completeDay:meta.completeDay,scope:'SHOP_GLOBAL_PRODUCT' as const,
  basis:'ORIGINAL_RECORDED_MOVEMENT_AND_APPROVED_OPENING' as const,branchAllocationVerified:false as const};
 if(micros(meta.created_at)>=micros(meta.cutoff))return {...basis,...result('UNKNOWN',null,'PRODUCT_NOT_RECORDED_BY_CUTOFF')};
 const opening=(await tx.query<Opening>(`SELECT id,physical_base::text AS physical,approved_asset_minor::text AS asset,to_char(recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS recorded
  FROM cogs_opening_evidence WHERE shop_id=$1 AND product_id=$2 AND recorded_at<$3`,[shopId,productId,meta.cutoff])).rows[0]??null;
 // Only post-anchor movements and boundary-straddling rows are necessary.
 const rows=await tx.query<HistoryRow>(`
 SELECT m.id,m.kind,to_char(m.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS occurred,to_char(e.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS recorded,
   m.before_pieces::text AS before,m.after_pieces::text AS after,m.delta_pieces::text AS delta,
   e.valuation_version::text AS version,e.on_hand_before::text AS "evidenceBefore",e.on_hand_after::text AS "evidenceAfter",
   e.physical_base::text AS "evidenceDelta",e.asset_before::text AS "assetBefore",e.asset_after::text AS "assetAfter",
   e.unknown_before::text AS "unknownBefore",e.unknown_after::text AS "unknownAfter",e.cost_minor::text AS cost,
    e.unknown_reason AS "purchaseReason",
   e.source_evidence AS "sourceEvidence",
   CASE WHEN pol.id IS NOT NULL THEN pr.id END AS "sourceReceipt",
   CASE WHEN pol.id IS NOT NULL THEN pr.received_cost_minor::text END AS "receiptCost",
   COALESCE(jsonb_array_length(e.source_evidence) BETWEEN 1 AND 500 AND NOT EXISTS(
     SELECT 1 FROM jsonb_array_elements(e.source_evidence) x
     WHERE (
        (x->>'kind'='APPROVED_OPENING' AND EXISTS(
          SELECT 1 FROM cogs_opening_evidence o WHERE o.shop_id=m.shop_id AND o.product_id=m.product_id
            AND o.id::text=x->>'referenceId' AND o.recorded_at::text=x->>'sourceVersion' AND o.recorded_at<=e.recorded_at))
        OR (x->>'kind'='VERIFIED_RECEIPT' AND EXISTS(
          SELECT 1 FROM cogs_stock_events a JOIN purchase_receipt_lines l ON l.shop_id=a.shop_id AND l.id=a.source_purchase_receipt_line_id AND l.product_id=a.product_id
           JOIN purchase_order_lines pl ON pl.shop_id=l.shop_id AND pl.id=l.purchase_order_line_id AND pl.purchase_order_id=l.order_id AND pl.product_id=l.product_id
             AND l.received_pack_quantity*pl.base_units_per_pack=l.received_base_units
             AND l.received_cost_minor=ROUND(l.received_pack_quantity*pl.unit_cost_minor)
           JOIN stock_movements sm ON sm.shop_id=a.shop_id AND sm.id=a.stock_movement_id AND sm.kind='PURCHASE' AND sm.purchase_receipt_line_id=l.id
             AND sm.product_id=l.product_id AND sm.delta_pieces=l.received_base_units AND sm.before_pieces=l.stock_before AND sm.after_pieces=l.stock_after
              AND a.physical_base=sm.delta_pieces
              AND a.on_hand_before=sm.before_pieces
              AND a.on_hand_after=sm.after_pieces AND a.valuation_version>=2
              AND a.cost_minor IS NULL AND a.unknown_reason='NON_SALE_PURCHASE_ASSET'
               AND a.asset_after-a.asset_before=l.received_cost_minor
          WHERE a.shop_id=m.shop_id AND a.product_id=m.product_id AND a.kind='PURCHASE'
            AND l.id::text=x->>'referenceId' AND a.valuation_version::text=x->>'sourceVersion' AND a.valuation_version<e.valuation_version
            AND l.received_pack_quantity*pl.base_units_per_pack=l.received_base_units))
     ) IS NOT TRUE),false) AS "sourceVerified",
   re.cost_minor::text AS "reversedCost", (rm.id IS NOT NULL AND re.id IS NOT NULL AND re.unknown_reason IS NULL AND rm.delta_pieces=-m.delta_pieces) AS "reversedSaleValid"
 FROM stock_movements m
 LEFT JOIN cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id AND e.product_id=m.product_id
   AND e.kind=m.kind AND e.invoice_line_id IS NOT DISTINCT FROM m.invoice_line_id
 LEFT JOIN purchase_receipt_lines pr ON pr.shop_id=m.shop_id AND pr.id=m.purchase_receipt_line_id
   AND pr.id=e.source_purchase_receipt_line_id AND pr.product_id=m.product_id AND pr.received_base_units=m.delta_pieces
   AND pr.stock_before=m.before_pieces AND pr.stock_after=m.after_pieces
 LEFT JOIN purchase_order_lines pol ON pol.shop_id=pr.shop_id AND pol.id=pr.purchase_order_line_id AND pol.purchase_order_id=pr.order_id AND pol.product_id=pr.product_id
   AND pr.received_pack_quantity*pol.base_units_per_pack=pr.received_base_units
   AND pr.received_cost_minor=ROUND(pr.received_pack_quantity*pol.unit_cost_minor)
 LEFT JOIN stock_movements rm ON rm.shop_id=m.shop_id AND rm.id=m.reverses_id AND rm.product_id=m.product_id AND rm.invoice_line_id=m.invoice_line_id AND rm.kind='SALE'
 LEFT JOIN cogs_stock_events re ON re.shop_id=rm.shop_id AND re.stock_movement_id=rm.id AND re.product_id=rm.product_id AND re.kind='SALE'
 WHERE m.shop_id=$1 AND m.product_id=$2 AND (m.created_at<$3 OR e.recorded_at<$3)
  AND ($4::timestamptz IS NULL OR m.created_at>=$4 OR e.recorded_at>=$4)
 ORDER BY e.valuation_version NULLS LAST,m.id LIMIT 2001
 `,[shopId,productId,meta.cutoff,opening?.recorded??null]);
 if(rows.rows.length>2000)return {...basis,...result('UNKNOWN',null,'SCAN_LIMIT_EXCEEDED')};
 let value=reconcileHistoricalValuation(opening,rows.rows,meta.cutoff);
 if(!meta.completeDay&&value.physicalBase!==null&&value.physicalBase!==meta.stock_on_hand)
   value=result('UNKNOWN',null,'CURRENT_STOCK_RECONCILIATION_FAILED');
 return {...basis,...value,movementCount:rows.rows.length,openingEvidenceId:opening?.id??null};
}

/** Explicit bounded shop-wide scan. Include inactive tracked products and any
 * product with original stock evidence. Never sum quantities in mixed units or
 * multiply shop-wide WAC by current branch quantities. */
export async function loadHistoricalShopValuation(tx:PoolClient,shopId:string,through:string){
 validateFinancePeriod(through,through);
 const cap=50;
 const meta=(await tx.query<{cutoff:string;future:boolean;completeDay:boolean}>(`
 SELECT to_char(LEAST(($1::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka',transaction_timestamp()) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cutoff,
 $1::date>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date AS future,
 $1::date<(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date AS "completeDay"
 `,[through])).rows[0];
 if(meta.future)throw Error('COGS_HISTORICAL_FUTURE_DATE');
 const args=[shopId,meta.cutoff];
 const cohort=`FROM catalog_products p WHERE p.shop_id=$1 AND p.created_at<$2 AND (
 p.track_stock OR p.stock_on_hand<>0 OR
 EXISTS(SELECT 1 FROM stock_movements m WHERE m.shop_id=p.shop_id AND m.product_id=p.id AND m.created_at<$2) OR
 EXISTS(SELECT 1 FROM cogs_opening_evidence o WHERE o.shop_id=p.shop_id AND o.product_id=p.id AND o.recorded_at<$2)
 )`;
 const count=(await tx.query<{n:string}>('SELECT count(*)::text n '+cohort,args)).rows[0].n;
 const basis={shopId,through,cutoff:meta.cutoff,completeDay:meta.completeDay,
   scope:'SHOP_GLOBAL_TRACKED_COHORT' as const,branchAllocationVerified:false as const,
   estimatedHistoricTrackingState:false as const,totalProducts:count,scanLimit:cap};
 if(BigInt(count)>BigInt(cap))return {...basis,state:'TOO_LARGE' as const,knownProducts:null,unknownProducts:null,
  verifiedOnlyAssetMinor:null,exactAssetMinor:null,products:[]};
 const ids=(await tx.query<{id:string}>('SELECT p.id '+cohort+' ORDER BY p.id LIMIT '+cap,args)).rows;
 if(BigInt(ids.length)!==BigInt(count))throw Error('COGS_HISTORICAL_COHORT_DRIFT');
 const products=[];let known=0,subtotal=0n;
 for(const {id} of ids){
  const value=await loadHistoricalProductValuation(tx,shopId,id,through);
  if(!value||value.cutoff!==basis.cutoff)throw Error('COGS_HISTORICAL_COHORT_DRIFT');
  if(value.exactAssetMinor!==null){known++;subtotal+=BigInt(value.exactAssetMinor);}
  products.push(value);
 }
 const unknown=ids.length-known;
 return {...basis,state:'COMPLETE_SCAN' as const,knownProducts:known,unknownProducts:unknown,
  verifiedOnlyAssetMinor:subtotal.toString(),exactAssetMinor:unknown===0?subtotal.toString():null,products};
}
