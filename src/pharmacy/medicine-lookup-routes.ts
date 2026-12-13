/**
 * Read-only HMS medicine reference discovery. This is NOT a dispensing endpoint.
 * Master identity cannot by itself authorize OTC classification, prescription
 * handling or a financial sale. Reuses shared session/shop authorization.
 */
import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {shopActor,activeSubscription} from '../auth.js';
import {scopedTx} from '../db.js';
import {fetchMedexCandidates,medexFallbackEnabled} from './medex-adapter.js';
import {resolveMedicineFallback} from './medicine-fallback-policy.mjs';
import {lookupDgdaReference} from './dgda-reference-review.mjs';
import {registerShopMedicinePrimaryEvidence,searchShopMedicineEvidence,shopMedicineEvidenceAvailable} from './shop-medicine-primary-evidence.js';

const params=z.object({shopId:z.string().uuid()});
const query=z.object({q:z.string().trim().min(2).max(80),external:z.enum(['0','1']).optional()});
type MedicineRow={
 id:string;source:'HMS'|'DGDA'|'MEDEX'|'BDMEDDATA';source_key:string;
 brand_name:string;generic_name:string|null;strength:string|null;
 dosage_form:string|null;manufacturer:string|null;pack_size:string|null;
 mrp_minor:string|null;source_verified:boolean;updated_at:Date;
};
export function registerMedicineLookupRoutes(app:FastifyInstance):void{
  registerShopMedicinePrimaryEvidence(app);
  // Deliberate single lookup only: the selected local row supplies the brand.
  // No patient/shop information or free-text brand is sent to the external registry.
  app.post('/api/shops/:shopId/pharmacy/medicines/dgda-review',
    {config:{rateLimit:{max:5,timeWindow:'1 minute'}}},async(request,reply)=>{
      const {shopId}=params.parse(request.params);
      const member=await shopActor(request,shopId);
      if(!member||member.role!=='OWNER')return reply.code(403).send({code:'FORBIDDEN'});
      if(!activeSubscription(member))return reply.code(403).send({code:'SUBSCRIPTION_EXPIRED'});
      const {medicineId,code}=z.strictObject({medicineId:z.string().uuid(),
        code:z.string().max(160).regex(/^[0-9]{3}-[0-9]{4}-[0-9]{3}--[a-z0-9]+(?:-[a-z0-9]+)*$/)}).parse(request.body);
      const row=await scopedTx(shopId,async tx=>{
        const found=await tx.query<{brand_name:string}>(
          "SELECT brand_name FROM public.medicine_reference_catalog WHERE id=$1 AND source='BDMEDDATA'",[medicineId]);
        return found.rows[0]??null;
      },{readOnly:true,isolation:'REPEATABLE READ'});
      if(!row)return reply.code(404).send({code:'MEDICINE_REFERENCE_NOT_FOUND'});
      reply.header('Cache-Control','no-store');
      try{return await lookupDgdaReference(code,row.brand_name);}
      catch{return reply.code(503).send({code:'DGDA_LOOKUP_UNAVAILABLE'});}
    });
  app.get('/api/shops/:shopId/pharmacy/medicines',
    {config:{rateLimit:{max:25,timeWindow:'1 minute'}}},async(request,reply)=>{
      const {shopId}=params.parse(request.params);
      const member=await shopActor(request,shopId);
      if(!member||member.role!=='OWNER')return reply.code(403).send({code:'FORBIDDEN',message:'শুধু দোকান মালিক Medicine reference lookup দেখতে পারবেন'});
      if(!activeSubscription(member))
        return reply.code(403).send({code:'SUBSCRIPTION_EXPIRED',message:'দোকানের সাবস্ক্রিপশন শেষ হয়েছে'});
      const {q,external}=query.parse(request.query);
      // Literal prefix: '%' and '_' in the query are NOT SQL wildcards.
      const prefix=q.toLocaleLowerCase('en').replace(/[\\%_]/g,char=>'\\'+char);
      const lookup=await scopedTx(shopId,async tx=>{
        const installed=await tx.query<{present:boolean}>(
          "SELECT to_regclass('public.medicine_reference_catalog') IS NOT NULL AS present");
        if(!installed.rows[0]?.present)return {ready:false as const,medicines:[] as MedicineRow[]};
        const matches=await tx.query<MedicineRow>(
          "SELECT id,source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,"+
          "pack_size,mrp_minor::text AS mrp_minor,source_verified,updated_at "+
          "FROM public.medicine_reference_catalog "+
          "WHERE lower(brand_name) LIKE $1 || '%' ESCAPE '\\' "+
          "OR lower(COALESCE(generic_name,'')) LIKE $1 || '%' ESCAPE '\\' "+
          "ORDER BY brand_name,id LIMIT 25",
          [prefix]);
        const catalogHasData=matches.rows.length>0||(await tx.query<{present:boolean}>("SELECT EXISTS(SELECT 1 FROM public.medicine_reference_catalog) AS present")).rows[0]?.present===true;
        const evidenceCaptureAvailable=await shopMedicineEvidenceAvailable(tx);
        const shopEvidence=evidenceCaptureAvailable?await searchShopMedicineEvidence(tx,shopId,prefix):[];
        return {ready:true as const,medicines:matches.rows,catalogHasData,evidenceCaptureAvailable,shopEvidence};
      },{readOnly:true,isolation:'REPEATABLE READ'});
      if(!lookup.ready)return reply.code(503).send({
        code:'HMS_MEDICINE_CATALOG_NOT_READY',
        message:'HMS Medicine Master-এর অনুমোদিত import এখনো সম্পন্ন হয়নি',
        medicines:[],externalCandidates:[],saleAllowed:false
      });
      const {externalCandidates,fallbackStatus}=await resolveMedicineFallback({
        localCount:lookup.medicines.length+lookup.shopEvidence.length,requested:external==='1',
        allowed:medexFallbackEnabled(),query:q,fetchCandidates:fetchMedexCandidates
      });
      return {
        medicines:lookup.medicines.map(m=>({
          id:m.id,source:m.source,sourceKey:m.source_key,
          brandName:m.brand_name,genericName:m.generic_name,
          strength:m.strength,dosageForm:m.dosage_form,
          manufacturer:m.manufacturer,packSize:m.pack_size,
          mrpMinor:m.mrp_minor,sourceVerified:m.source_verified,referenceUpdatedAt:m.updated_at.toISOString()
        })),
        externalCandidates,
        shopEvidence:lookup.shopEvidence,
        evidenceCaptureAvailable:lookup.evidenceCaptureAvailable,
        catalogHasData:lookup.catalogHasData,
        fallbackStatus,
        // Reference data is not a license to dispense or sell.
        saleAllowed:false
      };
    });
}
