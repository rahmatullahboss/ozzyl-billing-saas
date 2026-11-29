import type {PoolClient} from 'pg';

/** Source evidence is read from the existing non-rewritable SQL 055 ledger,
 * not copied from today's mutable catalog cost/price or supplier payment. */
export type CostProofStatus=
  'ORIGINAL_RECEIPT_VERIFIED'|'APPROVED_OPENING_SOURCE'|
  'POOLED_WAC_SOURCE_VERIFIED'|'INSPECTED_RETURN_COST_VERIFIED'|
  'ORIGINAL_SALE_REFUND_COST_VERIFIED'|'MIXED_REFUND_RESTORED_COST_VERIFIED'|'SUPPLIER_RETURN_CARRYING_COST_VERIFIED'|'DISPOSAL_CARRYING_COST_VERIFIED'|
  'UNKNOWN_ORIGINAL_RECEIPT'|'UNKNOWN_SOURCE_LINK'|'UNKNOWN_PHYSICAL_COST'|
  'UNKNOWN_STOCK_MOVEMENT'|'UNKNOWN_SOURCE_COUNT'|'UNKNOWN_COST_DIRECTION';
type MovementRow={
  id:string;shop_id:string;product_id:string;kind:string;delta_pieces:string;
  invoice_line_id:string|null;purchase_receipt_line_id:string|null;
  purchase_supplier_return_id:string|null;order_return_id:string|null;
  order_partial_return_id:string|null;created_at:Date|string;
  evidence_id:string|null;valuation_version:string|null;
  cost_minor:string|null;unknown_reason:string|null;source_evidence:unknown;
  exact_asset_delta?:boolean;refund_sources_equal?:boolean;
  nonstock_salvage_event_id?:string|null;nonstock_salvage_proven?:boolean;
  source_purchase_receipt_line_id:string|null;
  receipt_id:string|null;receipt_base:string|null;receipt_cost_minor:string|null;
   purchase_event_source_valid?:boolean;
  receipt_pack_quantity:string|null;receipt_base_per_pack:string|null;
  supplier_source_receipt_line_id:string|null;source_base:string|null;
  source_cost_minor:string|null;source_pack_quantity:string|null;
  source_base_per_pack:string|null;
  reverses_id:string|null;reversed_sale_movement_id:string|null;
  reversed_sale_delta_pieces:string|null;reversed_sale_evidence_id:string|null;
  reversed_sale_cost_minor:string|null;reversed_sale_unknown_reason:string|null;
  reversed_sale_source_evidence:unknown;refund_reversal_count:string|null;
};
type VerifiedSourceRow={id:string;kind:string;product_id:string;version:string};
type SourceRef={kind:'VERIFIED_RECEIPT'|'APPROVED_OPENING';referenceId:string;sourceVersion:string};
export type CogsPhysicalEvidenceEntry=Readonly<{
  movementId:string;productId:string;movementKind:string;movementBase:string;
  invoiceLineId:string|null;recordedAt:string;status:CostProofStatus;
  /** Verified original PURCHASE receipt, NOT a supplier-return cost delta. */
  originalReceiptLineId:string|null;originalReceiptBase:string|null;
  originalReceiptCostMinor:string|null;
  originalReceiptPackQuantity:string|null;originalReceiptBasePerPack:string|null;
  verifiedPhysicalCostMinor:string|null;
  /** Original SALE COGS reversal is distinct from restoring pooled inventory assets. */
  inventoryAssetDeltaVerified:boolean;
  underlyingUnknownReason:string|null;
  originalSources:readonly SourceRef[];
  /** WAC can cite multiple true receipt sources yet cannot assign an exact lot. */
  exactSaleLotAttributed:false;
  supplierCreditIsNotCost:true;
  providerSettlementIncluded:false;
  netProfitMinor:null;
}>;

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unsigned=/^(0|[1-9]\d*)$/;
const signed=/^(0|-[1-9]\d*|[1-9]\d*)$/;
const maxSourceRefs=500;
/** Exact original receipt-pack conversion; no floats or synthetic COGS. */
export function hasExactReceiptPackEvidence(
  quantity:string|null,basePerPack:string|null,receivedBase:string|null):boolean{
  if(!quantity||!basePerPack||!receivedBase||
    !/^(?:0|[1-9]\d*)(?:\.\d{1,3})?$/.test(quantity)||
    !unsigned.test(basePerPack)||!unsigned.test(receivedBase))return false;
  const [whole,fraction='']=quantity.split('.');
  const packs=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  const base=BigInt(basePerPack),received=BigInt(receivedBase);
  return packs>0n&&base>0n&&received>0n&&
    packs*base===received*1000n;
}
const identity=(s:unknown):s is SourceRef=>{
  if(!s||typeof s!=='object'||Array.isArray(s))return false;
  const v=s as Record<string,unknown>;
  return (v.kind==='VERIFIED_RECEIPT'||v.kind==='APPROVED_OPENING')&&
    typeof v.referenceId==='string'&&uuid.test(v.referenceId)&&
    typeof v.sourceVersion==='string'&&v.sourceVersion.trim().length>0;
};
const sourceKey=(kind:string,id:string)=>kind+':'+id.toLowerCase();

