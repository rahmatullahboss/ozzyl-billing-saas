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
const input=z.strictObject({
 brandName:text(160),genericName:text(160),strength:text(120),dosageForm:text(120),
 manufacturer:text(160),packSize:text(160),registrationNo:text(160).nullable(),
 mrpMinor:z.string().regex(/^[1-9][0-9]{0,10}$/).refine(s=>BigInt(s)<=10000000000n).nullable(),
 priceBasis:z.enum(['PACK','UNIT']).nullable(),
 evidenceKind:z.enum(['PACKAGE_LABEL','MANUFACTURER','AUTHORIZED_SUPPLIER']),
 evidenceReference:text(200).refine(s=>s.length>=4),
 independentPrimaryEvidence:z.literal(true)
}).refine(v=>(v.mrpMinor===null)===(v.priceBasis===null),{message:'Price and basis must both be provided or both absent'});
type EvidenceRow={
 id:string;brand_name:string;generic_name:string;strength:string;dosage_form:string;
 manufacturer:string;pack_size:string;registration_no:string|null;mrp_minor:string|null;
 price_basis:'PACK'|'UNIT'|null;evidence_kind:string;evidence_reference:string;recorded_at:Date
};
const fail=(status:number,code:string,message:string):never=>{throw new HttpError(status,code,message);};
export async function shopMedicineEvidenceAvailable(tx:PoolClient){
 return (await tx.query<{present:boolean}>("SELECT to_regclass('public.shop_medicine_primary_evidence') IS NOT NULL AS present")).rows[0]?.present===true;
}
export async function searchShopMedicineEvidence(tx:PoolClient,shopId:string,prefix:string){
 const {rows}=await tx.query<EvidenceRow>(
  "SELECT id,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,registration_no,mrp_minor::text,price_basis,evidence_kind,evidence_reference,recorded_at "+
  "FROM public.shop_medicine_primary_evidence WHERE shop_id=$1 AND (lower(brand_name) LIKE $2 || '%' ESCAPE '\\' OR lower(generic_name) LIKE $2 || '%' ESCAPE '\\') ORDER BY brand_name,id LIMIT 25",[shopId,prefix]);
 return rows.map(m=>({
  id:m.id,source:'SHOP_EVIDENCE' as const,sourceKey:m.id,brandName:m.brand_name,genericName:m.generic_name,
  strength:m.strength,dosageForm:m.dosage_form,manufacturer:m.manufacturer,packSize:m.pack_size,
  registrationNo:m.registration_no,mrpMinor:m.mrp_minor,priceBasis:m.price_basis,
  evidenceKind:m.evidence_kind,evidenceReference:m.evidence_reference,
  referenceUpdatedAt:m.recorded_at.toISOString(),sourceVerified:false,ownerAttested:true
 }));
}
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
}
