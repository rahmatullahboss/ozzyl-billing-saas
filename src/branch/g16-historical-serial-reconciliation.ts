import {commerceDeploymentEnabled} from '../../shared/commerce-capability-policy.js';
import {g16Fail,g16PrincipalTx,g16LocationTx,g16Audit,type G16Principal,type G16Tx} from './g16-common.js';

const signature='public.g16_reconcile_historical_pack_release(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text)';
async function readiness(tx:G16Tx,p:G16Principal){
 await g16PrincipalTx(tx,p,true);
 if(!commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env))return null;
 return (await tx.query<{epoch:string;ready:boolean}>(`SELECT epoch::text,to_regprocedure($2) IS NOT NULL AS ready FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE'`,[p.actor.shopId,signature])).rows[0]??null;
}
export async function g16HistoricalSerialReleaseOptionsTx(tx:G16Tx,p:G16Principal,destination:string,serialNumber?:string){
 const ready=await readiness(tx,p);
 if(!ready?.ready)return {enabled:false,units:[]};
 const loc=await g16LocationTx(tx,p,destination,'ADMIN');
 if(!['SALEABLE','WAREHOUSE'].includes(loc.kind))g16Fail('G16_HISTORICAL_PACK_LOCATION_DENIED',422);
 if(!serialNumber)return {enabled:true,units:[]};
 // An exact scan supplies a candidate, not approval. Protected writer rechecks
 // the original receipt, all immutable source events, actual GRN and balances.
 const q=await tx.query(`SELECT u.id AS "unitId",u.serial_number AS "serialNumber",u.product_id AS "productId",
  m.location_id AS "sourceLocationId",s.name AS "sourceLocationName",u.custody_location_id AS "destinationLocationId",
  m.last_event_id AS "priorEventId",e.id AS "inspectionEventId",e.recorded_at AS "releasedAt"
  FROM electronics_serial_units u JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
   AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
  JOIN electronics_serial_pack_events prior ON prior.shop_id=m.shop_id AND prior.id=m.last_event_id
  JOIN electronics_serial_events e ON e.shop_id=u.shop_id AND e.id=u.custody_inspection_id AND e.unit_id=u.id
  JOIN inventory_locations s ON s.shop_id=m.shop_id AND s.id=m.location_id AND s.active AND s.kind='QUARANTINE'
  WHERE u.shop_id=$1 AND u.serial_key=upper(btrim($3)) AND u.state='AVAILABLE' AND u.custody_phase='AT_LOCATION'
   AND u.custody_location_id=$2 AND m.location_id<>$2 AND m.box_id IS NULL AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
   AND e.event_type='QUARANTINE_RELEASED' AND e.inspection_source_id=m.location_id AND e.inspection_destination_id=$2
   AND prior.kind IN('QUARANTINE_OPEN','TRANSFER_QUARANTINE') AND u.custody_event_id=e.inspection_transfer_id
   AND NOT EXISTS(SELECT 1 FROM electronics_serial_pack_events x WHERE x.shop_id=u.shop_id AND x.inspection_event_id=e.id)
  LIMIT 2`,[p.actor.shopId,destination,serialNumber]);
 if(q.rows.length>1)g16Fail('G16_HISTORICAL_PACK_AMBIGUOUS');
 return {enabled:true,units:q.rows};
}
export type HistoricalReleaseInput={unitId:string;productId:string;sourceLocationId:string;priorEventId:string;inspectionEventId:string;serialNumber:string;inspectionEvidence:string;confirmed:true};
export async function g16ReconcileHistoricalSerialReleaseTx(tx:G16Tx,p:G16Principal,destination:string,body:HistoricalReleaseInput,key:string){
 const ready=await readiness(tx,p);
 if(!ready?.ready)g16Fail('G16_HISTORICAL_PACK_NOT_READY',409);
 try{
  const result=await tx.query<{receipt:{eventId:string;unitId:string;locationId:string;stockChanged:false;moneyPosted:false;replayed:boolean}}>(
   'SELECT public.g16_reconcile_historical_pack_release($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::bigint,$11,$12,$13) AS receipt',
   [p.actor.shopId,body.unitId,body.productId,body.sourceLocationId,destination,body.priorEventId,body.inspectionEventId,p.actor.id,p.sessionHash,ready!.epoch,key,body.inspectionEvidence,body.serialNumber]);
  const r=result.rows[0]?.receipt;
  if(!r?.eventId||r.unitId!==body.unitId||r.locationId!==destination||r.stockChanged!==false||r.moneyPosted!==false)g16Fail('G16_HISTORICAL_PACK_RECEIPT_INVALID');
  if(!r.replayed)await g16Audit(tx,p,'G16_HISTORICAL_PACK_RELEASE_RECONCILED',r.eventId,{...body,destination,...r});
  return r;
 }catch(error){const e=error as {code?:string;message?:string};
  if(['42501','23514','23505'].includes(e.code??''))g16Fail(e.message?.startsWith('G16_')?e.message:'G16_HISTORICAL_PACK_CONFLICT',e.code==='42501'?403:409);
  throw error;
 }
}