export const COGS_PHYSICAL_PROOF_SQL=`
 SELECT m.id,m.shop_id,m.product_id,m.kind,m.delta_pieces::text,m.reverses_id,
  m.invoice_line_id,m.purchase_receipt_line_id,m.purchase_supplier_return_id,
  m.order_return_id,m.order_partial_return_id,m.created_at,
  e.id AS evidence_id,e.valuation_version::text,e.cost_minor::text,
  e.unknown_reason,e.source_evidence,e.source_purchase_receipt_line_id,
   COALESCE(e.kind='PURCHASE' AND e.physical_base=m.delta_pieces
     AND e.on_hand_before=m.before_pieces AND e.on_hand_after=m.after_pieces
     AND e.valuation_version>=2
     AND e.cost_minor IS NULL AND e.unknown_reason='NON_SALE_PURCHASE_ASSET'
     AND e.asset_after-e.asset_before=pr.received_cost_minor,false) AS purchase_event_source_valid,
  COALESCE(e.physical_base=m.delta_pieces AND e.on_hand_before=m.before_pieces AND e.on_hand_after=m.after_pieces
    AND e.unknown_before=0 AND e.unknown_after=0 AND e.unknown_reason IS NULL AND e.cost_minor IS NOT NULL
    AND CASE WHEN m.kind IN('DAMAGE','SUPPLIER_RETURN') THEN m.delta_pieces<0 AND e.asset_before-e.asset_after=e.cost_minor
             WHEN m.kind IN('REFUND','RETURN') THEN m.delta_pieces>0 AND e.asset_after-e.asset_before=e.cost_minor ELSE false END,false) AS exact_asset_delta,
  COALESCE(e.source_evidence=original.source_evidence,false) AS refund_sources_equal,
  to_jsonb(m)->>'nonstock_salvage_event_id' AS nonstock_salvage_event_id,
  COALESCE(EXISTS(SELECT 1 FROM electronics_serial_events se
    JOIN electronics_serial_events origin ON origin.shop_id=se.shop_id AND origin.id::text=to_jsonb(se)->>'nonstock_origin_event_id'
      AND origin.unit_id=se.unit_id AND origin.event_type='RETURNED'
    JOIN electronics_serial_units u ON u.shop_id=se.shop_id AND u.id=se.unit_id AND u.product_id=m.product_id
    WHERE se.shop_id=m.shop_id AND se.id::text=to_jsonb(m)->>'nonstock_salvage_event_id'
      AND se.event_type='NONSTOCK_SALVAGED' AND se.invoice_line_id=m.invoice_line_id AND origin.invoice_line_id=m.invoice_line_id
      AND se.actor_user_id=m.actor_user_id
      -- Older registered schemas have no location_id. Absent evidence is NULL,
      -- never an equality match or proof of a protected salvage restoration.
      AND to_jsonb(se)->>'nonstock_destination_id'=to_jsonb(m)->>'location_id'
      AND m.kind='RETURN' AND m.delta_pieces=1),false) AS nonstock_salvage_proven,
  pr.id AS receipt_id,pr.received_base_units::text AS receipt_base,
  pr.received_cost_minor::text AS receipt_cost_minor,
  pr.received_pack_quantity::text AS receipt_pack_quantity,
  pol.base_units_per_pack::text AS receipt_base_per_pack,
  reversed.id AS reversed_sale_movement_id,
  reversed.delta_pieces::text AS reversed_sale_delta_pieces,
  original.id AS reversed_sale_evidence_id,
  original.cost_minor::text AS reversed_sale_cost_minor,
  original.unknown_reason AS reversed_sale_unknown_reason,
  original.source_evidence AS reversed_sale_source_evidence,
  duplicates.n AS refund_reversal_count,
  sr.purchase_receipt_line_id AS supplier_source_receipt_line_id,
  spr.received_base_units::text AS source_base,
  spr.received_cost_minor::text AS source_cost_minor,
  spr.received_pack_quantity::text AS source_pack_quantity,
  spol.base_units_per_pack::text AS source_base_per_pack
 FROM stock_movements m
 LEFT JOIN cogs_stock_events e ON e.shop_id=m.shop_id
   AND e.stock_movement_id=m.id AND e.product_id=m.product_id
   AND e.kind=m.kind
   AND e.invoice_line_id IS NOT DISTINCT FROM m.invoice_line_id
 LEFT JOIN purchase_receipt_lines pr ON pr.shop_id=m.shop_id
   AND pr.id=m.purchase_receipt_line_id AND pr.product_id=m.product_id
 LEFT JOIN purchase_order_lines pol ON pol.shop_id=pr.shop_id
   AND pol.id=pr.purchase_order_line_id AND pol.purchase_order_id=pr.order_id AND pol.product_id=pr.product_id
   AND pr.received_pack_quantity*pol.base_units_per_pack=pr.received_base_units
   AND pr.received_cost_minor=ROUND(pr.received_pack_quantity*pol.unit_cost_minor)
 LEFT JOIN stock_movements reversed ON reversed.shop_id=m.shop_id
   AND reversed.id=m.reverses_id AND reversed.kind='SALE'
   AND reversed.product_id=m.product_id AND reversed.invoice_line_id=m.invoice_line_id
 LEFT JOIN cogs_stock_events original ON original.shop_id=reversed.shop_id
   AND original.stock_movement_id=reversed.id AND original.kind='SALE'
   AND original.product_id=reversed.product_id AND original.invoice_line_id=reversed.invoice_line_id
 LEFT JOIN LATERAL (
   SELECT COUNT(*)::text AS n FROM stock_movements d
   WHERE m.kind='REFUND' AND d.shop_id=m.shop_id
     AND d.kind='REFUND' AND d.reverses_id=m.reverses_id
 ) duplicates ON TRUE
 LEFT JOIN purchase_supplier_returns sr ON sr.shop_id=m.shop_id
   AND sr.id=m.purchase_supplier_return_id AND sr.product_id=m.product_id
 LEFT JOIN purchase_receipt_lines spr ON spr.shop_id=sr.shop_id
   AND spr.id=sr.purchase_receipt_line_id AND spr.product_id=sr.product_id
 LEFT JOIN purchase_order_lines spol ON spol.shop_id=spr.shop_id
   AND spol.id=spr.purchase_order_line_id AND spol.purchase_order_id=spr.order_id AND spol.product_id=spr.product_id
   AND spr.received_pack_quantity*spol.base_units_per_pack=spr.received_base_units
   AND spr.received_cost_minor=ROUND(spr.received_pack_quantity*spol.unit_cost_minor)
 WHERE m.shop_id=$1 AND m.product_id=$2
 ORDER BY m.created_at DESC,m.id DESC LIMIT $3`;

