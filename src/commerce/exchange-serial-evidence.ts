/** Exact serial evidence for the existing legacy G10 transaction only.
 * No stock, invoice, warranty or money writes. ACTIVE G16 remains denied by its owner gate.
 */
import type {PoolClient} from 'pg';
import {verifySerialBatch} from '../electronics-serial-domain.js';
import {serialPostingEnabled} from '../electronics-serial-canonical.js';
import {quantityToBaseUnits,type UnitCode} from '../../shared/quantity-units.js';
import type {ExchangeIntent} from './exchange-preflight.js';

export class ExchangeSerialError extends Error{
  readonly statusCode=409;
  constructor(readonly code:string){super(code);}
}
type Unit={id:string;serial_key:string;product_id:string;receipt_line_id:string;state:string;invoice_line_id:string|null;handover_line_id:string|null};
export type LockedExchangeSerials={old:Unit[];replacement:Unit[];warrantyClaim?:{id:string;originalWarrantyId:string;coveragePolicy:'NEW_SALE_TERMS'|'REMAINING_ORIGINAL_TERMS';customerAgreedSubstituteOrUpgrade?:true}};
export type ExchangeSerialReceipt={
  returned:{unitId:string;receiptLineId:string;invoiceLineId:string;returnEventId:string;restockEventId?:string}[];
  replacement:{unitId:string;receiptLineId:string;invoiceLineId:string;deliveryEventId:string;warrantyId:string}[];
  warrantyReplacement?:{claimId:string;resolutionEventId:string;originalWarrantyId:string;replacementWarrantyId:string;coveragePolicy:'NEW_SALE_TERMS'|'REMAINING_ORIGINAL_TERMS';customerAgreedSubstituteOrUpgrade?:true};
};
const fail=(code:string):never=>{throw new ExchangeSerialError(code);};

/** Recheck historical immutable identities, never the unit's current sale/state.
 * Audit + cache equivalence alone cannot certify invented original events.
 */
