/**
 * POS-ELEC-05 adapters ONLY. All calls take the caller's canonical invoice /
 * handover / return PostgreSQL transaction. This module never changes money,
 * physical stock, reservations or the original invoice.
 */
import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
import {requireShopCommerceCapability} from './commerce-shop-capability-authority.js';
import type {PoolClient} from 'pg';
import {allocateSaleSerials,handoverAllocatedSerials,releaseAllocatedSerials,
  quarantineReturnedSerials,releaseInspectedReturnSerial,verifySerialBatch,
  SerialIntegrityError,serialPhysicalPieceCount,requireNoTrackedProductsWhenSerialOff,type SerialPhysicalSnapshot,type SerialWarrantyCarryover,type SerialWarrantyReturnAuthorization} from './electronics-serial-domain.js';

import {pinOriginalPackInvoiceTx,resolveOriginalPackHandoverTx,requirePackSelectionForPinnedLineTx,type PackSaleAuthorization} from './commerce/serial-pack-sales.js';
type Tx=Pick<PoolClient,'query'>;
export type SerialLine={invoiceLineId:string;productId?:string|null;quantity:string;serialNumbers?:string[];physicalPackIds?:string[]};
export type SerialHandover={invoiceLineId:string;quantity:string;serialNumbers?:string[];physicalPackIds?:string[];handoverLineId:string};
export type SerialReturned={invoiceLineId:string;quantity:string;receivedQuantity:string;
  serialNumbers?:string[];releaseSerialNumbers?:string[];restockable:boolean};
const fail=(code:string):never=>{throw new SerialIntegrityError(code,code);};
export const serialPostingEnabled=()=>commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env);
function rejectIfOff(lines:readonly {serialNumbers?:string[];releaseSerialNumbers?:string[];physicalPackIds?:string[]}[]){
 if(lines.some(l=>l.serialNumbers?.length||l.releaseSerialNumbers?.length||l.physicalPackIds?.length))
   fail('SERIAL_FEATURE_DISABLED');
}
/** Feature disable is a rollout control, not permission to erase historical custody.
 * The caller already holds the original invoice lock. Missing legacy schema is
 * allowed only when no serial input was supplied. Scope to selected lines. */