/** SQL 055's PURCHASE row stores its movement ID for its own event, but
 * SALE/RETURN source_evidence cites the original PURCHASE valuation_version.
 * Compare against that exact immutable event version; opening cites recorded_at.
 * A source/version mismatch must remain UNKNOWN.
 * no client or mutable catalog data participates. */
const SOURCE_LOOKUP_SQL=`
 SELECT e.source_purchase_receipt_line_id AS id,
  'VERIFIED_RECEIPT'::text AS kind,e.product_id,
  e.valuation_version::text AS version
 FROM cogs_stock_events e
 JOIN purchase_receipt_lines pr ON pr.shop_id=e.shop_id
  AND pr.id=e.source_purchase_receipt_line_id AND pr.product_id=e.product_id
 JOIN purchase_order_lines pol ON pol.shop_id=pr.shop_id
  AND pol.id=pr.purchase_order_line_id AND pol.purchase_order_id=pr.order_id AND pol.product_id=pr.product_id
  AND (pr.received_pack_quantity*pol.base_units_per_pack)=pr.received_base_units
  AND pr.received_cost_minor=ROUND(pr.received_pack_quantity*pol.unit_cost_minor)
 JOIN stock_movements m ON m.shop_id=e.shop_id
  AND m.id=e.stock_movement_id AND m.kind='PURCHASE' AND m.product_id=pr.product_id AND m.purchase_receipt_line_id=pr.id
  AND m.delta_pieces=pr.received_base_units
  AND m.before_pieces=pr.stock_before AND m.after_pieces=pr.stock_after
   AND e.physical_base=m.delta_pieces AND e.on_hand_before=m.before_pieces
   AND e.on_hand_after=m.after_pieces AND e.valuation_version>=2
   AND e.cost_minor IS NULL AND e.unknown_reason='NON_SALE_PURCHASE_ASSET'
   AND e.asset_after-e.asset_before=pr.received_cost_minor
 WHERE e.shop_id=$1 AND e.product_id=$2 AND e.kind='PURCHASE'
  AND e.source_purchase_receipt_line_id=ANY($3::uuid[])
 UNION ALL
 SELECT o.id,'APPROVED_OPENING'::text,o.product_id,
   o.recorded_at::text AS version
 FROM cogs_opening_evidence o
 WHERE o.shop_id=$1 AND o.product_id=$2 AND o.id=ANY($3::uuid[])`;

