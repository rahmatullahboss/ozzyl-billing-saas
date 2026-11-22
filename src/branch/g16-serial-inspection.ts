import {g16Fail,g16PrincipalTx,g16LocationTx,g16Once,g16Audit,type G16Principal,type G16Tx} from './g16-common.js';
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
 const disposalAvailable=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text,uuid)') IS NOT NULL AS ready")).rows[0]?.ready===true;
  const units=await tx.query(`SELECT u.id,u.serial_number AS "serialNumber",u.product_id AS "productId",u.custody_event_id AS "expectedTransferId",s.revision::text AS "stockRevision"
 FROM electronics_serial_units u JOIN electronics_serial_events e ON e.shop_id=u.shop_id AND e.unit_id=u.id
 AND e.transfer_event_id=u.custody_event_id AND e.event_type='TRANSFER_QUARANTINED'
 JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
 JOIN location_stock s ON s.shop_id=u.shop_id AND s.location_id=u.custody_location_id AND s.product_id=u.product_id
 WHERE u.shop_id=$1 AND u.custody_location_id=$2 AND u.custody_phase='AT_LOCATION' AND u.state='AVAILABLE'
 AND m.box_id IS NULL AND ($3::text IS NULL OR u.serial_key=upper(btrim($3)))
 ORDER BY u.serial_key LIMIT 500`,[p.actor.shopId,source,serialNumber??null]);
 return {enabled:true,disposalAvailable,units:units.rows};
}
export async function g16QuarantinedPackOptionsTx(tx:G16Tx,p:G16Principal,source:string,rootId?:string){
 await g16PrincipalTx(tx,p,true);
 const loc=await g16LocationTx(tx,p,source,'ADMIN');
 if(loc.kind!=='QUARANTINE')g16Fail('G16_PACK_INSPECTION_LOCATION_INVALID',422);
 const enabled=commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env)&&(await tx.query<{ready:boolean}>(`SELECT
   to_regprocedure('public.g16_open_quarantined_sealed_pack(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text)') IS NOT NULL
   AND EXISTS(SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE') AS ready`,[p.actor.shopId])).rows[0]?.ready===true;
 if(!enabled)return {enabled:false,packs:[]};
 const rows=await tx.query(`SELECT c.id,c.kind,c.product_id AS "productId",e.transfer_event_id AS "expectedTransferId",
  e.affected_unit_ids AS "unitIds"
  FROM electronics_serial_pack_containers c JOIN electronics_serial_pack_events e ON e.shop_id=c.shop_id AND e.id=c.last_event_id AND e.product_id=c.product_id
  WHERE c.shop_id=$1 AND c.location_id=$2 AND c.state='SEALED' AND c.parent_carton_id IS NULL
    AND e.kind='TRANSFER_QUARANTINE' AND e.transfer_event_id IS NOT NULL AND c.id=ANY(e.affected_container_ids)
    AND ($3::uuid IS NULL OR c.id=$3) AND cardinality(e.affected_unit_ids)=(SELECT count(*) FROM electronics_serial_units u
      WHERE u.shop_id=c.shop_id AND u.id=ANY(e.affected_unit_ids) AND u.product_id=c.product_id AND u.state='AVAILABLE'
       AND u.custody_phase='AT_LOCATION' AND u.custody_location_id=$2 AND u.custody_event_id=e.transfer_event_id)
  ORDER BY c.id LIMIT 500`,[p.actor.shopId,source,rootId??null]);
 const classificationAvailable=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_serial_release_quarantine(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text)') IS NOT NULL AS ready")).rows[0]?.ready===true;
 const packs=rows.rows as Array<{id:string;unitIds:string[]}>;
 // Only load serial detail for a scanned root, never for the entire warehouse.
 const ids=rootId?[...new Set(packs.filter(pack=>pack.unitIds.length<=100).flatMap(pack=>pack.unitIds))]:[];
 const members=ids.length?await tx.query<{unitId:string;serialNumber:string}>(`SELECT id AS "unitId",serial_number AS "serialNumber" FROM electronics_serial_units WHERE shop_id=$1 AND id=ANY($2::uuid[])`,[p.actor.shopId,ids]):{rows:[]};
 const names=new Map(members.rows.map(m=>[m.unitId,m.serialNumber]));
 return {enabled:true,classificationAvailable,packs:packs.map(pack=>({...pack,members:rootId&&pack.unitIds.length<=100?pack.unitIds.map(unitId=>({unitId,serialNumber:names.get(unitId)??null})):undefined}))};
}
export async function g16OpenQuarantinedPackTx(tx:G16Tx,p:G16Principal,source:string,body:{rootId:string;productId:string;expectedTransferId:string;inspectionEvidence:string;confirmed:true},key:string){
 const epoch=await ready(tx,p);
 if(!(await tx.query("SELECT to_regprocedure('public.g16_open_quarantined_sealed_pack(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text)') IS NOT NULL AS ready")).rows[0]?.ready)g16Fail('G16_PACK_INSPECTION_NOT_READY',409);
 try{
 const r=await tx.query<{receipt:{eventId:string;rootId:string;locationId:string;unitIds:string[];stockChanged:false;moneyPosted:false;replayed:boolean}}>(
 'SELECT public.g16_open_quarantined_sealed_pack($1,$2,$3,$4,$5,$6,$7::bigint,$8,$9,$10) AS receipt',
 [p.actor.shopId,body.rootId,body.productId,source,p.actor.id,p.sessionHash,epoch,body.expectedTransferId,key,body.inspectionEvidence]);
 const result=r.rows[0]?.receipt;
 if(!result?.eventId||result.rootId!==body.rootId||result.locationId!==source||!Array.isArray(result.unitIds)||!result.unitIds.length||result.stockChanged!==false||result.moneyPosted!==false)g16Fail('G16_PACK_INSPECTION_RECEIPT_INVALID');
 return result;
 }catch(error){const e=error as {code?:string;message?:string};if(['42501','23514','23505'].includes(e.code??''))g16Fail(e.message?.startsWith('G16_')?e.message:'G16_PACK_INSPECTION_CONFLICT',e.code==='42501'?403:409);throw error;}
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

type PackInspectionMember={unitId:string;serialNumber:string;disposition:'HOLD'|'RELEASE'};
export type PackClassificationInput={rootId:string;productId:string;expectedTransferId:string;inspectionEvidence:string;confirmed:true;destinationLocationId?:string;members:PackInspectionMember[]};
export async function g16ClassifyQuarantinedPackTx(tx:G16Tx,p:G16Principal,source:string,body:PackClassificationInput,key:string){
 // Original app-authorized unpack and release share one transaction.
 // Held members remain stocked quarantine; separate executor authorizes disposal.
 await ready(tx,p);
 const loc=await g16LocationTx(tx,p,source,'ADMIN');
 if(loc.kind!=='QUARANTINE')g16Fail('G16_PACK_INSPECTION_LOCATION_INVALID',422);
 const releases=body.members.filter(m=>m.disposition==='RELEASE');
 if(Boolean(releases.length)!==Boolean(body.destinationLocationId))g16Fail('G16_PACK_INSPECTION_DESTINATION_REQUIRED',422);
 if(body.destinationLocationId){
  const dest=await g16LocationTx(tx,p,body.destinationLocationId,'ADMIN');
  if(dest.kind==='QUARANTINE'||dest.branch_id!==loc.branch_id)g16Fail('G16_PACK_INSPECTION_DESTINATION_INVALID',422);
 }
 const {createHash}=await import('node:crypto');
 const subkey=(kind:string,id:string)=>createHash('sha256').update(JSON.stringify(['PACK_CLASSIFY_V1',p.actor.shopId,p.actor.id,key,kind,id])).digest('hex');
 const shop=p.actor.shopId,action='G16_PACK_CLASSIFICATION',digest=createHash('sha256').update(JSON.stringify({actor:p.actor.id,source,body})).digest('hex');
 await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shop,action,key,digest]);
 const prior=(await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shop,action,key])).rows[0];
 if(prior?.request_hash!==digest)g16Fail('G16_IDEMPOTENCY_MISMATCH');
 if(prior?.response_json)return {...prior.response_json,replayed:true};
 {
  const ids=body.members.map(m=>m.unitId),keys=body.members.map(m=>m.serialNumber.trim().toUpperCase());
  if(new Set(ids).size!==ids.length||new Set(keys).size!==keys.length||ids.length<1)g16Fail('G16_PACK_INSPECTION_EXACT_UNITS_REQUIRED',422);
  const opened=await g16OpenQuarantinedPackTx(tx,p,source,body,subkey('OPEN',body.rootId));
  if(opened.replayed||opened.unitIds.length!==ids.length||!opened.unitIds.every(id=>ids.includes(id)))g16Fail('G16_PACK_INSPECTION_EXACT_UNITS_REQUIRED');
  const units=await tx.query<{id:string;serial_key:string}>(`SELECT u.id,u.serial_key FROM electronics_serial_units u JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
    WHERE u.shop_id=$1 AND u.product_id=$2 AND u.id=ANY($3::uuid[]) AND u.state='AVAILABLE' AND u.custody_phase='AT_LOCATION'
    AND u.custody_location_id=$4 AND u.custody_event_id=$5 AND m.box_id IS NULL AND m.location_id=$4`,
    [p.actor.shopId,body.productId,ids,source,body.expectedTransferId]);
  const actual=new Map(units.rows.map(u=>[u.id,u.serial_key]));
  if(actual.size!==ids.length||body.members.some(m=>actual.get(m.unitId)!==m.serialNumber.trim().toUpperCase()))g16Fail('G16_PACK_INSPECTION_SERIAL_MISMATCH');
  const results:Array<{unitId:string;disposition:PackInspectionMember['disposition'];eventId?:string}>=[];
  for(const member of body.members.slice().sort((a,b)=>a.unitId.localeCompare(b.unitId))){
   if(member.disposition==='HOLD'){results.push({unitId:member.unitId,disposition:member.disposition});continue;}
   if(member.disposition==='RELEASE'){
    const receipt=await g16ReleaseQuarantinedSerialTx(tx,p,{unitId:member.unitId,sourceLocationId:source,destinationLocationId:body.destinationLocationId!,expectedTransferId:body.expectedTransferId,inspectionEvidence:body.inspectionEvidence},subkey('RELEASE',member.unitId));
    if(receipt.replayed||!receipt.eventId||receipt.unitId!==member.unitId)g16Fail('G16_PACK_INSPECTION_RECEIPT_INVALID');
    results.push({unitId:member.unitId,disposition:'RELEASE',eventId:receipt.eventId});
   }
  }
  const response={eventId:opened.eventId,rootId:body.rootId,locationId:source,unitIds:opened.unitIds,results,heldBase:results.filter(m=>m.disposition==='HOLD').length,globalStockChanged:false as const,releasedBase:releases.length,moneyPosted:false as const};
  await g16Audit(tx,p,'G16_PACK_CLASSIFICATION',opened.eventId,{...body,...response});
  const done=await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3 AND response_json IS NULL',[shop,action,key,JSON.stringify(response)]);
  if(done.rowCount!==1)g16Fail('G16_IDEMPOTENCY_COMMIT_CONFLICT');
  return {...response,replayed:false};
 }
}

