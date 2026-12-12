/** Single owner-attested primary-source evidence, private to one shop.
 * Never a global catalog record or authority to dispense or publish a price.
 */
import type {FastifyInstance} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {shopActor,activeSubscription} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';

const text=(max:number)=>z.string().trim().min(1).max(max).transform(s=>s.normalize('NFC').replace(/\s+/g,' '));
const evidenceFields={
 registrationNo:text(160).nullable(),
 mrpMinor:z.string().regex(/^[1-9][0-9]{0,10}$/).refine(s=>BigInt(s)<=10000000000n).nullable(),
 priceBasis:z.enum(['PACK','UNIT']).nullable(),
 evidenceKind:z.enum(['PACKAGE_LABEL','MANUFACTURER','AUTHORIZED_SUPPLIER']),
 evidenceReference:text(200).refine(s=>s.length>=4),
 independentPrimaryEvidence:z.literal(true)
};
const matchingBasis=(v:{mrpMinor:string|null;priceBasis:string|null})=>(v.mrpMinor===null)===(v.priceBasis===null);
const input=z.strictObject({
 brandName:text(160),genericName:text(160),strength:text(120),dosageForm:text(120),
 manufacturer:text(160),packSize:text(160),...evidenceFields
}).refine(matchingBasis,{message:'Price and basis must both be provided or both absent'});
const revisionInput=z.strictObject({
 ...evidenceFields,expectedRevision:z.number().int().min(0).max(2147483646),
 reason:text(200).refine(s=>s.length>=4)
}).refine(matchingBasis,{message:'Price and basis must both be provided or both absent'});
type EvidenceRow={
 id:string;brand_name:string;generic_name:string;strength:string;dosage_form:string;
 manufacturer:string;pack_size:string;registration_no:string|null;mrp_minor:string|null;
 price_basis:'PACK'|'UNIT'|null;evidence_kind:string;evidence_reference:string;recorded_at:Date;revision_no?:number
};
const fail=(status:number,code:string,message:string):never=>{throw new HttpError(status,code,message);};
export async function shopMedicineEvidenceAvailable(tx:PoolClient){
 return (await tx.query<{present:boolean}>("SELECT to_regclass('public.shop_medicine_primary_evidence') IS NOT NULL AS present")).rows[0]?.present===true;
}
export async function searchShopMedicineEvidence(tx:PoolClient,shopId:string,prefix:string){
 const revisions=await shopMedicineRevisionAvailable(tx);
 const {rows}=await tx.query<EvidenceRow>(
  revisions?`WITH matches AS (
   SELECT * FROM public.shop_medicine_primary_evidence
   WHERE shop_id=$1 AND (lower(brand_name) LIKE $2 || '%' ESCAPE '\\' OR lower(generic_name) LIKE $2 || '%' ESCAPE '\\')
   ORDER BY brand_name,id LIMIT 25)
  SELECT m.id,m.brand_name,m.generic_name,m.strength,m.dosage_form,m.manufacturer,m.pack_size,
   CASE WHEN r.id IS NULL THEN m.registration_no ELSE r.registration_no END AS registration_no,
   (CASE WHEN r.id IS NULL THEN m.mrp_minor ELSE r.mrp_minor END)::text AS mrp_minor,
   CASE WHEN r.id IS NULL THEN m.price_basis ELSE r.price_basis END AS price_basis,
   COALESCE(r.evidence_kind,m.evidence_kind) AS evidence_kind,COALESCE(r.evidence_reference,m.evidence_reference) AS evidence_reference,
   COALESCE(r.recorded_at,m.recorded_at) AS recorded_at,COALESCE(r.revision_no,0) AS revision_no
  FROM matches m LEFT JOIN LATERAL (
   SELECT * FROM public.shop_medicine_evidence_revisions r WHERE r.shop_id=m.shop_id AND r.evidence_id=m.id ORDER BY r.revision_no DESC LIMIT 1
  ) r ON true ORDER BY m.brand_name,m.id`:
  "SELECT id,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,registration_no,mrp_minor::text,price_basis,evidence_kind,evidence_reference,recorded_at "+
  "FROM public.shop_medicine_primary_evidence WHERE shop_id=$1 AND (lower(brand_name) LIKE $2 || '%' ESCAPE '\\' OR lower(generic_name) LIKE $2 || '%' ESCAPE '\\') ORDER BY brand_name,id LIMIT 25",[shopId,prefix]);
 return rows.map(m=>({
  id:m.id,source:'SHOP_EVIDENCE' as const,sourceKey:m.id,brandName:m.brand_name,genericName:m.generic_name,
  strength:m.strength,dosageForm:m.dosage_form,manufacturer:m.manufacturer,packSize:m.pack_size,
  registrationNo:m.registration_no,mrpMinor:m.mrp_minor,priceBasis:m.price_basis,
  evidenceKind:m.evidence_kind,evidenceReference:m.evidence_reference,
  referenceUpdatedAt:m.recorded_at.toISOString(),sourceVerified:false,ownerAttested:true,
  ...(revisions?{revisionNo:m.revision_no??0}: {})
 }));
}
async function shopMedicineRevisionAvailable(tx:PoolClient){
 return (await tx.query<{present:boolean}>("SELECT to_regclass('public.shop_medicine_evidence_revisions') IS NOT NULL AS present")).rows[0]?.present===true;
}
async function checkCurrentOwner(tx:PoolClient,shopId:string,userId:string,lock:boolean){
 const current=await tx.query(`SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at
  FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 ${lock?'FOR SHARE OF m,s':''}`,[shopId,userId]);
 const m=current.rows[0];
 if(!m||m.role!=='OWNER'||m.active!==true||m.invite_revoked_at)fail(403,'PHARMACY_OWNER_REVOKED','Owner access revoked');
 if(m.subscription_disabled_at||(m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now()))fail(403,'SUBSCRIPTION_EXPIRED','Subscription expired');
}
const revisionParams=z.strictObject({shopId:z.string().uuid(),evidenceId:z.string().uuid()});
export function registerShopMedicinePrimaryEvidence(app:FastifyInstance){
 app.post('/api/shops/:shopId/pharmacy/medicine-evidence',{bodyLimit:8192,config:{rateLimit:{max:12,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {shopId}=z.strictObject({shopId:z.string().uuid()}).parse(request.params);
  const member=await shopActor(request,shopId);
  if(!member||member.role!=='OWNER')return reply.code(403).send({code:'FORBIDDEN',message:'শুধু দোকান মালিক নিজস্ব ওষুধের প্রমাণ সংরক্ষণ করতে পারবেন'});
  if(!activeSubscription(member))return reply.code(403).send({code:'SUBSCRIPTION_EXPIRED',message:'দোকানের সাবস্ক্রিপশন শেষ হয়েছে'});
  const v=input.parse(request.body);
  const hash=createHash('sha256').update(JSON.stringify(v)).digest('hex');
  const result=await scopedTx(shopId,async tx=>{
   const current=await tx.query(`SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at
    FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m,s`,[shopId,member.id]);
   const m=current.rows[0];
   if(!m||m.role!=='OWNER'||m.active!==true||m.invite_revoked_at)fail(403,'PHARMACY_OWNER_REVOKED','Owner access revoked');
   if(m.subscription_disabled_at||(m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now()))fail(403,'SUBSCRIPTION_EXPIRED','Subscription expired');
   if(!await shopMedicineEvidenceAvailable(tx))fail(503,'MEDICINE_EVIDENCE_NOT_READY','Primary evidence storage is not ready');
   const known=await tx.query<{id:string}>(`SELECT id FROM public.medicine_reference_catalog
    WHERE lower(btrim(brand_name))=lower($1) AND lower(btrim(generic_name))=lower($2)
    AND lower(btrim(strength))=lower($3) AND lower(btrim(dosage_form))=lower($4)
    AND lower(btrim(manufacturer))=lower($5) AND lower(btrim(pack_size))=lower($6) LIMIT 1`,
    [v.brandName,v.genericName,v.strength,v.dosageForm,v.manufacturer,v.packSize]);
   if(known.rows.length)fail(409,'MEDICINE_ALREADY_IN_GLOBAL_CATALOG','This medicine identity already exists in the shared reference catalog');

   const inserted=await tx.query<{id:string}>(`INSERT INTO public.shop_medicine_primary_evidence(
    shop_id,actor_user_id,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,
    registration_no,mrp_minor,price_basis,evidence_kind,evidence_reference,request_sha256)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::bigint,$11,$12,$13,$14)
    ON CONFLICT DO NOTHING RETURNING id`,[shopId,member.id,v.brandName,v.genericName,v.strength,v.dosageForm,v.manufacturer,v.packSize,
     v.registrationNo,v.mrpMinor,v.priceBasis,v.evidenceKind,v.evidenceReference,hash]);
   if(inserted.rows[0])return {id:inserted.rows[0].id,replayed:false};
   const existing=await tx.query<{id:string;request_sha256:string}>(`SELECT id,request_sha256 FROM public.shop_medicine_primary_evidence
    WHERE shop_id=$1 AND lower(btrim(brand_name))=lower($2) AND lower(btrim(generic_name))=lower($3)
    AND lower(btrim(strength))=lower($4) AND lower(btrim(dosage_form))=lower($5)
    AND lower(btrim(manufacturer))=lower($6) AND lower(btrim(pack_size))=lower($7)`,
    [shopId,v.brandName,v.genericName,v.strength,v.dosageForm,v.manufacturer,v.packSize]);
   const prior=existing.rows[0];
   if(!prior||prior.request_sha256!==hash)fail(409,'MEDICINE_EVIDENCE_CONFLICT','Existing identity has different evidence; no previous record was changed');
   return {id:prior.id,replayed:true};
  });
  return reply.code(result.replayed?200:201).send({...result,brandName:v.brandName,genericName:v.genericName,ownerAttested:true,sourceVerified:false,globalPublished:false,saleAllowed:false});
 });
 const revisionPath='/api/shops/:shopId/pharmacy/medicine-evidence/:evidenceId/revisions';
 app.get(revisionPath,{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {shopId,evidenceId}=revisionParams.parse(request.params);
  const member=await shopActor(request,shopId);
  if(!member||member.role!=='OWNER'||!activeSubscription(member))return reply.code(403).send({code:'FORBIDDEN',message:'Owner access required'});
  return scopedTx(shopId,async tx=>{
   await checkCurrentOwner(tx,shopId,member.id,false);
   if(!await shopMedicineRevisionAvailable(tx))fail(503,'MEDICINE_REVISION_NOT_READY','Revision storage is not ready');
   const original=await tx.query(`SELECT 0 AS revision_no,registration_no,mrp_minor::text,price_basis,evidence_kind,evidence_reference,recorded_at,actor_user_id,NULL::text AS reason
    FROM public.shop_medicine_primary_evidence WHERE shop_id=$1 AND id=$2`,[shopId,evidenceId]);
   if(!original.rows[0])fail(404,'MEDICINE_EVIDENCE_NOT_FOUND','Shop reference not found');
   const versions=await tx.query(`SELECT revision_no,registration_no,mrp_minor::text,price_basis,evidence_kind,evidence_reference,recorded_at,actor_user_id,reason
    FROM public.shop_medicine_evidence_revisions WHERE shop_id=$1 AND evidence_id=$2 ORDER BY revision_no DESC LIMIT 20`,[shopId,evidenceId]);
   return reply.header('cache-control','no-store').send({original:original.rows[0],revisions:versions.rows,latestRevision:versions.rows[0]?.revision_no??0,saleAllowed:false});
  },{readOnly:true,isolation:'REPEATABLE READ'});
 });
 app.post(revisionPath,{bodyLimit:8192,config:{rateLimit:{max:12,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {shopId,evidenceId}=revisionParams.parse(request.params);
  const member=await shopActor(request,shopId);
  if(!member||member.role!=='OWNER'||!activeSubscription(member))return reply.code(403).send({code:'FORBIDDEN',message:'Owner access required'});
  const v=revisionInput.parse(request.body);
  const hash=createHash('sha256').update(JSON.stringify(v)).digest('hex');
  const result=await scopedTx(shopId,async tx=>{
   await checkCurrentOwner(tx,shopId,member.id,true);
   if(!await shopMedicineRevisionAvailable(tx))fail(503,'MEDICINE_REVISION_NOT_READY','Revision storage is not ready');
   const original=await tx.query(`SELECT id FROM public.shop_medicine_primary_evidence WHERE shop_id=$1 AND id=$2`,[shopId,evidenceId]);
   if(!original.rows[0])fail(404,'MEDICINE_EVIDENCE_NOT_FOUND','Shop reference not found');
   // The original table is intentionally not UPDATE-granted. Serialize this identity with a transaction lock.
   await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",['medicine-evidence-revision|'+shopId+'|'+evidenceId]);
   const existing=await tx.query<{id:string;revision_no:number;request_sha256:string}>(`SELECT id,revision_no,request_sha256 FROM public.shop_medicine_evidence_revisions
    WHERE shop_id=$1 AND evidence_id=$2 AND revision_no=$3`,[shopId,evidenceId,v.expectedRevision+1]);
   if(existing.rows[0]?.request_sha256===hash)return {id:existing.rows[0].id,revisionNo:existing.rows[0].revision_no,replayed:true};
   const current=await tx.query<{n:number}>(`SELECT COALESCE(MAX(revision_no),0)::int AS n FROM public.shop_medicine_evidence_revisions WHERE shop_id=$1 AND evidence_id=$2`,[shopId,evidenceId]);
   if(current.rows[0].n!==v.expectedRevision)fail(409,'MEDICINE_REVISION_STALE','Reference changed; refresh and review the latest evidence');
   const inserted=await tx.query<{id:string}>(`INSERT INTO public.shop_medicine_evidence_revisions(
    shop_id,evidence_id,revision_no,actor_user_id,registration_no,mrp_minor,price_basis,evidence_kind,evidence_reference,reason,request_sha256)
    VALUES($1,$2,$3,$4,$5,$6::bigint,$7,$8,$9,$10,$11) RETURNING id`,
    [shopId,evidenceId,v.expectedRevision+1,member.id,v.registrationNo,v.mrpMinor,v.priceBasis,v.evidenceKind,v.evidenceReference,v.reason,hash]);
   return {id:inserted.rows[0].id,revisionNo:v.expectedRevision+1,replayed:false};
  });
  return reply.code(result.replayed?200:201).send({...result,ownerAttested:true,sourceVerified:false,globalPublished:false,saleAllowed:false});
 });

}