export function classifyOriginalCogsEvidence(
  rows:readonly MovementRow[],sources:readonly VerifiedSourceRow[]):CogsPhysicalEvidenceEntry[]{
  const seen=new Map<string,string>();
  for(const s of sources){
    if(!uuid.test(s.id))continue;
    const key=sourceKey(s.kind,s.id);
    if(seen.has(key)&&seen.get(key)!==s.version)
      throw Error('COGS_AMBIGUOUS_IMMUTABLE_ORIGINAL_SOURCE');
    seen.set(key,s.version);
  }
  return rows.map(r=>{
    const hasValidDirection=signed.test(r.delta_pieces)&&
      BigInt(r.delta_pieces)!==0n&&
      ((r.kind==='SALE'||r.kind==='SUPPLIER_RETURN'||r.kind==='DAMAGE')
        ?BigInt(r.delta_pieces)<0n
        :r.kind==='RETURN'||r.kind==='REFUND'||r.kind==='PURCHASE'
          ?BigInt(r.delta_pieces)>0n:true);
    // Original SALE can prove COGS even where historical REFUND sidecar
    // coverage is unknown. Mark asset restoration only with matching snapshot.
    const rawSources=r.kind==='REFUND'
      ?r.reversed_sale_source_evidence:r.source_evidence;
    const validArray=Array.isArray(rawSources)&&rawSources.length>0&&
      rawSources.length<=maxSourceRefs&&rawSources.every(identity);
    const originalSources:SourceRef[]=validArray
      ? (rawSources as SourceRef[]).map(s=>({...s})): [];
    const provenanceVerified=validArray&&originalSources.every(s=>{
      const version=seen.get(sourceKey(s.kind,s.referenceId));
      return version!==undefined&&
        (s.kind==='VERIFIED_RECEIPT'?version===s.sourceVersion:
          Number.isFinite(Date.parse(version))&&
          Number.isFinite(Date.parse(s.sourceVersion))&&
          Date.parse(version)===Date.parse(s.sourceVersion));
    });
    let status:CostProofStatus='UNKNOWN_PHYSICAL_COST';
    let provenCost:string|null=null;
    let receiptLineId:string|null=null,receiptBase:string|null=null,
      receiptCost:string|null=null,packQuantity:string|null=null,
      basePerPack:string|null=null;
    if(r.kind==='PURCHASE'){
      receiptLineId=r.receipt_id;
      receiptBase=r.receipt_base;
      receiptCost=r.receipt_cost_minor;
      packQuantity=r.receipt_pack_quantity;basePerPack=r.receipt_base_per_pack;
      if(!hasExactReceiptPackEvidence(packQuantity,basePerPack,receiptBase)||
        !receiptLineId||!receiptBase||receiptCost===null||
        !unsigned.test(receiptBase)||!unsigned.test(receiptCost)||
        !signed.test(r.delta_pieces)||BigInt(r.delta_pieces)<=0n||
        r.delta_pieces!==receiptBase||
        r.source_purchase_receipt_line_id!==receiptLineId||
         r.purchase_event_source_valid!==true)
        status='UNKNOWN_ORIGINAL_RECEIPT';
      else status='ORIGINAL_RECEIPT_VERIFIED';
    }else if(r.kind==='SUPPLIER_RETURN'){
      receiptLineId=r.supplier_source_receipt_line_id;
      receiptBase=r.source_base;
      receiptCost=r.source_cost_minor;
      packQuantity=r.source_pack_quantity;basePerPack=r.source_base_per_pack;
      // Original receipt cost and actual carrying cost are different facts.
      status=receiptLineId&&receiptBase&&receiptCost!==null&&
        hasExactReceiptPackEvidence(packQuantity,basePerPack,receiptBase)
        ?'UNKNOWN_PHYSICAL_COST':'UNKNOWN_ORIGINAL_RECEIPT';
      if(status==='UNKNOWN_PHYSICAL_COST'&&hasValidDirection&&r.exact_asset_delta===true&&r.evidence_id&&
        r.cost_minor!==null&&unsigned.test(r.cost_minor)&&r.unknown_reason===null&&provenanceVerified){
        status='SUPPLIER_RETURN_CARRYING_COST_VERIFIED';provenCost=r.cost_minor;
      }
    }else if(r.kind==='REFUND'){
      if(!hasValidDirection)status='UNKNOWN_COST_DIRECTION';
      else if(!r.reverses_id||r.reverses_id!==r.reversed_sale_movement_id||
        !r.invoice_line_id||r.refund_reversal_count!=='1'||
        !signed.test(r.reversed_sale_delta_pieces??'')||
        -BigInt(r.reversed_sale_delta_pieces!)<BigInt(r.delta_pieces)||
        !r.reversed_sale_evidence_id||
        r.reversed_sale_unknown_reason!==null||
        r.reversed_sale_cost_minor===null||
        !unsigned.test(r.reversed_sale_cost_minor))
        status='UNKNOWN_PHYSICAL_COST';
      else if(!validArray||!provenanceVerified)status='UNKNOWN_SOURCE_LINK';
      else{
        const sold=-BigInt(r.reversed_sale_delta_pieces!),restored=BigInt(r.delta_pieces);
        if(sold===restored){
          status='ORIGINAL_SALE_REFUND_COST_VERIFIED';provenCost=r.reversed_sale_cost_minor;
        }else{
          const expected=(2n*BigInt(r.reversed_sale_cost_minor)*restored+sold)/(2n*sold);
          // Original protected mixed receipt writer is the only path producing
          // this exact cost snapshot. Historical partial reversal without the
          // actual immutable restoration remains unknown.
          if(r.exact_asset_delta===true&&r.refund_sources_equal===true&&r.evidence_id&&
            r.unknown_reason===null&&r.cost_minor===String(expected)){
            status='MIXED_REFUND_RESTORED_COST_VERIFIED';provenCost=r.cost_minor;
          }
        }
      }
    }else if(!hasValidDirection)status='UNKNOWN_COST_DIRECTION';
    else if(r.evidence_id===null)status='UNKNOWN_STOCK_MOVEMENT';
    else if(r.cost_minor===null||!unsigned.test(r.cost_minor)||
      r.unknown_reason!==null)status='UNKNOWN_PHYSICAL_COST';
    else if(!validArray)status=Array.isArray(rawSources)&&rawSources.length>maxSourceRefs
      ?'UNKNOWN_SOURCE_COUNT':'UNKNOWN_SOURCE_LINK';
    else if(!provenanceVerified)status='UNKNOWN_SOURCE_LINK';
    else if(r.kind==='SALE'){
      status=originalSources.length===1&&originalSources[0].kind==='APPROVED_OPENING'
        ?'APPROVED_OPENING_SOURCE':'POOLED_WAC_SOURCE_VERIFIED';
      provenCost=r.cost_minor;
    }else if(r.kind==='DAMAGE'&&r.exact_asset_delta===true){
      status='DISPOSAL_CARRYING_COST_VERIFIED';provenCost=r.cost_minor;
    }else if(r.kind==='RETURN'&&(r.nonstock_salvage_event_id
      ?r.nonstock_salvage_proven===true&&r.exact_asset_delta===true
      :Boolean(r.order_return_id||r.order_partial_return_id))&&
      signed.test(r.delta_pieces)&&BigInt(r.delta_pieces)>0n&&r.invoice_line_id){
      status='INSPECTED_RETURN_COST_VERIFIED';provenCost=r.cost_minor;
    }else status='UNKNOWN_PHYSICAL_COST';
    if(status==='UNKNOWN_ORIGINAL_RECEIPT')receiptCost=null;
    return {
      movementId:r.id,productId:r.product_id,movementKind:r.kind,
      movementBase:r.delta_pieces,invoiceLineId:r.invoice_line_id,
      recordedAt:new Date(r.created_at).toISOString(),
      status,originalReceiptLineId:receiptLineId,originalReceiptBase:receiptBase,
      originalReceiptCostMinor:receiptCost,originalReceiptPackQuantity:packQuantity,
      originalReceiptBasePerPack:basePerPack,
      verifiedPhysicalCostMinor:provenCost,
      inventoryAssetDeltaVerified:status==='POOLED_WAC_SOURCE_VERIFIED'||
        status==='APPROVED_OPENING_SOURCE'||status==='INSPECTED_RETURN_COST_VERIFIED'||
        status==='SUPPLIER_RETURN_CARRYING_COST_VERIFIED'||status==='DISPOSAL_CARRYING_COST_VERIFIED'||
        status==='MIXED_REFUND_RESTORED_COST_VERIFIED'||
        (status==='ORIGINAL_SALE_REFUND_COST_VERIFIED'&&r.exact_asset_delta===true&&r.refund_sources_equal===true&&
          r.evidence_id!==null&&r.cost_minor===provenCost&&r.unknown_reason===null),
      underlyingUnknownReason:r.unknown_reason,
      originalSources:provenanceVerified?originalSources:[],
      exactSaleLotAttributed:false as const,
      supplierCreditIsNotCost:true as const,
      providerSettlementIncluded:false as const,netProfitMinor:null as null
    };
  });
}