export async function verifyHistoricalExchangeSerials(tx:PoolClient,shop:string,actorId:string,originalInvoice:string,originalReturn:string,replacementInvoice:string,raw:unknown){
  const receipt=raw as ExchangeSerialReceipt;
  const valid=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
  const bad=()=>fail('G10_SERIAL_RECEIPT_ORIGINAL_PROOF_REQUIRED');
  if(!receipt||!Array.isArray(receipt.returned)||!Array.isArray(receipt.replacement)||receipt.returned.length+receipt.replacement.length===0||receipt.returned.length>50||receipt.replacement.length>50)return bad();
  const all=[...receipt.returned,...receipt.replacement];
  if(all.some(u=>!u||![u.unitId,u.receiptLineId,u.invoiceLineId].every(valid))||new Set(all.map(u=>u.unitId)).size!==all.length)return bad();
  for(const u of receipt.returned){
    if(!valid(u.returnEventId)||(u.restockEventId!==undefined&&!valid(u.restockEventId)))return bad();
    const q=await tx.query(`SELECT 1 FROM electronics_serial_events e
      JOIN electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
      JOIN invoice_order_partial_return_lines l ON l.shop_id=e.shop_id AND l.invoice_line_id=e.invoice_line_id AND l.partial_return_id=$7 AND l.invoice_id=$8
      WHERE e.shop_id=$1 AND e.id=$2 AND e.unit_id=$3 AND e.invoice_line_id=$4 AND e.actor_user_id=$5 AND u.receipt_line_id=$6
      AND e.event_type='RETURNED' AND l.inspected AND l.received_quantity>0 AND l.restockable=($9::uuid IS NOT NULL)
      AND EXISTS(SELECT 1 FROM electronics_serial_warranties w WHERE w.shop_id=e.shop_id AND w.unit_id=e.unit_id AND w.invoice_line_id=e.invoice_line_id)
      AND ($9::uuid IS NULL OR EXISTS(SELECT 1 FROM electronics_serial_events s WHERE s.shop_id=e.shop_id AND s.id=$9 AND s.unit_id=e.unit_id AND s.invoice_line_id=e.invoice_line_id AND s.actor_user_id=e.actor_user_id AND s.event_type='RESTOCKED' AND s.recorded_at>=e.recorded_at))`,
      [shop,u.returnEventId,u.unitId,u.invoiceLineId,actorId,u.receiptLineId,originalReturn,originalInvoice,u.restockEventId??null]);
    if(q.rowCount!==1)return bad();
  }
  for(const u of receipt.replacement){
    if(!valid(u.deliveryEventId)||!valid(u.warrantyId))return bad();
    const q=await tx.query(`SELECT 1 FROM electronics_serial_events e
      JOIN electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
      JOIN invoice_lines l ON l.shop_id=e.shop_id AND l.id=e.invoice_line_id
      JOIN electronics_serial_warranties w ON w.shop_id=e.shop_id AND w.unit_id=e.unit_id AND w.invoice_line_id=e.invoice_line_id
      WHERE e.shop_id=$1 AND e.id=$2 AND e.unit_id=$3 AND e.invoice_line_id=$4 AND e.actor_user_id=$5 AND u.receipt_line_id=$6
      AND l.invoice_id=$7 AND w.id=$8 AND e.event_type='DELIVERED' AND w.started_at IS NOT NULL`,[shop,u.deliveryEventId,u.unitId,u.invoiceLineId,actorId,u.receiptLineId,replacementInvoice,u.warrantyId]);
    if(q.rowCount!==1)return bad();
  }
  if(receipt.warrantyReplacement){
    const w=receipt.warrantyReplacement,old=receipt.returned[0],next=receipt.replacement[0];
    if(receipt.returned.length!==1||receipt.replacement.length!==1||![w.claimId,w.resolutionEventId,w.originalWarrantyId,w.replacementWarrantyId].every(valid)||w.replacementWarrantyId!==next.warrantyId||!['NEW_SALE_TERMS','REMAINING_ORIGINAL_TERMS'].includes(w.coveragePolicy))return bad();
    const q=await tx.query(`SELECT 1 FROM warranty_claim_events e
      JOIN warranty_claims c ON c.shop_id=e.shop_id AND c.id=e.claim_id
      JOIN electronics_serial_warranties old ON old.shop_id=c.shop_id AND old.unit_id=c.serial_unit_id AND old.invoice_line_id=c.serial_invoice_line_id
      JOIN electronics_serial_warranties next ON next.shop_id=old.shop_id AND next.id=$7
      WHERE e.shop_id=$1 AND e.id=$2 AND c.id=$3 AND e.status='RESOLVED' AND c.status='RESOLVED' AND e.actor_user_id=$4
      AND c.serial_unit_id=$5 AND old.id=$6 AND old.invoice_line_id=$8 AND next.unit_id=$9 AND next.invoice_line_id=$10
      AND EXISTS(SELECT 1 FROM warranty_claim_events a WHERE a.shop_id=e.shop_id AND a.claim_id=c.id AND a.status='REPLACEMENT_APPROVED' AND a.recorded_at<=e.recorded_at)
      AND ($12::boolean = (e.note LIKE 'Customer-agreed substitute/upgrade;%')) AND ($12::boolean IS FALSE OR $11='NEW_SALE_TERMS')
       AND (CASE WHEN $11='REMAINING_ORIGINAL_TERMS' THEN to_jsonb(next)->>'carryover_from_warranty_id'=old.id::text AND to_jsonb(next)->>'carryover_claim_id'=c.id::text ELSE to_jsonb(next)->>'carryover_from_warranty_id' IS NULL END)`,
      [shop,w.resolutionEventId,w.claimId,actorId,old.unitId,w.originalWarrantyId,w.replacementWarrantyId,old.invoiceLineId,next.unitId,next.invoiceLineId,w.coveragePolicy,w.customerAgreedSubstituteOrUpgrade===true]);
    if(q.rowCount!==1)return bad();
  }
}

