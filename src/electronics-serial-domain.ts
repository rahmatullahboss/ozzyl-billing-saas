/**
 * POS-ELEC-05 physical unit primitives for A00-owned canonical writers.
 * These functions MUST run inside the SAME scoped PostgreSQL transaction as
 * the existing GRN/SALE/handover/return stock_movements, invoice, and audit.
 * They do not update stock_on_hand or post money; never expose as independent
 * financial/stock mutation endpoints.
 */
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {canonicalSellingBaseUnits} from './selling-unit-stock.js';

export class SerialIntegrityError extends Error {
  readonly statusCode=409;
  constructor(public readonly code:string,message:string){super(message);}
}
const invalid=(code:string,message=code):never=>{throw new SerialIntegrityError(code,message);};
export const serialNumberInput=z.string().trim().min(4).max(120)
  .refine(s=>!/[\x00-\x1F\x7F]/.test(s),'Invalid serial characters');
export function normalizeSerialNumber(value:string):string{
  return serialNumberInput.parse(value).trim().toUpperCase();
}
export function verifySerialBatch(values:readonly string[],expected:string|number):string[]{
  const count=typeof expected==='number'?expected:Number(expected);
  if(!Number.isSafeInteger(count)||count<0||count>500)
    invalid('SERIAL_BATCH_SIZE_INVALID','Serial batch must be 0–500 whole units');
  if(values.length!==count)invalid('SERIAL_COUNT_MISMATCH','Exactly one serial per physical unit is required');
  const sorted=values.map(normalizeSerialNumber).sort();
  if(new Set(sorted).size!==sorted.length)invalid('SERIAL_DUPLICATE_IN_REQUEST');
  return sorted;
}
/**
 * Reconstruct physical serial quantity from the ORIGINAL immutable invoice
 * selling-unit snapshot, never the mutable current catalog/pack price.
 * A BOX/CARTON line stores commercial quantity but serials are physical PCS.
 * A partial handover/return can use its own commercial quantity.
 */