/** Bounded Owner-only caller, read-only repeatable-read scopedTx. No writes. */
export async function loadPhysicalCogsEvidence(tx:PoolClient,shopId:string,
  productId:string,limit:number){
  if(!uuid.test(shopId)||!uuid.test(productId)||
    !Number.isSafeInteger(limit)||limit<1||limit>100)
    throw Error('COGS_INVALID_PROOF_QUERY');
  const result=await tx.query<MovementRow>(COGS_PHYSICAL_PROOF_SQL,[shopId,productId,limit+1]);
  const moreHistoricalMovementsAvailable=result.rows.length>limit;
  const limitedRows=result.rows.slice(0,limit);
  const ids=[...new Set(limitedRows.flatMap(r=>{
    const sources=r.kind==='REFUND'
      ?r.reversed_sale_source_evidence:r.source_evidence;
    return Array.isArray(sources)
      ?sources.filter(identity).map((s:SourceRef)=>s.referenceId):[];
  }))];
  const proof=ids.length>0?await tx.query<VerifiedSourceRow>(
    SOURCE_LOOKUP_SQL,[shopId,productId,ids]):{rows:[] as VerifiedSourceRow[]};
  const entries=classifyOriginalCogsEvidence(limitedRows,proof.rows);
  return {shopId,productId,limit,events:entries,
    moreHistoricalMovementsAvailable,
    recordedEventPageExhausted:!moreHistoricalMovementsAvailable,
    originalReceiptCostIsNotReturnCost:true as const,
    exactSaleLotAttributionCertified:false as const,
    costWriterChanged:false as const,
    providerSettlementIncluded:false as const,netProfitMinor:null as null};
}