export async function readExchangeSerialRequirements(tx:PoolClient,shop:string,originalProduct:string,replacementProduct:string,originalLine:string){
  const ready=(await tx.query<{ready:boolean}>("SELECT to_regclass('public.electronics_serial_units') IS NOT NULL AS ready")).rows[0]?.ready;
  if(!ready)return {ready:false,old_tracked:false,new_tracked:false};
  const flags=await tx.query<{old_tracked:boolean;new_tracked:boolean}>(`
    SELECT (EXISTS(SELECT 1 FROM electronics_product_profiles WHERE shop_id=$1 AND product_id=$2 AND serial_tracking_enabled)
       OR EXISTS(SELECT 1 FROM electronics_serial_warranties WHERE shop_id=$1 AND invoice_line_id=$4)
       OR EXISTS(SELECT 1 FROM electronics_serial_units WHERE shop_id=$1 AND invoice_line_id=$4)) AS old_tracked,
      (EXISTS(SELECT 1 FROM electronics_product_profiles WHERE shop_id=$1 AND product_id=$3 AND serial_tracking_enabled)
       OR EXISTS(SELECT 1 FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$3 AND state='AVAILABLE')) AS new_tracked
  `,[shop,originalProduct,replacementProduct,originalLine]);
  return {ready:true,...flags.rows[0]};
}

