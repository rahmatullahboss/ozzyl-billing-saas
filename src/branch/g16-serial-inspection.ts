import {g16Fail,g16PrincipalTx,g16LocationTx,type G16Principal,type G16Tx} from './g16-common.js';
import {commerceDeploymentEnabled} from '../../shared/commerce-capability-policy.js';
export type SerialInspectionInput={unitId:string;sourceLocationId:string;destinationLocationId:string;expectedTransferId:string;inspectionEvidence:string};
async function ready(tx:G16Tx,principal:G16Principal){
 await g16PrincipalTx(tx,principal,true);
 if(!commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env))g16Fail('G16_SERIAL_INSPECTION_DISABLED',403);
 const q=await tx.query<{epoch:string;ready:boolean}>(`SELECT epoch::text,
 to_regprocedure('public.g16_serial_release_quarantine(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text)') IS NOT NULL AS ready
 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE'`,[principal.actor.shopId]);
 if(!q.rows[0]?.ready)g16Fail('G16_SERIAL_INSPECTION_NOT_READY');
 return q.rows[0].epoch;
}
export async function g16QuarantinedSerialOptionsTx(tx:G16Tx,p:G16Principal,source:string,serialNumber?:string){
 await g16PrincipalTx(tx,p,true);
 if(!commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env))return {enabled:false,units:[]};
 const q=await tx.query<{ready:boolean}>(`SELECT EXISTS(SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE')
 AND to_regprocedure('public.g16_serial_release_quarantine(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text)') IS NOT NULL AS ready`,[p.actor.shopId]);
 if(!q.rows[0]?.ready)return {enabled:false,units:[]};
 const loc=await g16LocationTx(tx,p,source,'ADMIN');
 if(loc.kind!=='QUARANTINE')g16Fail('G16_SERIAL_INSPECTION_LOCATION_INVALID',422);
 const units=await tx.query(`SELECT u.id,u.serial_number AS "serialNumber",u.product_id AS "productId",u.custody_event_id AS "expectedTransferId"
 FROM electronics_serial_units u JOIN electronics_serial_events e ON e.shop_id=u.shop_id AND e.unit_id=u.id
 AND e.transfer_event_id=u.custody_event_id AND e.event_type='TRANSFER_QUARANTINED'
 JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
 WHERE u.shop_id=$1 AND u.custody_location_id=$2 AND u.custody_phase='AT_LOCATION' AND u.state='AVAILABLE'
 AND m.box_id IS NULL AND ($3::text IS NULL OR u.serial_key=upper(btrim($3)))
 ORDER BY u.serial_key LIMIT 500`,[p.actor.shopId,source,serialNumber??null]);
 return {enabled:true,units:units.rows};
}
export async function g16ReleaseQuarantinedSerialTx(tx:G16Tx,p:G16Principal,body:SerialInspectionInput,key:string){
 // Reuse original app idempotency store; transaction includes the protected writer.
 const epoch=await ready(tx,p),shop=p.actor.shopId;
 const {createHash}=await import('node:crypto');
 const action='G16_SERIAL_QUARANTINE_RELEASE',digest=createHash('sha256').update(JSON.stringify({actor:p.actor.id,body})).digest('hex');
 await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shop,action,key,digest]);
 const old=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shop,action,key]);
 if(old.rows[0]?.request_hash!==digest)g16Fail('G16_IDEMPOTENCY_MISMATCH');
 if(old.rows[0]?.response_json)return {...old.rows[0].response_json,replayed:true};
 try{
 const result=await tx.query<{eventId:string}>('SELECT public.g16_serial_release_quarantine($1,$2,$3,$4,$5,$6,$7::bigint,$8,$9) AS "eventId"',
 [shop,body.unitId,body.sourceLocationId,body.destinationLocationId,p.actor.id,p.sessionHash,epoch,body.expectedTransferId,body.inspectionEvidence]);
 const response={eventId:result.rows[0].eventId,unitId:body.unitId,sourceLocationId:body.sourceLocationId,destinationLocationId:body.destinationLocationId,globalStockChanged:false};
 await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',[shop,action,key,JSON.stringify(response)]);
 return {...response,replayed:false};
 }catch(e){const x=e as {code?:string;message?:string};if(x.code==='42501'||x.code==='23514'||x.code==='23505')g16Fail(x.message?.startsWith('G16_')?x.message:'G16_SERIAL_INSPECTION_CONFLICT',x.code==='42501'?403:409);throw e;}
}