export async function g16DisposeStockedSerialTx(tx:G16Tx,p:G16Principal,body:{unitId:string;productId:string;expectedTransferId:string;locationId:string;stockRevision:number;inspectionEvidence:string;confirmed:true},key:string){
 await g16PrincipalTx(tx,p,true);
 if(!commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env))g16Fail('G16_SERIAL_INSPECTION_DISABLED',403);
 const loc=await g16LocationTx(tx,p,body.locationId,'ADMIN');
 if(loc.kind!=='QUARANTINE')g16Fail('G16_SERIAL_INSPECTION_LOCATION_INVALID',422);
 if(!(await tx.query("SELECT to_regprocedure('public.g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text,uuid)') IS NOT NULL AS ready")).rows[0]?.ready)g16Fail('G16_STOCK_DISPOSAL_NOT_ADMITTED',403);
 return g16Once(tx,p,'G16_STOCKED_SERIAL_DISPOSAL',key,body,async()=>{
  try{
   const r=await tx.query<{receipt:{eventId:string;action:'DISPOSE';quantityBase:number;stockMovementId:string;serialUnitId:string;valuationStatus:string;moneyPosted:false}}>(
    'SELECT public.g16_dispose_original_pcs_quarantine($1,$2,$3,$4,$5,$6::bigint,1::bigint,NULL::uuid,$7,$8,$9) AS receipt',
    [p.actor.shopId,p.actor.id,p.sessionHash,body.productId,loc.id,body.stockRevision,body.expectedTransferId,body.inspectionEvidence,body.unitId]);
   const receipt=r.rows[0]?.receipt;
   if(!receipt?.eventId||!receipt.stockMovementId||receipt.action!=='DISPOSE'||receipt.quantityBase!==1||receipt.serialUnitId!==body.unitId||receipt.moneyPosted!==false)
    return g16Fail('G16_STOCK_DISPOSAL_RECEIPT_INVALID');
   await g16Audit(tx,p,'G16_STOCKED_SERIAL_DISPOSAL',receipt.eventId,{...body,...receipt});
   return receipt;
  }catch(error){const e=error as {code?:string;message?:string};if(e.code==='42501'||e.code==='23514'||e.code==='23505')g16Fail(e.message?.startsWith('G16_')?e.message:'G16_STOCK_DISPOSAL_CONFLICT',e.code==='42501'?403:409);throw error;}
 });
}
