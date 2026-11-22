import {createHash} from 'node:crypto';
import {g16Fail,g16PrincipalTx,g16LocationTx,type G16Principal,type G16Tx} from './g16-common.js';
import {commerceDeploymentEnabled} from '../../shared/commerce-capability-policy.js';
export type NonstockCommand={unitId:string;originalReturnEventId:string;serialNumber:string;locationId:string;action:'HOLD'|'DISPOSE'|'SALVAGE_INSPECT'|'SALVAGE_REJECT';reference:string;inspectionEvidence:string;confirmed:true};
async function authority(tx:G16Tx,p:G16Principal){
 await g16PrincipalTx(tx,p,true);
 if(!commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env))return null;
 const r=await tx.query<{epoch:string;ready:boolean}>(`SELECT epoch::text,to_regprocedure('public.g16_serial_nonstock_disposition(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text,text,boolean)') IS NOT NULL AS ready
 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE'`,[p.actor.shopId]);
 return r.rows[0]?.ready?r.rows[0].epoch:null;
}
export async function g16NonstockSerialsTx(tx:G16Tx,p:G16Principal,locationId:string,serialNumber?:string){
 if(!await authority(tx,p))return {enabled:false,units:[]};
 const location=await g16LocationTx(tx,p,locationId,'ADMIN');
 if(location.kind!=='QUARANTINE')g16Fail('G16_SERIAL_NONSTOCK_LOCATION_INVALID',422);
 const damagedReady=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_immediate_damaged_refund_member(uuid,uuid,uuid,boolean)') IS NOT NULL AS ready")).rows[0]?.ready===true;
 const mixedReady=damagedReady&&(await tx.query<{ready:boolean}>("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.g16_immediate_refund_lines') AND attname='damaged_unit_ids' AND NOT attisdropped) AS ready")).rows[0]?.ready===true;
 const salvageInspectionEnabled=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_nonstock_salvage_inspection_ready()') IS NOT NULL AS ready")).rows[0]?.ready===true;
 const salvageRestoreEnabled=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_restore_nonstock_tracked_serial(uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text,boolean)') IS NOT NULL AS ready")).rows[0]?.ready===true;
 const immediateSalvageEnabled=salvageRestoreEnabled&&(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_immediate_salvage_pending(uuid,uuid,uuid,uuid,uuid)') IS NOT NULL AS ready")).rows[0]?.ready===true;
 const partialMixedReady=(await tx.query<{ready:boolean}>("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.invoice_order_partial_return_lines'::regclass AND attname='damaged_unit_ids' AND NOT attisdropped) AS ready")).rows[0]?.ready===true;
 const r=await tx.query(`SELECT u.id,u.serial_number AS "serialNumber",u.product_id AS "productId",e.id AS "originalReturnEventId",
  CASE WHEN h.id IS NULL THEN 'UNVERIFIED_LOCATION' WHEN d.id IS NOT NULL THEN 'DISPOSED' ${salvageInspectionEnabled?"WHEN j.id IS NOT NULL THEN 'SALVAGE_REJECTED' WHEN i.id IS NOT NULL THEN 'SALVAGE_PENDING'":""} ELSE 'HELD' END AS "physicalStatus",
  ${salvageInspectionEnabled?'i.id AS "salvageInspectionEventId",i.nonstock_reference AS "salvageInspectionReference",i.note AS "salvageInspectionEvidence",j.id AS "salvageRejectionEventId",j.nonstock_reference AS "salvageRejectionReference",':''}
  ${salvageRestoreEnabled?`CASE WHEN i.id IS NOT NULL AND j.id IS NULL AND d.id IS NULL AND (e.order_partial_return_id IS NOT NULL ${immediateSalvageEnabled?'OR (e.handover_line_id IS NULL AND e.order_return_id IS NULL)':''}) AND EXISTS(SELECT 1 FROM electronics_serial_pack_memberships pm WHERE pm.shop_id=u.shop_id AND pm.unit_id=u.id AND pm.box_id IS NULL AND pm.location_id=il.source_location_id) AND dst.active AND dst.kind='SALEABLE' AND dst.branch_id IS NOT DISTINCT FROM $4::uuid THEN dst.id ELSE NULL END AS "salvageDestinationId",dst.name AS "salvageDestinationName",`:''}
  h.nonstock_location_id AS "verifiedLocationId",h.recorded_at AS "heldAt",d.recorded_at AS "disposedAt",d.nonstock_reference AS "disposalReference"
 FROM electronics_serial_units u JOIN electronics_serial_events e ON e.shop_id=u.shop_id AND e.unit_id=u.id AND e.invoice_line_id=u.invoice_line_id AND e.event_type='RETURNED'
 LEFT JOIN invoice_order_partial_return_lines l ON l.shop_id=e.shop_id AND l.partial_return_id=e.order_partial_return_id AND l.invoice_line_id=e.invoice_line_id
 LEFT JOIN electronics_serial_events h ON h.shop_id=e.shop_id AND h.unit_id=e.unit_id AND h.nonstock_origin_event_id=e.id AND h.event_type='NONSTOCK_HELD'
 LEFT JOIN electronics_serial_events d ON d.shop_id=e.shop_id AND d.unit_id=e.unit_id AND d.nonstock_origin_event_id=e.id AND d.event_type='NONSTOCK_DISPOSED'
 ${salvageInspectionEnabled?`LEFT JOIN electronics_serial_events i ON i.shop_id=e.shop_id AND i.unit_id=e.unit_id AND i.nonstock_origin_event_id=e.id AND i.event_type='NONSTOCK_SALVAGE_INSPECTED'
 LEFT JOIN electronics_serial_events j ON j.shop_id=e.shop_id AND j.unit_id=e.unit_id AND j.nonstock_origin_event_id=e.id AND j.event_type='NONSTOCK_SALVAGE_REJECTED'`:''}
 ${salvageRestoreEnabled?`LEFT JOIN invoice_lines il ON il.shop_id=e.shop_id AND il.id=e.invoice_line_id
 LEFT JOIN inventory_locations dst ON dst.shop_id=il.shop_id AND dst.id=il.source_location_id`:''}
 WHERE u.shop_id=$1 AND u.state='RETURN_NONSTOCK' AND (((NOT l.restockable AND l.restocked_pieces=0 ${partialMixedReady?'OR e.unit_id=ANY(l.damaged_unit_ids)':''}) AND EXISTS(SELECT 1 FROM electronics_serial_partial_return_units q WHERE q.shop_id=e.shop_id AND q.partial_return_id=e.order_partial_return_id AND q.invoice_line_id=e.invoice_line_id AND q.unit_id=e.unit_id AND q.action='RECEIVED' AND (q.container_id IS NULL OR EXISTS(SELECT 1 FROM electronics_serial_pack_invoice_groups g WHERE g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id AND q.unit_id=ANY(g.unit_ids))) AND q.actor_user_id=e.actor_user_id)) ${damagedReady?`OR (e.order_partial_return_id IS NULL AND e.handover_line_id IS NULL AND EXISTS(SELECT 1 FROM g16_immediate_refund_lines q WHERE q.shop_id=e.shop_id AND q.invoice_line_id=e.invoice_line_id AND q.damaged_serial_keys IS NOT NULL AND e.unit_id=ANY(${mixedReady?'COALESCE(q.damaged_unit_ids,q.serial_unit_ids)':'q.serial_unit_ids'}) AND q.actor_user_id=e.actor_user_id))`:''})
 AND (h.nonstock_location_id=$2 OR (h.id IS NULL AND $3::text IS NOT NULL))
 AND ($3::text IS NULL OR u.serial_key=upper(btrim($3))) ORDER BY u.serial_key LIMIT 500`,[p.actor.shopId,locationId,serialNumber??null,...(salvageRestoreEnabled?[location.branch_id]:[])]);
 return {enabled:true,salvageInspectionEnabled,salvageRestoreEnabled,units:r.rows};
}
type NonstockPackMember={unitId:string;originalReturnEventId:string;serialNumber:string};
export async function g16NonstockPackOptionsTx(tx:G16Tx,p:G16Principal,locationId:string,rootId?:string){
 const epoch=await authority(tx,p);
 if(!epoch||!(await tx.query("SELECT to_regprocedure('public.g16_open_nonstock_pack(uuid,uuid,uuid,uuid,text,bigint,text,text,jsonb)') IS NOT NULL AS ready")).rows[0]?.ready)return {enabled:false,pack:null};
 const loc=await g16LocationTx(tx,p,locationId,'ADMIN');
 if(loc.kind!=='QUARANTINE')g16Fail('G16_NONSTOCK_PACK_LOCATION_INVALID',422);
 if(!rootId)return {enabled:true,pack:null};
 const rows=await tx.query(`SELECT c.id,c.kind,g.invoice_line_id AS "invoiceLineId",g.selling_factor::int AS factor,
 jsonb_agg(jsonb_build_object('unitId',u.id,'serialNumber',u.serial_number,'originalReturnEventId',e.id) ORDER BY u.id) members
 FROM electronics_serial_pack_containers c JOIN electronics_serial_pack_invoice_groups g ON g.shop_id=c.shop_id AND g.container_id=c.id AND g.product_id=c.product_id AND g.location_id=c.location_id
 JOIN electronics_serial_units u ON u.shop_id=g.shop_id AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=g.invoice_line_id AND u.state='RETURN_NONSTOCK'
 JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.box_id=ANY(g.box_ids)
 JOIN electronics_serial_events e ON e.shop_id=u.shop_id AND e.unit_id=u.id AND e.invoice_line_id=u.invoice_line_id AND e.event_type='RETURNED'
 JOIN electronics_serial_events h ON h.shop_id=e.shop_id AND h.unit_id=e.unit_id AND h.nonstock_origin_event_id=e.id AND h.event_type='NONSTOCK_HELD' AND h.nonstock_location_id=$2
 WHERE c.shop_id=$1 AND c.id=$3 AND c.state='SEALED' AND c.parent_carton_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM electronics_serial_events d WHERE d.shop_id=e.shop_id AND d.unit_id=e.unit_id AND d.nonstock_origin_event_id=e.id AND d.event_type='NONSTOCK_DISPOSED')
 GROUP BY c.id,c.kind,g.invoice_line_id,g.selling_factor
 HAVING count(DISTINCT u.id)=g.selling_factor AND count(*)=g.selling_factor`,[p.actor.shopId,locationId,rootId]);
 return {enabled:true,pack:rows.rows.length===1?rows.rows[0]:null};
}
export async function g16OpenNonstockPackTx(tx:G16Tx,p:G16Principal,locationId:string,body:{rootId:string;confirmed:true;inspectionEvidence:string;members:NonstockPackMember[]},key:string){
 const epoch=await authority(tx,p);
 if(!epoch||!(await tx.query("SELECT to_regprocedure('public.g16_open_nonstock_pack(uuid,uuid,uuid,uuid,text,bigint,text,text,jsonb)') IS NOT NULL AS ready")).rows[0]?.ready)g16Fail('G16_NONSTOCK_PACK_SCHEMA_PENDING');
 try{
  const r=await tx.query<{receipt:{eventId:string;rootId:string;locationId:string;unitIds:string[];stockChanged:false;moneyPosted:false;replayed:boolean}}>('SELECT public.g16_open_nonstock_pack($1,$2,$3,$4,$5,$6::bigint,$7,$8,$9::jsonb) AS receipt',[p.actor.shopId,body.rootId,locationId,p.actor.id,p.sessionHash,epoch,key,body.inspectionEvidence,JSON.stringify(body.members)]);
  const receipt=r.rows[0]?.receipt;
  if(!receipt?.eventId||receipt.rootId!==body.rootId||receipt.locationId!==locationId||receipt.stockChanged!==false||receipt.moneyPosted!==false||receipt.unitIds.length!==body.members.length||!body.members.every(m=>receipt.unitIds.includes(m.unitId)))g16Fail('G16_NONSTOCK_PACK_RECEIPT_INVALID');
  return receipt;
 }catch(e){const x=e as {code?:string;message?:string};if(['42501','23514','23505'].includes(x.code??''))g16Fail(x.message?.startsWith('G16_')?x.message:'G16_NONSTOCK_PACK_CONFLICT',x.code==='42501'?403:409);throw e;}
}
export async function g16RestoreNonstockSerialTx(tx:G16Tx,p:G16Principal,locationId:string,body:{unitId:string;originalReturnEventId:string;serialNumber:string;destinationLocationId:string;reference:string;inspectionEvidence:string;confirmed:true},key:string){
 const epoch=await authority(tx,p);
 if(!epoch||!(await tx.query("SELECT to_regprocedure('public.g16_restore_nonstock_tracked_serial(uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text,boolean)') IS NOT NULL AS ready")).rows[0]?.ready)g16Fail('G16_NONSTOCK_SALVAGE_SCHEMA_PENDING');
 const source=await g16LocationTx(tx,p,locationId,'ADMIN'),dest=await g16LocationTx(tx,p,body.destinationLocationId,'ADMIN');
 if(source.kind!=='QUARANTINE'||dest.kind!=='SALEABLE'||source.branch_id!==dest.branch_id)g16Fail('G16_NONSTOCK_SALVAGE_DESTINATION_INVALID',422);
 const shop=p.actor.shopId,action='G16_NONSTOCK_SALVAGE_RESTORE',digest=createHash('sha256').update(JSON.stringify({actor:p.actor.id,locationId,body})).digest('hex');
 await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shop,action,key,digest]);
 const prior=(await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shop,action,key])).rows[0];
 if(prior?.request_hash!==digest)g16Fail('G16_IDEMPOTENCY_MISMATCH');
 if(prior?.response_json)return {...prior.response_json,replayed:true};
 try{
  const r=await tx.query<{receipt:{eventId:string;unitId:string;originalReturnEventId:string;locationId:string;destinationLocationId:string;stockMovementId:string;action:'SALVAGE_RESTORE';globalStockChanged:true;moneyChanged:false;restoredBase:number;recoveredCogsMinor:string}}>('SELECT public.g16_restore_nonstock_tracked_serial($1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10,$11,$12) AS receipt',[shop,body.unitId,body.originalReturnEventId,locationId,body.destinationLocationId,p.actor.id,p.sessionHash,epoch,body.serialNumber,body.reference,body.inspectionEvidence,body.confirmed]);
  const receipt=r.rows[0]?.receipt;
  if(!receipt?.eventId||receipt.unitId!==body.unitId||receipt.originalReturnEventId!==body.originalReturnEventId||receipt.locationId!==locationId||receipt.destinationLocationId!==body.destinationLocationId||!receipt.stockMovementId||receipt.action!=='SALVAGE_RESTORE'||receipt.globalStockChanged!==true||receipt.moneyChanged!==false||receipt.restoredBase!==1||!/^\d+$/.test(receipt.recoveredCogsMinor))g16Fail('G16_NONSTOCK_SALVAGE_RECEIPT_INVALID');
  await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',[shop,action,key,JSON.stringify(receipt)]);
  return {...receipt,replayed:false};
 }catch(e){const x=e as {code?:string;message?:string};if(['42501','23514','23505'].includes(x.code??''))g16Fail(x.message?.startsWith('G16_')?x.message:'G16_NONSTOCK_SALVAGE_CONFLICT',x.code==='42501'?403:409);throw e;}
}
export async function g16NonstockDispositionTx(tx:G16Tx,p:G16Principal,body:NonstockCommand,key:string){
 const epoch=await authority(tx,p);if(!epoch)g16Fail('G16_SERIAL_NONSTOCK_NOT_READY');
 if(body.action.startsWith('SALVAGE_')&&!(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_nonstock_salvage_inspection_ready()') IS NOT NULL AS ready")).rows[0]?.ready)g16Fail('G16_NONSTOCK_SALVAGE_SCHEMA_PENDING');
 const shop=p.actor.shopId,action='G16_SERIAL_NONSTOCK',digest=createHash('sha256').update(JSON.stringify({actor:p.actor.id,body})).digest('hex');
 await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shop,action,key,digest]);
 const prior=(await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shop,action,key])).rows[0];
 if(prior?.request_hash!==digest)g16Fail('G16_IDEMPOTENCY_MISMATCH');
 if(prior?.response_json)return {...prior.response_json,replayed:true};
 try{
  const r=await tx.query<{eventId:string}>('SELECT public.g16_serial_nonstock_disposition($1,$2,$3,$4,$5,$6,$7::bigint,$8,$9,$10,$11,$12) AS "eventId"',
  [shop,body.unitId,body.originalReturnEventId,body.locationId,p.actor.id,p.sessionHash,epoch,body.action,body.serialNumber,body.reference,body.inspectionEvidence,body.confirmed]);
  const result={eventId:r.rows[0].eventId,unitId:body.unitId,originalReturnEventId:body.originalReturnEventId,locationId:body.locationId,action:body.action,globalStockChanged:false,moneyChanged:false};
  await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',[shop,action,key,JSON.stringify(result)]);
  return {...result,replayed:false};
 }catch(e){const x=e as {code?:string;message?:string};if(x.code==='42501'||x.code==='23514'||x.code==='23505')g16Fail(x.message?.startsWith('G16_')?x.message:'G16_SERIAL_NONSTOCK_CONFLICT',x.code==='42501'?403:409);throw e;}
}
