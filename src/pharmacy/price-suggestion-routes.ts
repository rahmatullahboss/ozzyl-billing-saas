/** Owner-selected medicine-reference binding and GRN price suggestions.
 * Never authorizes dispensing, changes shop price, batches, or global MRP.
 */
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {createHash} from 'node:crypto';
import {actorFromRequest,shopActor,activeSubscription} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';

const uuid=z.string().uuid();
const params=z.strictObject({shopId:uuid});
const refIdentity=z.strictObject({
  brandName:z.string().min(1).max(160),strength:z.string().min(1).max(120),
  dosageForm:z.string().min(1).max(120),manufacturer:z.string().min(1).max(160),
  packSize:z.string().min(1).max(160).nullable()
});
const base=z.strictObject({productId:uuid,expectedBindingEventId:uuid.nullable(),evidenceReference:z.string().trim().min(8).max(200),expectedProductName:z.string().min(1).max(200),confirmed:z.literal(true)});
const linkInput=base.extend({
  action:z.literal('LINK'),referenceId:uuid,referencePriceBaseUnits:z.string().regex(/^[1-9][0-9]{0,9}$/),
  expectedReference:refIdentity
});
const unlinkInput=base.extend({action:z.literal('UNLINK')});
const actionInput=z.discriminatedUnion('action',[linkInput,unlinkInput]);
const suggestionQuery=z.strictObject({productId:uuid.optional()});
const fail=(status:number,code:string):never=>{throw new HttpError(status,code,code);};
async function owner(request:FastifyRequest,shopId:string){
  if(process.env.NODE_ENV==='production'&&process.env.ENABLE_MUS04_PHARMACY!=='true')fail(404,'PHARMACY_NOT_ACTIVATED');
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED');
  const actor=await shopActor(request,shopId);
  if(!actor)throw new HttpError(403,'PHARMACY_OWNER_REQUIRED','PHARMACY_OWNER_REQUIRED');
  if(actor.role!=='OWNER')fail(403,'PHARMACY_OWNER_REQUIRED');
  if(!activeSubscription(actor))fail(403,'SUBSCRIPTION_EXPIRED');
  return actor;
}
async function checkOwner(tx:{query:(query:string,values?:unknown[])=>Promise<{rows:any[];rowCount:number|null}>},shopId:string,actorId:string,lock=true){
  const r=await tx.query(`SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at
  FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 ${lock?'FOR SHARE OF m,s':''}`,[shopId,actorId]);
  const m=r.rows[0];
  if(!m||m.role!=='OWNER'||m.active!==true||m.invite_revoked_at)fail(403,'PHARMACY_OWNER_REVOKED');
  if(m.subscription_disabled_at||m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now())fail(403,'SUBSCRIPTION_EXPIRED');
}
function requestKey(request:FastifyRequest){
  const value=request.headers['idempotency-key'];
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(value))fail(422,'PHARMACY_REFERENCE_IDEMPOTENCY_REQUIRED');
  return value as string;
}
export function registerPharmacyPriceSuggestions(app:FastifyInstance){
  app.get('/api/shops/:shopId/pharmacy/reference-links',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async request=>{
    const {shopId}=params.parse(request.params),actor=await owner(request,shopId);
    const q=z.strictObject({productId:uuid}).parse(request.query);
    return scopedTx(shopId,async tx=>{
      await checkOwner(tx,shopId,actor.id,false);
      const product=await tx.query<{id:string;name:string}>(`SELECT p.id,p.name FROM catalog_products p
        JOIN pharmacy_product_controls c ON c.shop_id=p.shop_id AND c.product_id=p.id
        WHERE p.shop_id=$1 AND p.id=$2`,[shopId,q.productId]);
      if(product.rowCount!==1)fail(404,'PHARMACY_PRODUCT_UNAVAILABLE');
      const current=await tx.query<{
        binding_event_id:string;action:string;reference_id:string|null;reference_price_base_units:string|null;
        evidence_reference:string;source:string|null;source_key:string|null;brand_name:string|null;
        strength:string|null;dosage_form:string|null;manufacturer:string|null;pack_size:string|null;mrp_minor:string|null
      }>(`SELECT c.binding_event_id,c.action,c.reference_id,c.reference_price_base_units::text,c.evidence_reference,
        r.source,r.source_key,r.brand_name,r.strength,r.dosage_form,r.manufacturer,r.pack_size,r.mrp_minor::text
        FROM pharmacy_reference_current_links c LEFT JOIN medicine_reference_catalog r ON r.id=c.reference_id
        WHERE c.shop_id=$1 AND c.product_id=$2`,[shopId,q.productId]);
      const link=current.rows[0];
      return {productId:q.productId,productName:product.rows[0].name,
        bindingEventId:link?.binding_event_id??null,bound:link?.action==='LINK',
        reference:link?.action==='LINK'?{id:link.reference_id,source:link.source,sourceKey:link.source_key,
          brandName:link.brand_name,strength:link.strength,dosageForm:link.dosage_form,
          manufacturer:link.manufacturer,packSize:link.pack_size,referenceMrpMinor:link.mrp_minor,
          priceBaseUnits:link.reference_price_base_units,evidenceReference:link.evidence_reference}:null,
        saleAllowed:false};
    },{readOnly:true,isolation:'REPEATABLE READ'});
  });
  app.post('/api/shops/:shopId/pharmacy/reference-links',{config:{rateLimit:{max:15,timeWindow:'1 minute'}}},async request=>{
    const {shopId}=params.parse(request.params),actor=await owner(request,shopId),input=actionInput.parse(request.body),key=requestKey(request);
    const digest=createHash('sha256').update(JSON.stringify(input)).digest('hex');
    return scopedTx(shopId,async tx=>{
      await checkOwner(tx,shopId,actor.id);
      const p=await tx.query<{id:string;name:string}>(`SELECT p.id,p.name FROM catalog_products p
       JOIN pharmacy_product_controls c ON c.shop_id=p.shop_id AND c.product_id=p.id
       WHERE p.shop_id=$1 AND p.id=$2 AND p.active AND p.track_stock AND p.unit_code='PCS'
       FOR UPDATE OF p`,[shopId,input.productId]);
      if(p.rowCount!==1||p.rows[0].name!==input.expectedProductName)fail(409,'PHARMACY_PRODUCT_IDENTITY_CHANGED');
      const prior=await tx.query<{id:string;request_sha256:string;action:string;reference_id:string|null;reference_price_base_units:string|null}>(`
        SELECT id,request_sha256,action,reference_id,reference_price_base_units::text FROM pharmacy_reference_binding_events
        WHERE shop_id=$1 AND product_id=$2 AND event_key=$3`,[shopId,input.productId,key]);
      if(prior.rowCount){
        if(prior.rows[0].request_sha256!==digest)fail(409,'PHARMACY_REFERENCE_IDEMPOTENCY_CONFLICT');
        return {eventId:prior.rows[0].id,replayed:true,action:prior.rows[0].action,referenceOnly:true};
      }
      const latest=await tx.query<{id:string;action:string;reference_id:string|null}>(`
       SELECT id,action,reference_id FROM pharmacy_reference_binding_events
       WHERE shop_id=$1 AND product_id=$2 ORDER BY recorded_at DESC,id DESC LIMIT 1`,[shopId,input.productId]);
      if((latest.rows[0]?.id??null)!==input.expectedBindingEventId)fail(409,'PHARMACY_REFERENCE_LINK_STALE');
      if(input.action==='LINK'){
        const r=await tx.query<{id:string;brand_name:string;strength:string;dosage_form:string;manufacturer:string;pack_size:string|null}>(`
         SELECT id,brand_name,strength,dosage_form,manufacturer,pack_size FROM medicine_reference_catalog WHERE id=$1`,[input.referenceId]);
        const ref=r.rows[0],expected=input.expectedReference;
        if(!ref||ref.brand_name!==expected.brandName||ref.strength!==expected.strength||
         ref.dosage_form!==expected.dosageForm||ref.manufacturer!==expected.manufacturer||
         ref.pack_size!==expected.packSize)fail(409,'PHARMACY_REFERENCE_IDENTITY_CHANGED');
        if(BigInt(input.referencePriceBaseUnits)>1000000000n)fail(422,'PHARMACY_REFERENCE_PRICE_BASIS_INVALID');
        if(latest.rows[0]?.action==='LINK'&&latest.rows[0]?.reference_id===input.referenceId)
          fail(409,'PHARMACY_REFERENCE_ALREADY_LINKED');
      }else if(!latest.rows[0]||latest.rows[0].action!=='LINK')fail(409,'PHARMACY_REFERENCE_NOT_LINKED');
      const r=await tx.query<{id:string}>(`INSERT INTO pharmacy_reference_binding_events(
        shop_id,product_id,reference_id,action,reference_price_base_units,actor_user_id,evidence_reference,event_key,request_sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [shopId,input.productId,input.action==='LINK'?input.referenceId:null,input.action,
        input.action==='LINK'?input.referencePriceBaseUnits:null,actor.id,input.evidenceReference,key,digest]);
      return {eventId:r.rows[0].id,replayed:false,action:input.action,referenceOnly:true};
    });
  });
  app.get('/api/shops/:shopId/pharmacy/price-suggestions',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async request=>{
    const {shopId}=params.parse(request.params),actor=await owner(request,shopId),q=suggestionQuery.parse(request.query);
    return scopedTx(shopId,async tx=>{
      await checkOwner(tx,shopId,actor.id,false);
      // Only immutable original GRNs and explicitly owner-bound references.
      // A manufacturer label or textual pack size is never converted to pieces.
      const items=await tx.query<{
        product_id:string;product_name:string;batch_id:string;batch_number:string;expires_on:string;
        printed_mrp_minor:string|null;printed_mrp_base_units:string|null;
        reference_id:string;source:string;source_key:string;brand_name:string;
        reference_mrp_minor:string|null;reference_price_base_units:string;binding_event_id:string
      }>(`SELECT p.id AS product_id,p.name AS product_name,b.id AS batch_id,b.batch_number,b.expires_on::text,
        b.printed_mrp_minor::text,b.printed_mrp_base_units::text,c.reference_id,r.source,r.source_key,r.brand_name,
        r.mrp_minor::text AS reference_mrp_minor,c.reference_price_base_units::text,c.binding_event_id
        FROM pharmacy_reference_current_links c
        JOIN catalog_products p ON p.shop_id=c.shop_id AND p.id=c.product_id
        JOIN pharmacy_product_controls ctrl ON ctrl.shop_id=p.shop_id AND ctrl.product_id=p.id
        JOIN medicine_reference_catalog r ON r.id=c.reference_id
        JOIN pharmacy_batches b ON b.shop_id=p.shop_id AND b.product_id=p.id
        WHERE c.shop_id=$1 AND c.action='LINK' AND p.active AND ctrl.enabled
          AND ($2::uuid IS NULL OR p.id=$2) AND b.purchase_receipt_line_id IS NOT NULL
          AND b.expires_on>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
          AND NOT b.recalled AND b.saleable_pieces>0
        ORDER BY b.created_at DESC,b.id LIMIT 201`,[shopId,q.productId??null]);
      return {truncated:items.rows.length>200,saleAllowed:false,publicationAuthorized:false,
        suggestions:items.rows.slice(0,200).map(row=>{
          const comparable=row.printed_mrp_minor!==null&&row.printed_mrp_base_units===row.reference_price_base_units&&
            row.reference_mrp_minor!==null;
          return {productId:row.product_id,productName:row.product_name,batchId:row.batch_id,batchNumber:row.batch_number,
           expiresOn:row.expires_on,referenceId:row.reference_id,source:row.source,sourceKey:row.source_key,
           brandName:row.brand_name,referencePriceBaseUnits:row.reference_price_base_units,
           referenceMrpMinor:row.reference_mrp_minor,printedMrpMinor:row.printed_mrp_minor,
           printedMrpBaseUnits:row.printed_mrp_base_units,bindingEventId:row.binding_event_id,
           status:row.printed_mrp_minor===null?'UNKNOWN_BATCH_PRICE':
            row.reference_mrp_minor===null?'UNKNOWN_REFERENCE_PRICE':
            !comparable?'PACK_BASIS_REVIEW':
            row.printed_mrp_minor!==row.reference_mrp_minor?'PRICE_DIFFERENCE_REVIEW':'SAME_PRICE',
           // Even an exact pack-basis match is an observation, not evidence that
           // global reference MRP is wrong, regulatory verified or publishable.
           proposedReferenceMrpMinor:comparable&&row.printed_mrp_minor!==row.reference_mrp_minor?row.printed_mrp_minor:null};
        })};
    },{readOnly:true,isolation:'REPEATABLE READ'});
  });
}