type SerialSelectionIntent=Pick<ExchangeIntent,'originalInvoiceLineId'|'replacementProductId'|'returnedQuantity'|'replacementQuantity'|'originalSerialNumbers'|'replacementSerialNumbers'|'warrantyReplacement'>;
export async function lockExchangeSerials(tx:PoolClient,shop:string,originalProduct:string,originalUnit:UnitCode,replacementUnit:UnitCode,intent:ExchangeIntent):Promise<LockedExchangeSerials>{
  return inspectExchangeSerials(tx,shop,originalProduct,originalUnit,replacementUnit,intent,true);
}
/** Advisory legacy quote only. No row locks or writes; canonical POST independently locks and revalidates. */
export async function previewExchangeSerials(tx:PoolClient,shop:string,originalProduct:string,originalUnit:UnitCode,replacementUnit:UnitCode,intent:SerialSelectionIntent):Promise<void>{
  await inspectExchangeSerials(tx,shop,originalProduct,originalUnit,replacementUnit,intent,false);
}
async function inspectExchangeSerials(tx:PoolClient,shop:string,originalProduct:string,originalUnit:UnitCode,replacementUnit:UnitCode,intent:SerialSelectionIntent,lock:boolean):Promise<LockedExchangeSerials>{
  const {ready,old_tracked,new_tracked}=await readExchangeSerialRequirements(tx,shop,originalProduct,intent.replacementProductId,intent.originalInvoiceLineId);
  const supplied=Boolean(intent.originalSerialNumbers?.length||intent.replacementSerialNumbers?.length);
  if(!ready){if(supplied||intent.warrantyReplacement)fail('G10_SERIAL_SCHEMA_REQUIRED');return {old:[],replacement:[]};}
  if(!old_tracked&&!new_tracked&&!supplied&&!intent.warrantyReplacement)return {old:[],replacement:[]};
  if(!serialPostingEnabled())fail('G10_SERIAL_FEATURE_REQUIRED');
  if((old_tracked&&originalUnit!=='PCS')||(new_tracked&&replacementUnit!=='PCS'))fail('G10_SERIAL_PIECE_SCOPE_REQUIRED');
  let oldKeys:string[],newKeys:string[];
  try{
    oldKeys=verifySerialBatch(intent.originalSerialNumbers??[],old_tracked?quantityToBaseUnits(intent.returnedQuantity,originalUnit):0);
    newKeys=verifySerialBatch(intent.replacementSerialNumbers??[],new_tracked?quantityToBaseUnits(intent.replacementQuantity,replacementUnit):0);
  }catch{throw new ExchangeSerialError('G10_SERIAL_EXACT_QUANTITY_REQUIRED');}
  if(oldKeys.some(k=>newKeys.includes(k)))fail('G10_SERIAL_REPLACEMENT_REQUIRES_DIFFERENT_UNIT');
  const selected=await tx.query<Unit>(`SELECT id,serial_key,product_id,receipt_line_id,state,invoice_line_id,handover_line_id
      FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=ANY($2::text[]) ORDER BY id ${lock?'FOR UPDATE':''}`,
    [shop,[...oldKeys,...newKeys]]);
  const byKey=new Map(selected.rows.map(u=>[u.serial_key,u]));
  const old=oldKeys.map(k=>byKey.get(k)),replacement=newKeys.map(k=>byKey.get(k));
  if(old.some(u=>!u||u.product_id!==originalProduct||u.state!=='DELIVERED'||u.invoice_line_id!==intent.originalInvoiceLineId))
    fail('G10_SERIAL_ORIGINAL_NOT_DELIVERED');
  if(replacement.some(u=>!u||u.product_id!==intent.replacementProductId||u.state!=='AVAILABLE'||u.invoice_line_id!==null))
    fail('G10_SERIAL_REPLACEMENT_UNAVAILABLE');
  let warrantyClaim:LockedExchangeSerials['warrantyClaim'];
  if(intent.warrantyReplacement&&(old.length!==1||replacement.length!==1||(!intent.warrantyReplacement.customerAgreedSubstituteOrUpgrade&&originalProduct!==intent.replacementProductId)))fail('G10_WARRANTY_SAME_PRODUCT_SINGLE_UNIT_REQUIRED');
  if(intent.warrantyReplacement?.customerAgreedSubstituteOrUpgrade&&intent.warrantyReplacement.coveragePolicy!=='NEW_SALE_TERMS')fail('G10_WARRANTY_SUBSTITUTION_NEW_TERMS_REQUIRED');
  if(old.length){
    const ids=old.map(u=>u!.id);
    const proof=await tx.query<{n:number}>(`SELECT count(*)::int n FROM electronics_serial_warranties w
      WHERE w.shop_id=$1 AND w.invoice_line_id=$2 AND w.unit_id=ANY($3::uuid[]) AND w.started_at IS NOT NULL
      AND EXISTS(SELECT 1 FROM electronics_serial_events e WHERE e.shop_id=w.shop_id AND e.unit_id=w.unit_id
        AND e.invoice_line_id=w.invoice_line_id AND e.event_type='DELIVERED')`,[shop,intent.originalInvoiceLineId,ids]);
    if(proof.rows[0].n!==old.length)fail('G10_SERIAL_ORIGINAL_ENTITLEMENT_MISSING');
    const open=await tx.query<{id:string;status:string;serial_invoice_line_id:string}>(`SELECT id,status,serial_invoice_line_id FROM warranty_claims WHERE shop_id=$1 AND serial_unit_id=ANY($2::uuid[])
      AND status NOT IN('RESOLVED','REJECTED') ORDER BY id ${lock?'FOR UPDATE':''}`,[shop,ids]);
    if(intent.warrantyReplacement){
      const claim=open.rows[0];
      if(open.rowCount!==1||claim.id!==intent.warrantyReplacement.claimId||claim.status!=='REPLACEMENT_APPROVED'||claim.serial_invoice_line_id!==intent.originalInvoiceLineId)fail('G10_WARRANTY_APPROVED_CLAIM_REQUIRED');
      const entitlement=await tx.query<{id:string}>(`SELECT w.id FROM electronics_serial_warranties w JOIN warranty_claims c ON c.shop_id=w.shop_id AND c.serial_unit_id=w.unit_id AND c.serial_invoice_line_id=w.invoice_line_id
        WHERE w.shop_id=$1 AND c.id=$2 AND w.started_at<=c.created_at AND (w.brand_expires_at>c.created_at OR w.shop_expires_at>c.created_at)
        AND EXISTS(SELECT 1 FROM warranty_claim_events e WHERE e.shop_id=c.shop_id AND e.claim_id=c.id AND e.status='REPLACEMENT_APPROVED')`,[shop,claim.id]);
      if(entitlement.rowCount!==1)fail('G10_WARRANTY_ORIGINAL_ENTITLEMENT_REQUIRED');
      if(intent.warrantyReplacement.coveragePolicy==='REMAINING_ORIGINAL_TERMS'){
        const ready=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.serial_warranty_carryover_commit_guard()') IS NOT NULL AS ready")).rows[0]?.ready;
        if(!ready)fail('G10_WARRANTY_CARRYOVER_SCHEMA_PENDING');
        const active=await tx.query('SELECT 1 FROM electronics_serial_warranties WHERE shop_id=$1 AND id=$2 AND (brand_expires_at>transaction_timestamp() OR shop_expires_at>transaction_timestamp())',[shop,entitlement.rows[0].id]);
        if(!active.rowCount)fail('G10_WARRANTY_CARRYOVER_EXPIRED');
      }
      warrantyClaim={id:claim.id,originalWarrantyId:entitlement.rows[0].id,coveragePolicy:intent.warrantyReplacement.coveragePolicy,...(intent.warrantyReplacement.customerAgreedSubstituteOrUpgrade?{customerAgreedSubstituteOrUpgrade:true as const}:{})};
    }else if(open.rowCount)fail('G10_SERIAL_OPEN_WARRANTY_CLAIM');
  }
  return {old:old as Unit[],replacement:replacement as Unit[],...(warrantyClaim?{warrantyClaim}:{})};
}

