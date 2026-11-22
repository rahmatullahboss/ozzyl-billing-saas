/** Exact sealed physical groups for the existing G10 quote and the future
 * original-owner locked exchange adapter. This does NOT post stock or money.
 * Current availability must never equate loose base units with sealed packs.
 */
import type {PoolClient} from 'pg';
type Tx=Pick<PoolClient,'query'>;
export type ExchangePackOption={physicalId:string;factor:number;kind:'BOX'|'CARTON'};
export type ExchangePackSelection={required:boolean;eligibleCount:number;requestedCount:number;selected:ExchangePackOption[];selectionVerified:boolean};
export class G10PackEvidenceError extends Error{
 constructor(readonly code:string,readonly statusCode=409){super(code);this.name='G10PackEvidenceError';}
}
const fail=(code:string):never=>{throw new G10PackEvidenceError(code);};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateExchangePackSelection(required:boolean,quantity:string,factor:string,options:ExchangePackOption[],ids?:readonly string[]):ExchangePackSelection{
 if(!required){if(ids?.length)fail('G10_PACK_SELECTION_NOT_APPLICABLE');return {required:false,eligibleCount:0,requestedCount:0,selected:[],selectionVerified:true};}
 const count=Number(quantity),base=Number(factor);
 if(!/^(?:[1-9][0-9]*)(?:\.0{1,3})?$/.test(quantity)||!Number.isSafeInteger(count)||count<1||count>500||!Number.isSafeInteger(base)||base<=1)fail('G10_PACK_WHOLE_QUANTITY_REQUIRED');
 if(options.some(o=>!uuid.test(o.physicalId)||o.factor!==base||!['BOX','CARTON'].includes(o.kind))||new Set(options.map(o=>o.physicalId)).size!==options.length)fail('G10_PACK_EVIDENCE_INVALID');
 if(options.length<count)fail('G10_PACK_EXACT_STOCK_SHORTAGE');
 const supplied=(ids??[]).map(id=>id.toLowerCase()),byId=new Map(options.map(o=>[o.physicalId.toLowerCase(),o]));
 if(supplied.length&&(supplied.length!==count||supplied.some(id=>!uuid.test(id)||!byId.has(id))||new Set(supplied).size!==supplied.length))fail('G10_PACK_EXACT_SELECTION_REQUIRED');
 return {required:true,eligibleCount:options.length,requestedCount:count,selected:supplied.map(id=>byId.get(id)!),selectionVerified:supplied.length===count};
}
export async function readG10ExactPackQuoteTx(tx:Tx,input:{shopId:string;lineId:string;originalProductId:string;replacementProductId:string;sourceLocationId:string;originalFactor:string;replacementFactor:string;originalCode:string;replacementCode:string;originalQuantity:string;replacementQuantity:string;originalSerialTracked:boolean;replacementSerialTracked:boolean;replacementSellingUnitId:string|null;originalIds?:readonly string[];replacementIds?:readonly string[]}){
 const oldRequired=input.originalSerialTracked&&Number(input.originalFactor)>1;
 const nextRequired=input.replacementSerialTracked&&Number(input.replacementFactor)>1;
 if(!oldRequired&&!nextRequired){
  if(input.originalIds?.length||input.replacementIds?.length)fail('G10_PACK_SELECTION_NOT_APPLICABLE');
  return null;
 }
 if((oldRequired&&!['BOX','CARTON'].includes(input.originalCode))||(nextRequired&&(!['BOX','CARTON'].includes(input.replacementCode)||!input.replacementSellingUnitId)))fail('G10_PACK_UNIT_UNSUPPORTED');
 const ready=(await tx.query<{ready:boolean}>(`SELECT to_regclass('public.electronics_serial_pack_invoice_groups') IS NOT NULL
   AND to_regprocedure('public.electronics_pack_verify_whole_transition()') IS NOT NULL AS ready`)).rows[0]?.ready;
 if(!ready)fail('G10_PACK_SCHEMA_PENDING');
 // Historical group identity is immutable; every original member must still
 // belong to the delivered line and witnessed sealed group in original custody.
 const old=oldRequired?(await tx.query<ExchangePackOption>(`SELECT g.container_id AS "physicalId",g.selling_factor::int factor,g.kind
   FROM electronics_serial_pack_invoice_groups g
   JOIN electronics_serial_pack_containers c ON c.shop_id=g.shop_id AND c.id=g.container_id
   WHERE g.shop_id=$1 AND g.invoice_line_id=$2 AND g.product_id=$3 AND g.location_id=$4
     AND g.source_kind='RESERVE' AND g.selling_factor=$5::int AND g.kind=$6
     AND c.product_id=g.product_id AND c.location_id=g.location_id AND c.state='SEALED' AND c.parent_carton_id IS NULL AND c.kind=g.kind
     AND cardinality(g.unit_ids)=g.selling_factor
     AND g.selling_factor=(SELECT count(*) FROM electronics_serial_units u
       JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
       JOIN electronics_serial_pack_containers b ON b.shop_id=m.shop_id AND b.id=m.box_id
       WHERE u.shop_id=g.shop_id AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=g.invoice_line_id AND u.state='DELIVERED'
        AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=g.location_id
        AND m.location_id=g.location_id AND m.box_id=ANY(g.box_ids) AND b.state='SEALED'
        AND (b.id=c.id OR b.parent_carton_id=c.id))
   ORDER BY g.container_id LIMIT 501`,[input.shopId,input.lineId,input.originalProductId,input.sourceLocationId,input.originalFactor,input.originalCode])).rows:[];
 // Mirror the original checkout picker, plus exact sealed/nested member state.
 // Parent carton members cannot separately qualify as saleable standalone boxes.
 const next=nextRequired?(await tx.query<ExchangePackOption>(`SELECT c.id AS "physicalId",su.base_units_per_unit::int factor,c.kind
   FROM electronics_serial_pack_containers c JOIN product_selling_units su ON su.shop_id=c.shop_id AND su.product_id=c.product_id
   WHERE c.shop_id=$1 AND c.product_id=$2 AND c.location_id=$3 AND su.id=$4 AND su.active
     AND su.base_units_per_unit=$5::bigint AND su.code=$6 AND c.kind=su.code AND c.state='SEALED' AND c.parent_carton_id IS NULL
     AND su.base_units_per_unit=(SELECT count(*) FROM electronics_serial_pack_memberships m
       JOIN electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id AND u.product_id=m.product_id AND u.receipt_line_id=m.receipt_line_id
       JOIN electronics_serial_pack_containers b ON b.shop_id=m.shop_id AND b.id=m.box_id
       WHERE m.shop_id=c.shop_id AND m.product_id=c.product_id AND m.location_id=c.location_id
         AND m.receipt_line_id=c.receipt_line_id AND m.batch_key=c.batch_key AND m.expiry_date IS NOT DISTINCT FROM c.expiry_date
         AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
         AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=c.location_id
         AND b.state='SEALED' AND (b.id=c.id OR b.parent_carton_id=c.id))
   ORDER BY c.id LIMIT 501`,[input.shopId,input.replacementProductId,input.sourceLocationId,input.replacementSellingUnitId,input.replacementFactor,input.replacementCode])).rows:[];
 // Bound the candidate search; exact scans outside the first 501 must not silently
 // pass or be represented as proven. Large inventory requires a paged picker.
 if(old.length>500||next.length>500)fail('G10_PACK_QUOTE_SELECTION_LIMIT');
 const original=validateExchangePackSelection(oldRequired,input.originalQuantity,input.originalFactor,old,input.originalIds);
 const replacement=validateExchangePackSelection(nextRequired,input.replacementQuantity,input.replacementFactor,next,input.replacementIds);
 if(original.selected.some(o=>replacement.selected.some(n=>o.physicalId===n.physicalId)))fail('G10_PACK_REPLACEMENT_MUST_DIFFER');
 return {original,replacement,selectionVerified:original.selectionVerified&&replacement.selectionVerified,advisoryOnly:true as const};
}
