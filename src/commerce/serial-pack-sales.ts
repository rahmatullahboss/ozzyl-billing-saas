/** Original invoice-transaction adapter. No independent serial/stock writer. */
import type {PoolClient} from 'pg';
import {SerialIntegrityError,verifySerialBatch} from '../electronics-serial-domain.js';
import type {SealedPackInvoiceGroup} from '../../shared/order-delivery-contract.js';
type Tx=Pick<PoolClient,'query'>;
export async function readOriginalPackInvoiceGroupsTx(tx:Tx,shopId:string,invoiceId:string){
 const result=new Map<string,SealedPackInvoiceGroup[]>();
 const installed=await tx.query<{ready:boolean}>(`SELECT to_regclass('public.electronics_serial_pack_invoice_groups') IS NOT NULL AS ready`);
 if(!installed.rows[0]?.ready)return result;
 const rows=await tx.query<{invoice_line_id:string;groups:SealedPackInvoiceGroup[]}>(`SELECT g.invoice_line_id,jsonb_agg(jsonb_build_object('physicalId',g.container_id,'kind',g.kind,'factor',g.selling_factor,'serialKeys',g.serial_keys,'boxIds',g.box_ids) ORDER BY g.container_id) AS groups FROM electronics_serial_pack_invoice_groups g JOIN invoice_lines l ON l.shop_id=g.shop_id AND l.id=g.invoice_line_id WHERE g.shop_id=$1 AND l.invoice_id=$2 GROUP BY g.invoice_line_id`,[shopId,invoiceId]);
 for(const row of rows.rows)result.set(row.invoice_line_id,row.groups);
 return result;
}
export type PackSaleAuthorization={actorId:string;actorRole:'OWNER'|'CASHIER';sessionHash:string;authorityEpoch:string};
type Group={physicalId:string;unitIds:string[];serialKeys:string[];factor:number};
const fail=(code:string):never=>{throw new SerialIntegrityError(code,code);};
export const sealedPackSalesEnabled=()=>process.env.OZZYL_SERIAL_PACK_SALES_ENABLED==='true';
const validIds=(ids:readonly string[])=>ids.length>0&&ids.length<=500&&new Set(ids).size===ids.length&&ids.every(x=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x));
export async function pinOriginalPackInvoiceTx(tx:Tx,shopId:string,lineId:string,ids:readonly string[],
 auth:PackSaleAuthorization|null|undefined):Promise<string[]>{
 if(!sealedPackSalesEnabled()||!auth)fail('SERIAL_PACK_SALES_NOT_CERTIFIED');
 if(!validIds(ids))fail('SERIAL_PACK_INVOICE_COMMAND_INVALID');
 const ready=await tx.query<{ready:boolean}>(`SELECT
 to_regprocedure('public.electronics_pack_pin_original_invoice(uuid,uuid,uuid,text,text,bigint,uuid[])') IS NOT NULL
 AND to_regprocedure('public.electronics_pack_verify_whole_transition()') IS NOT NULL AS ready`);
 if(!ready.rows[0]?.ready)fail('SERIAL_PACK_SALES_SCHEMA_PENDING');
 try{
 const result=await tx.query<{groups:Group[]}>(`SELECT public.electronics_pack_pin_original_invoice(
 $1,$2,$3,$4,$5,$6::bigint,$7::uuid[]) AS groups`,
 [shopId,lineId,auth!.actorId,auth!.sessionHash,auth!.actorRole,auth!.authorityEpoch,[...ids].sort()]);
 const groups=result.rows[0]?.groups??[];
 if(groups.length!==ids.length||groups.some(g=>!ids.includes(g.physicalId)||g.unitIds.length!==g.factor||g.serialKeys.length!==g.factor))
   fail('SERIAL_PACK_INVOICE_EXACT_CONTENTS_REQUIRED');
 return verifySerialBatch(groups.flatMap(g=>g.serialKeys),groups.reduce((n,g)=>n+g.factor,0));
 }catch(error){
 const e=error as {code?:string;message?:string};
 if(e instanceof SerialIntegrityError)throw e;
 if(e.code==='42501'||e.code==='23514'||e.code==='23505')
   fail(e.message&&/^SERIAL_PACK_[A-Z0-9_]+$/.test(e.message)?e.message:'SERIAL_PACK_INVOICE_SOURCE_CONFLICT');
 throw error;
 }
}
/** Resolve selection using immutable historical group evidence, not current
 * catalog factors, pack scan guesses or serial order. SQL also verifies whole
 * physical groups against the canonical handover event at commit.
 */
export async function requirePackSelectionForPinnedLineTx(tx:Tx,shopId:string,lineId:string){
 const installed=await tx.query<{ready:boolean}>(`SELECT to_regclass('public.electronics_serial_pack_invoice_groups') IS NOT NULL AS ready`);
 if(!installed.rows[0]?.ready)return;
 const pinned=await tx.query(`SELECT 1 FROM electronics_serial_pack_invoice_groups WHERE shop_id=$1 AND invoice_line_id=$2 LIMIT 1`,[shopId,lineId]);
 if(pinned.rowCount)fail('SERIAL_PACK_HANDOVER_ORIGINAL_ALLOCATION_REQUIRED');
}
export async function resolveOriginalPackHandoverTx(tx:Tx,shopId:string,lineId:string,
 ids:readonly string[],quantity:string):Promise<string[]>{
 if(!validIds(ids)||Number(quantity)!==ids.length)fail('SERIAL_PACK_HANDOVER_SELECTION_COUNT');
 const installed=await tx.query<{ready:boolean}>(`SELECT to_regclass('public.electronics_serial_pack_invoice_groups') IS NOT NULL AS ready`);
 if(!installed.rows[0]?.ready)fail('SERIAL_PACK_SALES_SCHEMA_PENDING');
 const groups=await tx.query<{container_id:string;serial_keys:string[];selling_factor:number}>(`
 SELECT g.container_id,g.serial_keys,g.selling_factor FROM electronics_serial_pack_invoice_groups g
 WHERE g.shop_id=$1 AND g.invoice_line_id=$2 AND g.container_id=ANY($3::uuid[])
 AND g.selling_factor=(SELECT count(*) FROM electronics_serial_units u WHERE u.shop_id=g.shop_id
    AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=g.invoice_line_id AND u.state='ALLOCATED')`,
 [shopId,lineId,[...ids]]);
 if(groups.rows.length!==ids.length)fail('SERIAL_PACK_HANDOVER_ORIGINAL_ALLOCATION_REQUIRED');
 return verifySerialBatch(groups.rows.flatMap(g=>g.serial_keys),groups.rows.reduce((n,g)=>n+g.selling_factor,0));
}