/** Called after both canonical writers. Only freshly inserted original events
 * in this transaction qualify: historical receipt or mutable cached JSON does not.
 */
export async function proveExchangeSerials(tx:PoolClient,shop:string,actor:string,locked:LockedExchangeSerials,replacementInvoiceId:string,restockable:boolean):Promise<ExchangeSerialReceipt|undefined>{
  if(!locked.old.length&&!locked.replacement.length)return undefined;
  const returned:ExchangeSerialReceipt['returned']=[],replacement:ExchangeSerialReceipt['replacement']=[];
  for(const old of locked.old){
    const q=await tx.query<{id:string;event_type:string}>(`SELECT e.id,e.event_type FROM electronics_serial_events e
      JOIN electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
      WHERE e.shop_id=$1 AND e.unit_id=$2 AND e.invoice_line_id=$3 AND e.actor_user_id=$4
        AND e.xmin::text=pg_current_xact_id()::text
        AND e.event_type IN('RETURNED','RESTOCKED') AND u.receipt_line_id=$5 AND u.state=$6`,
      [shop,old.id,old.invoice_line_id,actor,old.receipt_line_id,restockable?'AVAILABLE':'RETURN_NONSTOCK']);
    const ret=q.rows.filter(e=>e.event_type==='RETURNED'),restock=q.rows.filter(e=>e.event_type==='RESTOCKED');
    if(ret.length!==1||restock.length!==(restockable?1:0))fail('G10_SERIAL_RETURN_EVENT_MISMATCH');
    returned.push({unitId:old.id,receiptLineId:old.receipt_line_id,invoiceLineId:old.invoice_line_id!,returnEventId:ret[0].id,
      ...(restockable?{restockEventId:restock[0].id}:{})});
  }
  for(const unit of locked.replacement){
    const q=await tx.query<{event_id:string;line_id:string;warranty_id:string}>(`SELECT e.id event_id,l.id line_id,w.id warranty_id
      FROM electronics_serial_events e JOIN invoice_lines l ON l.shop_id=e.shop_id AND l.id=e.invoice_line_id
      JOIN electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
      JOIN electronics_serial_warranties w ON w.shop_id=e.shop_id AND w.unit_id=e.unit_id AND w.invoice_line_id=l.id
      WHERE e.shop_id=$1 AND e.unit_id=$2 AND l.invoice_id=$3 AND e.actor_user_id=$4 AND u.receipt_line_id=$5
      AND e.event_type='DELIVERED' AND e.xmin::text=pg_current_xact_id()::text
      AND u.state='DELIVERED' AND u.invoice_line_id=l.id AND u.handover_line_id=e.handover_line_id
      AND w.started_at IS NOT NULL AND w.xmin::text=pg_current_xact_id()::text`,
      [shop,unit.id,replacementInvoiceId,actor,unit.receipt_line_id]);
    if(q.rowCount!==1)fail('G10_SERIAL_REPLACEMENT_EVENT_MISMATCH');
    replacement.push({unitId:unit.id,receiptLineId:unit.receipt_line_id,invoiceLineId:q.rows[0].line_id,
      deliveryEventId:q.rows[0].event_id,warrantyId:q.rows[0].warranty_id});
  }
  return {returned,replacement};
}