export type SerialPhysicalSnapshot={
  quantity:string;unit_code:string;
  selling_unit_id:string|null;selling_factor:string|null;
  base_stock_units:string|null;
  bundle_base_factor:string|null;scale_base_units:string|null
};
export function serialPhysicalPieceCount(
  snapshot:SerialPhysicalSnapshot,operationQuantity:string
):number{
  if(snapshot.unit_code!=='PCS')
    invalid('SERIAL_REQUIRES_PIECES');
  if(snapshot.bundle_base_factor!==null||snapshot.scale_base_units!==null)
    invalid('SERIAL_PACK_BUNDLE_SCALE_UNSUPPORTED');
  const hasSelling=snapshot.selling_unit_id!==null;
  if(hasSelling!==(snapshot.selling_factor!==null)||
     hasSelling!==(snapshot.base_stock_units!==null))
    invalid('SERIAL_SELLING_SNAPSHOT_INCOMPLETE');
  try{
    const original=canonicalSellingBaseUnits(
      snapshot.quantity,'PCS',snapshot.selling_factor,snapshot.selling_unit_id);
    if(hasSelling&&BigInt(snapshot.base_stock_units!)!==BigInt(original))
      invalid('SERIAL_SELLING_SNAPSHOT_MISMATCH');
    const requested=canonicalSellingBaseUnits(
      operationQuantity,'PCS',snapshot.selling_factor,snapshot.selling_unit_id);
    if(requested>original)invalid('SERIAL_QUANTITY_EXCEEDS_ORIGINAL');
    return requested;
  }catch(error){
    if(error instanceof SerialIntegrityError)throw error;
    return invalid('SERIAL_PHYSICAL_QUANTITY_INVALID');
  }
}
type Tx=Pick<PoolClient,'query'>;
/** Caller holds original catalog locks. Missing pre-serial schema preserves ordinary products. */
export async function requireNoTrackedProductsWhenSerialOff(tx:Tx,shopId:string,productIds:readonly string[]){
 const ids=[...new Set(productIds)];if(!ids.length)return;
 const schema=await tx.query<{ready:boolean}>("SELECT to_regclass('public.electronics_product_profiles') IS NOT NULL AS ready");
 if(!schema.rows[0]?.ready)return;
 const required=await tx.query('SELECT 1 FROM electronics_product_profiles WHERE shop_id=$1 AND product_id=ANY($2::uuid[]) AND serial_tracking_enabled LIMIT 1',[shopId,ids]);
 if(required.rowCount)invalid('SERIAL_FEATURE_DISABLED','Serialized products require exact physical custody; serial runtime is disabled');
}
type ProductProfile={
  serial_tracking_enabled:boolean; brand:string;model:string;
  brand_warranty_months:number;shop_warranty_months:number;
  brand_terms:string;shop_terms:string
};
async function profile(tx:Tx,shopId:string,productId:string):Promise<ProductProfile|null>{
  const r=await tx.query<ProductProfile>(
    `SELECT serial_tracking_enabled,brand,model,brand_warranty_months,
       shop_warranty_months,brand_terms,shop_terms
       FROM electronics_product_profiles WHERE shop_id=$1 AND product_id=$2`,
    [shopId,productId]);
  return r.rows[0]??null;
}
async function record(tx:Tx,shopId:string,unitId:string,eventType:string,
  actorId:string,invoiceLineId:string|null,handoverLineId:string|null,note=''){
  await tx.query(`INSERT INTO electronics_serial_events
    (shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [shopId,unitId,eventType,invoiceLineId,handoverLineId,actorId,note]);
}

/** Called ONLY after canonical purchase_receipt_lines INSERT within GRN transaction. */
export async function captureSerialsInReceipt(
 tx:Tx,shopId:string,productId:string,receiptLineId:string,receivedBaseUnits:string,
 serials:readonly string[],actorId:string
):Promise<string[]>{
 const policy=await profile(tx,shopId,productId);
 if(!policy?.serial_tracking_enabled){
   if(serials.length)invalid('SERIAL_TRACKING_DISABLED');
   return [];
 }
 const unit=await tx.query<{unit_code:string}>(
   'SELECT unit_code FROM catalog_products WHERE shop_id=$1 AND id=$2',
   [shopId,productId]);
 if(unit.rows[0]?.unit_code!=='PCS')invalid('SERIAL_REQUIRES_PIECES');
 const list=verifySerialBatch(serials,receivedBaseUnits);
 const ids:string[]=[];
 for(const serial of list){
   const r=await tx.query<{id:string}>(`INSERT INTO electronics_serial_units
     (shop_id,product_id,receipt_line_id,serial_number)
     VALUES($1,$2,$3,$4) RETURNING id`,[shopId,productId,receiptLineId,serial]);
   const id=r.rows[0]?.id;
   if(!id)invalid('SERIAL_INSERT_FAILED');
   await record(tx,shopId,id,'RECEIVED',actorId,null,null);
   ids.push(id);
 }
 return ids;
}

/**
 * Called from canonical invoice posting after line insert, before COMMIT.
 * For tracked orders, allocation is held until physical handover.
 * The caller must check sale quantity against requested physical units.
 */
export type SerialWarrantyCarryover={originalWarrantyId:string;claimId:string;replacementSerial:string};
export async function allocateSaleSerials(
 tx:Tx,shopId:string,productId:string,invoiceLineId:string,quantity:string,
 serials:readonly string[],actorId:string,trackedDelivery:boolean,
 saleAt:Date,allowPinnedPack=false,carryover?:SerialWarrantyCarryover
):Promise<string[]>{
 const cfg=await profile(tx,shopId,productId);
 if(!cfg?.serial_tracking_enabled){
   if(serials.length)invalid('SERIAL_TRACKING_DISABLED');
   return [];
 }
 const parent=await tx.query<SerialPhysicalSnapshot>(`
   SELECT quantity::text,unit_code,selling_unit_id,
     selling_factor::text,base_stock_units::text,
     bundle_base_factor::text,scale_base_units::text
   FROM invoice_lines WHERE shop_id=$1 AND id=$2 AND product_id=$3`,
   [shopId,invoiceLineId,productId]);
 if(!parent.rowCount)invalid('SERIAL_INVOICE_LINE_MISMATCH');
 const physical=serialPhysicalPieceCount(parent.rows[0],quantity);
 const list=verifySerialBatch(serials,physical);
  // Pack membership checks stay inside the original invoice transaction.
  const packTable=await tx.query<{installed:boolean}>(`
    SELECT to_regclass('public.electronics_serial_pack_memberships') IS NOT NULL AS installed`);
  const packedPredicate=packTable.rows[0]?.installed===true
    ? `AND NOT EXISTS(
        SELECT 1 FROM electronics_serial_pack_memberships m
        WHERE m.shop_id=electronics_serial_units.shop_id
          AND m.unit_id=electronics_serial_units.id AND m.box_id IS NOT NULL
          ${allowPinnedPack?`AND NOT EXISTS(SELECT 1 FROM electronics_serial_pack_invoice_groups g
            WHERE g.shop_id=m.shop_id AND g.invoice_line_id=$5 AND g.product_id=m.product_id
              AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))`:''})`
    : '';
 const ids:string[]=[];
 for(const serial of list){
   const next=trackedDelivery?'ALLOCATED':'DELIVERED';
   const r=await tx.query<{id:string}>(`UPDATE electronics_serial_units
      SET state=$4,invoice_line_id=$5,changed_at=clock_timestamp()
      WHERE shop_id=$1 AND product_id=$2 AND serial_key=$3 AND state='AVAILABLE'
         ${packedPredicate}
      RETURNING id`,[shopId,productId,serial,next,invoiceLineId]);
   if(r.rowCount!==1)invalid('SERIAL_UNAVAILABLE','Serial unavailable or already sold');
   const id=r.rows[0].id;
   await record(tx,shopId,id,trackedDelivery?'ALLOCATED':'DELIVERED',actorId,invoiceLineId,null);
   if(carryover){
     if(!trackedDelivery||list.length!==1||serial!==normalizeSerialNumber(carryover.replacementSerial)||allowPinnedPack)invalid('SERIAL_WARRANTY_CARRYOVER_EXACT_HANDOVER_REQUIRED');
     const saved=await tx.query(`INSERT INTO electronics_serial_warranties(shop_id,unit_id,invoice_line_id,brand,model,brand_warranty_months,shop_warranty_months,brand_terms,shop_terms,carryover_from_warranty_id,carryover_claim_id)
       SELECT shop_id,$2,$3,brand,model,brand_warranty_months,shop_warranty_months,brand_terms,shop_terms,id,$5 FROM electronics_serial_warranties WHERE shop_id=$1 AND id=$4`,[shopId,id,invoiceLineId,carryover.originalWarrantyId,carryover.claimId]);
     if(saved.rowCount!==1)invalid('SERIAL_WARRANTY_CARRYOVER_SOURCE_REQUIRED');
   }else await tx.query(`INSERT INTO electronics_serial_warranties
     (shop_id,unit_id,invoice_line_id,brand,model,brand_warranty_months,
      shop_warranty_months,brand_terms,shop_terms,started_at,brand_expires_at,shop_expires_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
       CASE WHEN $10::timestamptz IS NULL OR $6=0 THEN NULL
            ELSE $10::timestamptz+make_interval(months=>$6) END,
       CASE WHEN $10::timestamptz IS NULL OR $7=0 THEN NULL
            ELSE $10::timestamptz+make_interval(months=>$7) END)`,
     [shopId,id,invoiceLineId,cfg.brand,cfg.model,cfg.brand_warranty_months,
      cfg.shop_warranty_months,cfg.brand_terms,cfg.shop_terms,trackedDelivery?null:saleAt]);
   ids.push(id);
 }
 return ids;
}

/** Exact-unit partial delivery, called inside canonical handover transaction. */
export async function handoverAllocatedSerials(
 tx:Tx,shopId:string,productId:string,invoiceLineId:string,
 handoverLineId:string,handedOverAt:Date,serials:readonly string[],actorId:string,carryover?:SerialWarrantyCarryover
):Promise<string[]>{
 const cfg=await profile(tx,shopId,productId);
 if(!cfg?.serial_tracking_enabled){
   if(serials.length)invalid('SERIAL_TRACKING_DISABLED');
   return [];
 }
 const list=verifySerialBatch(serials,serials.length);
 if(!list.length)invalid('SERIAL_EMPTY_DELIVERY');
 const ids:string[]=[];
 for(const serial of list){
   const r=await tx.query<{id:string}>(`UPDATE electronics_serial_units
      SET state='DELIVERED',handover_line_id=$5,changed_at=clock_timestamp()
      WHERE shop_id=$1 AND product_id=$2 AND serial_key=$3
      AND state='ALLOCATED' AND invoice_line_id=$4 RETURNING id`,
      [shopId,productId,serial,invoiceLineId,handoverLineId]);
   if(r.rowCount!==1)invalid('SERIAL_NOT_ALLOCATED');
   const id=r.rows[0].id;
   if(carryover&&(list.length!==1||serial!==normalizeSerialNumber(carryover.replacementSerial)))invalid('SERIAL_WARRANTY_CARRYOVER_EXACT_HANDOVER_REQUIRED');
   const updated=carryover?await tx.query(`UPDATE electronics_serial_warranties n SET started_at=w.started_at,brand_expires_at=w.brand_expires_at,shop_expires_at=w.shop_expires_at FROM electronics_serial_warranties w WHERE n.shop_id=$1 AND n.unit_id=$2 AND n.invoice_line_id=$3 AND n.started_at IS NULL AND w.shop_id=n.shop_id AND w.id=$4 AND n.carryover_from_warranty_id=w.id AND n.carryover_claim_id=$5`,[shopId,id,invoiceLineId,carryover.originalWarrantyId,carryover.claimId]):await tx.query(`UPDATE electronics_serial_warranties
      SET started_at=$4,
        brand_expires_at=CASE WHEN brand_warranty_months=0 THEN NULL
          ELSE $4::timestamptz+make_interval(months=>brand_warranty_months) END,
        shop_expires_at=CASE WHEN shop_warranty_months=0 THEN NULL
          ELSE $4::timestamptz+make_interval(months=>shop_warranty_months) END
      WHERE shop_id=$1 AND unit_id=$2 AND invoice_line_id=$3 AND started_at IS NULL`,
      [shopId,id,invoiceLineId,handedOverAt]);
   if(updated.rowCount!==1)invalid('SERIAL_WARRANTY_ACTIVATION_FAILED');
   await record(tx,shopId,id,'DELIVERED',actorId,invoiceLineId,handoverLineId);
   ids.push(id);
 }
 return ids;
}

/** Canonical owner cancellation must release only undelivered reservations. */
export async function releaseAllocatedSerials(
 tx:Tx,shopId:string,invoiceLineId:string,serials:readonly string[],actorId:string
):Promise<void>{
 const list=verifySerialBatch(serials,serials.length);
 for(const serial of list){
   const r=await tx.query<{id:string}>(`UPDATE electronics_serial_units
     SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
     WHERE shop_id=$1 AND serial_key=$2 AND state='ALLOCATED' AND invoice_line_id=$3
     RETURNING id`,[shopId,serial,invoiceLineId]);
   if(r.rowCount!==1)invalid('SERIAL_NOT_ALLOCATED');
   await record(tx,shopId,r.rows[0].id,'RELEASED',actorId,invoiceLineId,null);
 }
}

/** Internal-only exact approved claim identity. Never parsed from ordinary return input. */
export type SerialWarrantyReturnAuthorization={claimId:string;unitId:string;invoiceLineId:string};
/** Return is quarantined until canonical return, refund and inspection agree. */
export async function quarantineReturnedSerials(
 tx:Tx,shopId:string,invoiceLineId:string,serials:readonly string[],actorId:string,
 restockable=true,warrantyReturn?:SerialWarrantyReturnAuthorization
):Promise<void>{
 const list=verifySerialBatch(serials,serials.length);
 if(warrantyReturn&&(restockable||list.length!==1||warrantyReturn.invoiceLineId!==invoiceLineId))invalid('SERIAL_WARRANTY_RETURN_AUTHORIZATION_MISMATCH');
 // Lock original units before claims, matching the canonical G10 lock order.
 const selected=await tx.query<{id:string}>(`SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND invoice_line_id=$2 AND serial_key=ANY($3::text[]) AND state='DELIVERED' ORDER BY id FOR UPDATE`,[shopId,invoiceLineId,list]);
 if(selected.rows.length!==list.length)invalid('SERIAL_NOT_DELIVERED');
 const claims=await tx.query<{id:string;serial_unit_id:string;status:string}>(`SELECT id,serial_unit_id,status FROM warranty_claims WHERE shop_id=$1 AND serial_invoice_line_id=$2 AND serial_unit_id=ANY($3::uuid[]) AND status IN('OPEN','IN_REPAIR','REPLACEMENT_APPROVED') ORDER BY id FOR UPDATE`,[shopId,invoiceLineId,selected.rows.map(u=>u.id)]);
 if(warrantyReturn){
   if(claims.rows.length!==1||claims.rows[0].id!==warrantyReturn.claimId||claims.rows[0].serial_unit_id!==warrantyReturn.unitId||claims.rows[0].status!=='REPLACEMENT_APPROVED')invalid('SERIAL_WARRANTY_RETURN_AUTHORIZATION_MISMATCH');
 }else if(claims.rows.length)invalid('SERIAL_OPEN_WARRANTY_CLAIM');
 for(const serial of list){
   const r=await tx.query<{id:string;handover_line_id:string|null}>(`UPDATE electronics_serial_units
      SET state=$4 WHERE shop_id=$1 AND serial_key=$2
      AND state='DELIVERED' AND invoice_line_id=$3 RETURNING id,handover_line_id`,
      [shopId,serial,invoiceLineId,restockable?'RETURN_QUARANTINE':'RETURN_NONSTOCK']);
   if(r.rowCount!==1)invalid('SERIAL_NOT_DELIVERED');
   await record(tx,shopId,r.rows[0].id,'RETURNED',actorId,invoiceLineId,r.rows[0].handover_line_id);
 }
}

/** Use ONLY from A00-approved canonical G10 exchange/replacement writer.
 * Both serial changes roll back with the ORIGINAL atomic exchange stock,
 * refund/extra-payment and audit; this function does not post any of them.
 */
export async function bindExchangeSerialUnits(
 tx:Tx,shopId:string,originalInvoiceLineId:string,oldSerial:string,
 replacementProductId:string,replacementInvoiceLineId:string,newSerial:string,
 actorId:string,effectiveAt:Date
):Promise<void>{
 if(normalizeSerialNumber(oldSerial)===normalizeSerialNumber(newSerial))
   invalid('SERIAL_REPLACEMENT_REQUIRES_DIFFERENT_UNIT');
 await quarantineReturnedSerials(tx,shopId,originalInvoiceLineId,[oldSerial],actorId);
 await allocateSaleSerials(tx,shopId,replacementProductId,replacementInvoiceLineId,
   '1',[newSerial],actorId,false,effectiveAt);
}

/** Restocking changes serial eligibility ONLY; canonical stock ledger is unchanged. */
export async function releaseInspectedReturnSerial(
 tx:Tx,shopId:string,serial:string,actorId:string,note:string
):Promise<void>{
 if(note.trim().length<5)invalid('INSPECTION_NOTE_REQUIRED');
 const key=normalizeSerialNumber(serial);
 const r=await tx.query<{id:string;invoice_line_id:string}>(`WITH prior AS (
     SELECT id,invoice_line_id FROM electronics_serial_units
     WHERE shop_id=$1 AND serial_key=$2 AND state='RETURN_QUARANTINE' FOR UPDATE
   ), updated AS (
     UPDATE electronics_serial_units u
       SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
       FROM prior WHERE u.shop_id=$1 AND u.id=prior.id AND u.state='RETURN_QUARANTINE'
       RETURNING u.id,prior.invoice_line_id
   ) SELECT id,invoice_line_id FROM updated`,[shopId,key]);
 if(r.rowCount!==1)invalid('SERIAL_NOT_QUARANTINED');
 await record(tx,shopId,r.rows[0].id,'RESTOCKED',actorId,r.rows[0].invoice_line_id,null,note.trim());
}