async function requireHistoricalSerialFeature(tx:Tx,shopId:string,invoiceId:string,lineIds?:string[],states:string[]=['ALLOCATED','DELIVERED']){
  const schema=await tx.query<{ready:boolean}>("SELECT to_regclass('public.electronics_serial_units') IS NOT NULL AS ready");
  if(!schema.rows[0]?.ready)return;
  const history=await tx.query(`SELECT 1 FROM electronics_serial_units u
    JOIN invoice_lines l ON l.shop_id=u.shop_id AND l.id=u.invoice_line_id
    WHERE u.shop_id=$1 AND l.invoice_id=$2 AND u.state=ANY($3::text[])
      AND ($4::uuid[] IS NULL OR l.id=ANY($4::uuid[])) LIMIT 1`,
    [shopId,invoiceId,states,lineIds??null]);
  if(history.rowCount)fail('SERIAL_HISTORICAL_CUSTODY_FEATURE_REQUIRED');
}
async function tracked(tx:Tx,shopId:string,productId:string|null|undefined){
 if(!productId)return false;
 const r=await tx.query<{serial_tracking_enabled:boolean}>(
   'SELECT serial_tracking_enabled FROM electronics_product_profiles WHERE shop_id=$1 AND product_id=$2',
   [shopId,productId]);
 return r.rows[0]?.serial_tracking_enabled===true;
}
export async function allocateCanonicalInvoiceSerials(
 tx:Tx,shopId:string,actorId:string,lines:SerialLine[],reservedUntilHandover:boolean,saleAt:Date,packAuth?:PackSaleAuthorization|null,carryover?:SerialWarrantyCarryover
){
 // Active G16 must not silently fall back to shop-wide serial allocation.
 if(process.env.OZZYL_G16_RUNTIME_ENABLED==='true'){
   const authority=await tx.query<{mode:string}>(
     'SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
   if(authority.rows[0]?.mode==='ACTIVE'){
     const serialProducts=await tx.query(`SELECT 1 FROM electronics_product_profiles
       WHERE shop_id=$1 AND product_id=ANY($2::uuid[]) AND serial_tracking_enabled LIMIT 1`,
       [shopId,lines.flatMap(l=>l.productId?[l.productId]:[])]);
     if(serialProducts.rowCount){
       if(!serialPostingEnabled() )
         fail('G16_SERIAL_CUSTODY_NOT_CERTIFIED');
       const guard=await tx.query<{ready:boolean}>(`SELECT
         to_regprocedure('public.g16_serial_unit_custody_guard()') IS NOT NULL AND
         to_regprocedure('public.g16_serial_verify_location_event()') IS NOT NULL AS ready`);
       if(!guard.rows[0]?.ready)fail('G16_SERIAL_LOCATION_SCHEMA_PENDING');
     }
   }
 }
 if(carryover&&(packAuth||lines.length!==1))fail('SERIAL_WARRANTY_CARRYOVER_EXACT_HANDOVER_REQUIRED');
 if(!serialPostingEnabled()){
    if(carryover)fail('SERIAL_FEATURE_DISABLED');
    rejectIfOff(lines);
    // Rollout disable does not authorize anonymous sales of serialized stock.
    await requireNoTrackedProductsWhenSerialOff(tx,shopId,lines.flatMap(l=>l.productId?[l.productId]:[]));
    return;
  }
 // Fail closed for NEW allocations, including preexisting tracked product
 // profiles; revocation must not erase pending historical return obligations.
 if(lines.some(l=>l.serialNumbers?.length||l.physicalPackIds?.length))
   await requireShopCommerceCapability(tx,shopId,'SERIAL_TRACKING');
 for(const line of lines){
   if(!line.productId){
     if(line.serialNumbers?.length||line.physicalPackIds?.length)fail('SERIAL_PRODUCT_REQUIRED');
     continue;
   }
   try{
     const packIds=line.physicalPackIds;
      if(packIds?.length&&line.serialNumbers?.length)fail('SERIAL_PACK_MIXED_SELECTION');
      const serials=packIds?.length?await pinOriginalPackInvoiceTx(tx,shopId,line.invoiceLineId,packIds,packAuth):line.serialNumbers??[];
      await allocateSaleSerials(tx,shopId,line.productId,line.invoiceLineId,line.quantity,
        serials,actorId,reservedUntilHandover,saleAt,Boolean(packIds?.length),carryover);
   }catch(error){
     const e=error as {code?:string;message?:string};
     if(e.code==='23514'&&e.message&&/^(G16_SERIAL|SERIAL_PACK|SERIAL_SEALED)_[A-Z0-9_]+$/.test(e.message))
       fail(e.message);
     throw error;
   }
 }
}
/** Exact serial subset must match the canonical immutable handover quantity. */
export async function handoverCanonicalSerials(
 tx:Tx,shopId:string,invoiceId:string,actorId:string,
 lines:SerialHandover[],handedOverOn:string,carryover?:SerialWarrantyCarryover
){
 if(carryover&&lines.length!==1)fail('SERIAL_WARRANTY_CARRYOVER_EXACT_HANDOVER_REQUIRED');
 if(!serialPostingEnabled()){if(carryover)fail('SERIAL_FEATURE_DISABLED');rejectIfOff(lines);await requireHistoricalSerialFeature(tx,shopId,invoiceId,lines.map(l=>l.invoiceLineId),['ALLOCATED']);return;}
 const when=new Date(handedOverOn+'T00:00:00+06:00');
 if(!Number.isFinite(when.getTime()))fail('SERIAL_HANDOVER_DATE_INVALID');
 for(const line of lines){
   const r=await tx.query<SerialPhysicalSnapshot&{product_id:string|null}>(`
     SELECT product_id,quantity::text,unit_code,selling_unit_id,
       selling_factor::text,base_stock_units::text,bundle_base_factor::text,
       scale_base_units::text FROM invoice_lines
     WHERE shop_id=$1 AND invoice_id=$2 AND id=$3`,
     [shopId,invoiceId,line.invoiceLineId]);
   if(!r.rowCount)fail('SERIAL_INVOICE_LINE_MISMATCH');
   const productId=r.rows[0].product_id;
   if(!productId){
     if(line.serialNumbers?.length||line.physicalPackIds?.length)fail('SERIAL_PRODUCT_REQUIRED');
     continue;
   }
   const enabled=await tracked(tx,shopId,productId);
   if(!enabled){
     if(line.serialNumbers?.length||line.physicalPackIds?.length)fail('SERIAL_TRACKING_DISABLED');
     continue;
   }
   if(line.physicalPackIds?.length&&line.serialNumbers?.length)fail('SERIAL_PACK_MIXED_SELECTION');
    if(!line.physicalPackIds?.length&&r.rows[0].selling_unit_id)await requirePackSelectionForPinnedLineTx(tx,shopId,line.invoiceLineId);
    const selected=line.physicalPackIds?.length?await resolveOriginalPackHandoverTx(tx,shopId,line.invoiceLineId,line.physicalPackIds,line.quantity):line.serialNumbers??[];
    const serials=verifySerialBatch(selected,serialPhysicalPieceCount(r.rows[0],line.quantity));
   await handoverAllocatedSerials(tx,shopId,productId,line.invoiceLineId,
     line.handoverLineId,when,serials,actorId,carryover);
 }
}
/** Release all still-ALLOCATED units on a fully cancelled/refunded order.
 * Call after the canonical reservation writer validated/released quantities.
 */
export async function releaseAllCanonicalInvoiceSerials(
 tx:Tx,shopId:string,invoiceId:string,actorId:string
){
 if(!serialPostingEnabled()){await requireHistoricalSerialFeature(tx,shopId,invoiceId,undefined,['ALLOCATED']);return;}
 const r=await tx.query<{invoice_line_id:string;serial_number:string}>(`
   SELECT u.invoice_line_id,u.serial_number FROM electronics_serial_units u
   JOIN invoice_lines l ON l.shop_id=u.shop_id AND l.id=u.invoice_line_id
   WHERE u.shop_id=$1 AND l.invoice_id=$2 AND u.state='ALLOCATED'
   ORDER BY u.invoice_line_id,u.serial_key FOR UPDATE OF u`,[shopId,invoiceId]);
 const byLine=new Map<string,string[]>();
 for(const v of r.rows)byLine.set(v.invoice_line_id,[...(byLine.get(v.invoice_line_id)??[]),v.serial_number]);
 for(const [lineId,serials] of byLine)
   await releaseAllocatedSerials(tx,shopId,lineId,serials,actorId);
}
/** Apply exact chosen returned units ONLY after the canonical return writer
 * already checked physical receipt, history, credit and stock movements.
 * One received serialized unit may not be accepted without its actual serial.
 */
export async function applyCanonicalReturnedSerials(
 tx:Tx,shopId:string,invoiceId:string,actorId:string,items:SerialReturned[],warrantyReturn?:SerialWarrantyReturnAuthorization
){
 if(warrantyReturn&&(items.length!==1||items[0].invoiceLineId!==warrantyReturn.invoiceLineId))fail('SERIAL_WARRANTY_RETURN_AUTHORIZATION_MISMATCH');
 if(!serialPostingEnabled()){if(warrantyReturn)fail('SERIAL_FEATURE_DISABLED');rejectIfOff(items);await requireHistoricalSerialFeature(tx,shopId,invoiceId,items.map(l=>l.invoiceLineId));return;}
 for(const item of items){
   const r=await tx.query<SerialPhysicalSnapshot&{product_id:string|null}>(`
     SELECT product_id,quantity::text,unit_code,selling_unit_id,
       selling_factor::text,base_stock_units::text,bundle_base_factor::text,
       scale_base_units::text FROM invoice_lines
     WHERE shop_id=$1 AND invoice_id=$2 AND id=$3`,
     [shopId,invoiceId,item.invoiceLineId]);
   if(!r.rowCount)fail('SERIAL_RETURN_LINE_MISMATCH');
   if(!await tracked(tx,shopId,r.rows[0].product_id)){
     if(item.serialNumbers?.length||item.releaseSerialNumbers?.length)
       fail('SERIAL_TRACKING_DISABLED');
     continue;
   }
   const physicalTotal=serialPhysicalPieceCount(r.rows[0],item.quantity);
   const physicalReceived=/^0(?:\.0{1,3})?$/.test(item.receivedQuantity)
     ?0:serialPhysicalPieceCount(r.rows[0],item.receivedQuantity);
   if(physicalReceived>physicalTotal)fail('SERIAL_RETURN_QUANTITY_MISMATCH');
   const received=verifySerialBatch(item.serialNumbers??[],physicalReceived);
   const released=verifySerialBatch(item.releaseSerialNumbers??[],physicalTotal-physicalReceived);
   if(new Set([...received,...released]).size!==received.length+released.length)
     fail('SERIAL_DUPLICATE_IN_RETURN');
   if(released.length)await releaseAllocatedSerials(tx,shopId,item.invoiceLineId,released,actorId);
   if(received.length){
     await quarantineReturnedSerials(tx,shopId,item.invoiceLineId,received,actorId,item.restockable,warrantyReturn);
     if(item.restockable){
       for(const serial of received)
         await releaseInspectedReturnSerial(tx,shopId,serial,actorId,
           'Inspected physical return and canonical stock movement recorded');
     }
   }
 }
}
/** Returns are all-or-nothing on a complete order; all remaining ALLOCATED
 * units are released, and every handed-over serial must be explicitly received.
 */
export async function applyCanonicalFullReturnedSerials(
 tx:Tx,shopId:string,invoiceId:string,actorId:string,
 received:Array<{invoiceLineId:string;quantity:string;serialNumbers?:string[]}>
){
 if(!serialPostingEnabled()){rejectIfOff(received);await requireHistoricalSerialFeature(tx,shopId,invoiceId);return;}
 // Full return (including ordinary retail refund) must identify every
 // previously delivered serialized physical unit, not just whichever ones
 // the operator lists. Count is proved against the serial's original invoice.
 const required=await tx.query<{invoice_line_id:string;units:string}>(`
   SELECT u.invoice_line_id,COUNT(*)::text AS units
   FROM electronics_serial_units u JOIN invoice_lines l
     ON l.shop_id=u.shop_id AND l.id=u.invoice_line_id
   WHERE u.shop_id=$1 AND l.invoice_id=$2 AND u.state='DELIVERED'
   GROUP BY u.invoice_line_id`,[shopId,invoiceId]);
 const proposed=new Map(received.map(item=>[item.invoiceLineId,item]));
 if(proposed.size!==received.length)fail('SERIAL_DUPLICATE_RETURN_LINE');
 for(const row of required.rows){
   const chosen=proposed.get(row.invoice_line_id);
   if(!chosen||chosen.serialNumbers?.length!==Number(row.units))
     fail('SERIAL_FULL_RETURN_EVIDENCE_REQUIRED');
 }
 await releaseAllCanonicalInvoiceSerials(tx,shopId,invoiceId,actorId);
 for(const item of received){
   const product=await tx.query<SerialPhysicalSnapshot&{product_id:string|null}>(`
     SELECT product_id,quantity::text,unit_code,selling_unit_id,
       selling_factor::text,base_stock_units::text,bundle_base_factor::text,
       scale_base_units::text FROM invoice_lines
     WHERE shop_id=$1 AND invoice_id=$2 AND id=$3`,[shopId,invoiceId,item.invoiceLineId]);
   if(!product.rowCount)fail('SERIAL_RETURN_LINE_MISMATCH');
   if(!await tracked(tx,shopId,product.rows[0].product_id)){
     if(item.serialNumbers?.length)fail('SERIAL_TRACKING_DISABLED');
     continue;
   }
   const serials=verifySerialBatch(item.serialNumbers??[],
     serialPhysicalPieceCount(product.rows[0],item.quantity));
   await quarantineReturnedSerials(tx,shopId,item.invoiceLineId,serials,actorId,true);
   for(const serial of serials)await releaseInspectedReturnSerial(
     tx,shopId,serial,actorId,'Inspected complete return and canonical stock movement recorded');
 }
}
