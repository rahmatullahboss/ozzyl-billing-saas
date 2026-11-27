import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {z,ZodError} from 'zod';
import {shopActor,cookieName,sessionTokenHash,type ShopActor} from './auth.js';
import {createHash} from 'node:crypto';
import {scopedTx} from './db.js';
import {readG16WarrantyReplacementPreflightTx,G16WarrantyPreflightError} from './commerce/exchange-g16-warranty-preflight.js';
import {G16ExchangeFinancePreviewError} from './commerce/exchange-g16-financial-quote.js';
import {registerWarrantyExchangeRoutes} from './warranty-exchange-routes.js';
import {
  warrantyId,warrantyPolicyInput,warrantyClaimInput,warrantyStatusInput,
  warrantySearchInput,warrantyClaimFilter,mayTransitionWarrantyClaim,
  type WarrantyClaimStatus
} from './warranty-contract.js';

const shopParams=z.object({shopId:warrantyId});
const productParams=shopParams.extend({productId:warrantyId});
const claimParams=shopParams.extend({claimId:warrantyId});

class WarrantyError extends Error{
  constructor(readonly statusCode:number,readonly code:string,message:string){
    super(message);
  }
}
function fail(status:number,code:string,message:string):never{
  throw new WarrantyError(status,code,message);
}
async function ownerFromRequest(request:FastifyRequest,shopId:string):Promise<ShopActor>{
  const actor=await shopActor(request,shopId);
  if(!actor)fail(403,'FORBIDDEN','এই দোকানে প্রবেশের অনুমতি নেই');
  if(actor.role!=='OWNER')fail(403,'OWNER_REQUIRED','ওয়ারেন্টি ব্যবস্থাপনায় মালিকের অনুমতি প্রয়োজন');
  return actor;
}
async function recheckWrite(tx:PoolClient,actor:ShopActor):Promise<void>{
  const result=await tx.query(
    'SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at '+
    'FROM memberships m JOIN shops s ON s.id=m.shop_id '+
    'WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE',
    [actor.shopId,actor.id]);
  const m=result.rows[0];
  if(!m||!m.active||m.invite_revoked_at||m.role!=='OWNER')
    fail(403,'OWNER_REQUIRED','ওয়ারেন্টির অনুমতি পরিবর্তিত হয়েছে');
  if(m.subscription_disabled_at||
    (m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now()))
    fail(403,'SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশনের মেয়াদ শেষ হয়েছে');
}
async function audit(tx:PoolClient,actor:ShopActor,action:string,targetId:string,detail:object){
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [actor.shopId,actor.id,action,targetId,JSON.stringify(detail)]
  );
}
async function activeWarehouse(tx:PoolClient,shop:string){
 const present=(await tx.query<{present:boolean}>("SELECT to_regclass('public.g16_shop_authority') IS NOT NULL AS present")).rows[0]?.present;
 return !!present&&(await tx.query<{active:boolean}>("SELECT EXISTS(SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE') AS active",[shop])).rows[0]?.active===true;
}
const claimKey=z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);
// Existing append-only audit links the legacy OPEN event to the request key.
 // No protected ACTIVE command key is asserted by the ordinary app writer.
const LEGACY_OPEN='WARRANTY_LEGACY_OPEN';
async function readLegacyOpen(tx:PoolClient,actor:ShopActor,key:string){
 const q=await tx.query<{id:string;eventId:string;serialUnitId:string|null;currentStatus:string;recordedAt:string;digest:string}>(`
 SELECT c.id,e.id AS "eventId",to_jsonb(c)->>'serial_unit_id' AS "serialUnitId",c.status AS "currentStatus",e.recorded_at AS "recordedAt",a.detail->>'requestHash' AS digest
 FROM audit_events a JOIN warranty_claims c ON c.shop_id=a.shop_id AND c.id::text=a.target_id::text
 JOIN warranty_claim_events e ON e.shop_id=c.shop_id AND e.claim_id=c.id AND e.id::text=a.detail->>'eventId'
 WHERE a.shop_id=$1 AND a.user_id=$2 AND a.action='WARRANTY_LEGACY_OPEN_COMMITTED'
 AND a.detail->>'commandKey'=$3 AND c.created_by=$2 AND e.actor_user_id=$2 AND e.status='OPEN' AND e.note=c.complaint`,[actor.shopId,actor.id,key]);
 if(q.rows.length>1)fail(409,'WARRANTY_OPEN_RECEIPT_PROOF_REQUIRED','Ambiguous original opening receipt');
 return q.rows[0]??null;
}
async function beginLegacyOpen(tx:PoolClient,actor:ShopActor,request:FastifyRequest,body:object){
 const k=claimKey.safeParse(request.headers['idempotency-key']);
 if(!k.success)fail(422,'IDEMPOTENCY_REQUIRED','Claim requires a durable request key');
 const key=k.data,digest=createHash('sha256').update(JSON.stringify({actor:actor.id,body})).digest('hex');
 await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[actor.shopId,LEGACY_OPEN,key,digest]);
 const prior=(await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[actor.shopId,LEGACY_OPEN,key])).rows[0];
 if(prior?.request_hash!==digest)fail(409,'IDEMPOTENCY_MISMATCH','Claim request changed');
 const proof=await readLegacyOpen(tx,actor,key);
 if(proof&&(proof.digest!==digest||(prior.response_json&&prior.response_json.id!==proof.id)))fail(409,'WARRANTY_OPEN_RECEIPT_PROOF_REQUIRED','Original opening receipt mismatch');
 if(!proof&&prior?.response_json)fail(409,'WARRANTY_OPEN_RECEIPT_PROOF_REQUIRED','Original opening proof missing');
 const replay=proof?{id:proof.id,status:'OPEN',serialUnitId:proof.serialUnitId,eventId:proof.eventId,replayed:true}:null;
 return {key,digest,replay};
}
async function finishLegacyOpen(tx:PoolClient,actor:ShopActor,cmd:Awaited<ReturnType<typeof beginLegacyOpen>>,id:string,eventId:string,serialUnitId:string|null){
 const result={id,status:'OPEN',serialUnitId,eventId};
 await audit(tx,actor,'WARRANTY_LEGACY_OPEN_COMMITTED',id,{commandKey:cmd.key,requestHash:cmd.digest,eventId});
 await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',[actor.shopId,LEGACY_OPEN,cmd.key,JSON.stringify(result)]);
 return {...result,replayed:false};
}
async function legacyStatusReceipt(tx:PoolClient,actor:ShopActor,claimId:string,key:string){
 const proof=await tx.query<{eventId:string;status:WarrantyClaimStatus;recordedAt:string;currentStatus:WarrantyClaimStatus;digest:string}>(`
 SELECT e.id AS "eventId",e.status,e.recorded_at AS "recordedAt",c.status AS "currentStatus",a.detail->>'requestHash' AS digest
 FROM audit_events a JOIN warranty_claims c ON c.shop_id=a.shop_id AND c.id::text=a.target_id::text
 JOIN warranty_claim_events e ON e.shop_id=c.shop_id AND e.claim_id=c.id AND e.id::text=a.detail->>'eventId'
 WHERE a.shop_id=$1 AND a.user_id=$2 AND c.id=$3 AND a.action='WARRANTY_CLAIM_UPDATED'
 AND a.detail->>'commandKey'=$4 AND e.actor_user_id=$2 AND e.status=a.detail->>'to' AND e.note=a.detail->>'note'`,[actor.shopId,actor.id,claimId,key]);
 if(proof.rows.length>1)fail(409,'WARRANTY_STATUS_RECEIPT_PROOF_REQUIRED','Ambiguous original service receipt');
 return proof.rows[0]??null;
}
async function openExactClaim(tx:PoolClient,actor:ShopActor,request:FastifyRequest,unitId:string,complaint:string,coverageId:string|null){
 const ready=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_open_exact_warranty_claim(uuid,uuid,uuid,text,text,uuid,text)') IS NOT NULL AS ready")).rows[0]?.ready;
 if(!ready)fail(409,'G16_WARRANTY_OPEN_NOT_READY','Exact warranty claim authority is not certified');
 const token=request.cookies[cookieName],key=claimKey.safeParse(request.headers['idempotency-key']);
 if(!token||!key.success)fail(422,'IDEMPOTENCY_REQUIRED','Physical claim requires a durable request key');
 const shop=actor.shopId,action='G16_WARRANTY_OPEN',digest=createHash('sha256').update(JSON.stringify({actor:actor.id,unitId,complaint,coverageId})).digest('hex');
 await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shop,action,key.data,digest]);
 const prior=(await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shop,action,key.data])).rows[0];
 if(prior?.request_hash!==digest)fail(409,'IDEMPOTENCY_MISMATCH','Claim request changed');
 const proof=await tx.query<{id:string;eventId:string}>(`SELECT c.id,e.id AS "eventId" FROM warranty_claim_events e JOIN warranty_claims c ON c.shop_id=e.shop_id AND c.id=e.claim_id
   WHERE e.shop_id=$1 AND e.status='OPEN' AND e.command_key=$2 AND e.actor_user_id=$3
   AND c.created_by=$3 AND c.serial_unit_id=$4 AND c.complaint=$5 AND e.note=$5
   AND c.coverage_id IS NOT DISTINCT FROM $6::uuid`,[shop,key.data,actor.id,unitId,complaint.trim(),coverageId]);
 if(proof.rows[0]){
  if(prior?.response_json&&prior.response_json.id!==proof.rows[0].id)fail(409,'G16_WARRANTY_OPEN_RECEIPT_PROOF_REQUIRED','Committed claim receipt proof does not match');
  const recovered={id:proof.rows[0].id,status:'OPEN',serialUnitId:unitId,eventId:proof.rows[0].eventId};
  await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',[shop,action,key.data,JSON.stringify(recovered)]);
  return {...recovered,replayed:true};
 }
 if(prior?.response_json)fail(409,'G16_WARRANTY_OPEN_RECEIPT_PROOF_REQUIRED','Committed claim receipt proof is unavailable');
 try{
  const q=await tx.query<{id:string}>('SELECT public.g16_open_exact_warranty_claim($1,$2,$3,$4,$5,$6,$7) AS id',[shop,unitId,actor.id,sessionTokenHash(token),complaint,coverageId,key.data]);
  const event=await tx.query<{id:string}>("SELECT id FROM warranty_claim_events WHERE shop_id=$1 AND claim_id=$2 AND status='OPEN' AND actor_user_id=$3 AND command_key=$4",[shop,q.rows[0].id,actor.id,key.data]);
   if(event.rows.length!==1)fail(409,'G16_WARRANTY_OPEN_RECEIPT_PROOF_REQUIRED','Original opening event is required');
   const result={id:q.rows[0].id,status:'OPEN',serialUnitId:unitId,eventId:event.rows[0].id};
  await audit(tx,actor,'WARRANTY_SERIAL_CLAIM_OPENED',result.id,{serialUnitId:unitId,coverageId});
  await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',[shop,action,key.data,JSON.stringify(result)]);
  return {...result,replayed:false};
 }catch(e){const x=e as {code?:string;message?:string};
  if(x.code==='42501')fail(403,'G16_WARRANTY_OPEN_DENIED','Exact warranty claim authorization failed');
  if(x.code==='23514')fail(x.message==='G16_WARRANTY_SERIAL_NOT_DELIVERED'?404:409,x.message?.startsWith('G16_')?x.message:'G16_WARRANTY_OPEN_CONFLICT','Exact warranty entitlement failed');
  throw e;
 }
}
async function guarded(reply:FastifyReply,run:()=>Promise<unknown>){
  try{return await run();}
  catch(error){
    if(error instanceof G16WarrantyPreflightError||error instanceof G16ExchangeFinancePreviewError)
      return reply.code(error.statusCode).send({code:error.code,message:error.message});
    if(error instanceof WarrantyError)
      return reply.code(error.statusCode).send({code:error.code,message:error.message});
    if(error instanceof Error&&'statusCode' in error&&'code' in error&&
       typeof error.statusCode==='number'&&typeof error.code==='string'&&
       error.code.startsWith('G16_'))
      return reply.code(error.statusCode).send({code:error.code,message:error.message});
    if(error instanceof ZodError)
      return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফর্মের তথ্য সঠিক নয়'});
    if(error&&typeof error==='object'&&'code' in error&&error.code==='23505')
      return reply.code(409).send({code:'WARRANTY_CLAIM_ALREADY_OPEN',message:'এই পণ্যের জন্য ইতিমধ্যে একটি খোলা ক্লেইম আছে'});
    throw error;
  }
}
const number=(value:unknown)=>String(value).padStart(6,'0');
const iso=(value:unknown):string|null=>value==null?null:new Date(String(value)).toISOString();

export async function registerWarrantyRoutes(app:FastifyInstance):Promise<void>{
  registerWarrantyExchangeRoutes(app,{ownerFromRequest,recheckWrite,guarded,fail,audit});
  // Owner-only: customer PII and all historical invoices must never leak to cashiers.
  app.get('/api/shops/:shopId/warranty/policies',(request,reply)=>guarded(reply,async()=>{
    const {shopId}=shopParams.parse(request.params);
    await ownerFromRequest(request,shopId);
    const {search}=warrantySearchInput.parse(request.query);
    return scopedTx(shopId,async tx=>{
      const result=await tx.query(
        'SELECT p.id,p.name,p.sku,p.active,w.duration_months,w.provider,w.terms '+
        'FROM catalog_products p LEFT JOIN warranty_product_policies w '+
        'ON w.shop_id=p.shop_id AND w.product_id=p.id '+
        "WHERE p.shop_id=$1 AND ($2::text='' OR p.name ILIKE '%'||$2||'%' "+
        "OR COALESCE(p.sku,'') ILIKE '%'||$2||'%') "+
        'ORDER BY p.active DESC,lower(p.name),p.id LIMIT 100',[shopId,search]);
      return {policies:result.rows.map(r=>({
        productId:r.id,productName:r.name,sku:r.sku??null,active:r.active,
        durationMonths:Number(r.duration_months??0),provider:r.provider??'SHOP',terms:r.terms??''
      }))};
    },{readOnly:true});
  }));

  app.put('/api/shops/:shopId/warranty/policies/:productId',
    {config:{rateLimit:{max:30,timeWindow:'1 minute'}}},
    (request,reply)=>guarded(reply,async()=>{
      const {shopId,productId}=productParams.parse(request.params);
      const actor=await ownerFromRequest(request,shopId);
      const body=warrantyPolicyInput.parse(request.body);
      return scopedTx(shopId,async tx=>{
        await recheckWrite(tx,actor);
        const product=await tx.query(
          'SELECT id,active,name FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR SHARE',
          [shopId,productId]);
        if(!product.rowCount)fail(404,'PRODUCT_NOT_FOUND','পণ্যটি পাওয়া যায়নি');
        if(body.durationMonths>0&&!product.rows[0].active)
          fail(409,'PRODUCT_ARCHIVED','আর্কাইভ করা পণ্যে নতুন ওয়ারেন্টি চালু করা যাবে না');
        const previous=await tx.query(
          'SELECT duration_months,provider,terms FROM warranty_product_policies WHERE shop_id=$1 AND product_id=$2 FOR UPDATE',
          [shopId,productId]);
        await tx.query(
          'INSERT INTO warranty_product_policies(shop_id,product_id,duration_months,provider,terms,updated_by) '+
          'VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(shop_id,product_id) DO UPDATE SET '+
          'duration_months=EXCLUDED.duration_months,provider=EXCLUDED.provider,terms=EXCLUDED.terms,'+
          'updated_by=EXCLUDED.updated_by,updated_at=clock_timestamp()',
          [shopId,productId,body.durationMonths,body.provider,body.terms,actor.id]);
        await audit(tx,actor,'WARRANTY_POLICY_CHANGED',productId,{
          before:previous.rows[0]??null,after:body
        });
        return {ok:true,productId,...body};
      });
    })
  );

  app.get('/api/shops/:shopId/warranty/coverages',(request,reply)=>guarded(reply,async()=>{
    const {shopId}=shopParams.parse(request.params);
    await ownerFromRequest(request,shopId);
    const {search}=warrantySearchInput.parse(request.query);
    return scopedTx(shopId,async tx=>{
      const r=await tx.query(
        'SELECT w.id,w.invoice_id,w.product_name,w.quantity,w.duration_months,w.provider,w.terms,'+
        'w.started_at,w.expires_at,i.invoice_no,i.customer_name,i.customer_phone,i.status '+
        'FROM warranty_coverages w JOIN invoices i ON i.shop_id=w.shop_id AND i.id=w.invoice_id '+
        "WHERE w.shop_id=$1 AND ($2::text='' OR w.product_name ILIKE '%'||$2||'%' "+
        "OR COALESCE(i.customer_name,'') ILIKE '%'||$2||'%' "+
        "OR COALESCE(i.customer_phone,'') ILIKE '%'||$2||'%' "+
        "OR i.invoice_no::text=$2 OR lpad(i.invoice_no::text,6,'0')=$2) "+
        'ORDER BY w.recorded_at DESC,w.id LIMIT 100',
        [shopId,search]);
      return {coverages:r.rows.map(row=>({
        id:row.id,invoiceId:row.invoice_id,invoiceNumber:number(row.invoice_no),
        productName:row.product_name,customerName:row.customer_name,
        customerPhone:row.customer_phone,invoiceStatus:row.status,
        quantity:String(row.quantity),provider:row.provider,durationMonths:Number(row.duration_months),
        terms:row.terms,startedAt:iso(row.started_at),expiresAt:iso(row.expires_at)
      }))};
    },{readOnly:true});
  }));

  app.get('/api/shops/:shopId/warranty/claims',(request,reply)=>guarded(reply,async()=>{
    const {shopId}=shopParams.parse(request.params);
    await ownerFromRequest(request,shopId);
    const {status}=warrantyClaimFilter.parse(request.query);
    return scopedTx(shopId,async tx=>{
      const serialEnabled=(await tx.query<{ready:boolean}>("SELECT to_regclass('public.electronics_serial_warranties') IS NOT NULL AS ready")).rows[0]?.ready===true;
      const repairReady=serialEnabled&&(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean)') IS NOT NULL AS ready")).rows[0]?.ready;
      const r=await tx.query(
        serialEnabled?
          `SELECT c.id,c.coverage_id,c.serial_number,c.complaint,c.status,c.created_at,c.updated_at,
            COALESCE(w.product_name,p.name) AS product_name,(c.serial_unit_id IS NOT NULL) AS serial_replacement_required,
            i.id AS invoice_id,COALESCE(c.serial_invoice_line_id,w.invoice_line_id) AS invoice_line_id,i.invoice_no,i.customer_name,i.customer_phone
            ${repairReady?`,(c.serial_unit_id IS NOT NULL AND EXISTS(SELECT 1 FROM g16_shop_authority a WHERE a.shop_id=c.shop_id AND a.mode='ACTIVE')) AS physical_repair_required,
            (SELECT e.service_location_id FROM warranty_claim_events e WHERE e.shop_id=c.shop_id AND e.claim_id=c.id AND e.physical_action='RECEIVE') AS physical_receipt_location_id`:''}
           FROM warranty_claims c LEFT JOIN warranty_coverages w
             ON w.shop_id=c.shop_id AND w.id=c.coverage_id
           LEFT JOIN electronics_serial_units u ON u.shop_id=c.shop_id AND u.id=c.serial_unit_id
           LEFT JOIN catalog_products p ON p.shop_id=u.shop_id AND p.id=u.product_id
           LEFT JOIN invoice_lines il ON il.shop_id=c.shop_id AND il.id=c.serial_invoice_line_id
           JOIN invoices i ON i.shop_id=c.shop_id AND i.id=COALESCE(w.invoice_id,il.invoice_id)
           WHERE c.shop_id=$1 AND ($2::text IS NULL OR c.status=$2)
           ORDER BY c.updated_at DESC,c.id DESC LIMIT 100`:
          'SELECT c.id,c.coverage_id,c.serial_number,c.complaint,c.status,c.created_at,c.updated_at,'+
          'w.product_name,i.id AS invoice_id,w.invoice_line_id,i.invoice_no,i.customer_name,i.customer_phone '+
          'FROM warranty_claims c JOIN warranty_coverages w ON w.shop_id=c.shop_id AND w.id=c.coverage_id '+
          'JOIN invoices i ON i.shop_id=w.shop_id AND i.id=w.invoice_id '+
          'WHERE c.shop_id=$1 AND ($2::text IS NULL OR c.status=$2) '+
          'ORDER BY c.updated_at DESC,c.id DESC LIMIT 100',
        [shopId,status??null]);
      return {claims:r.rows.map(row=>({
        id:row.id,coverageId:row.coverage_id,invoiceId:row.invoice_id,invoiceLineId:row.invoice_line_id,invoiceNumber:number(row.invoice_no),
        productName:row.product_name,customerName:row.customer_name,customerPhone:row.customer_phone,
        serialNumber:row.serial_number,complaint:row.complaint,status:row.status,
        createdAt:iso(row.created_at),updatedAt:iso(row.updated_at),
        serialReplacementRequired:row.serial_replacement_required===true,
        ...(repairReady?{physicalRepairRequired:row.physical_repair_required===true,physicalReceiptLocationId:row.physical_receipt_location_id??null}:{})
      }))};
    },{readOnly:true});
  }));

  // Owner-only advisory replacement preview; never a financial or stock writer.
  app.get('/api/shops/:shopId/warranty/claims/:claimId/replacement-preflight',
    (request,reply)=>guarded(reply,async()=>{
      const {shopId,claimId}=claimParams.parse(request.params);
      const actor=await ownerFromRequest(request,shopId);
      const query=z.strictObject({
        replacementSerialNumber:z.string().trim().min(4).max(120),
        sourceLocationId:warrantyId,
        coveragePolicy:z.enum(['NEW_SALE_TERMS','REMAINING_ORIGINAL_TERMS']),
        customerAgreedSubstituteOrUpgrade:z.enum(['true']).optional()
      }).parse(request.query);
      reply.header('cache-control','private, no-store');
      const token=request.cookies[cookieName];
      return scopedTx(shopId,async tx=>{
        await recheckWrite(tx,actor);
        // Do not reveal replacement-location diagnostics for a claim held
        // by another tenant, even to an authenticated foreign shop owner.
        const owned=await tx.query<{id:string}>(
          'SELECT id FROM warranty_claims WHERE shop_id=$1 AND id=$2',[shopId,claimId]);
        if(owned.rowCount!==1)
          fail(404,'G16_WARRANTY_CLAIM_NOT_FOUND','Warranty claim not found in this shop');
        return readG16WarrantyReplacementPreflightTx(tx,actor,token?sessionTokenHash(token):null,{
          claimId,replacementSerialNumber:query.replacementSerialNumber,
          sourceLocationId:query.sourceLocationId,coveragePolicy:query.coveragePolicy,
          ...(query.customerAgreedSubstituteOrUpgrade?{customerAgreedSubstituteOrUpgrade:true as const}:{})
        });
      });
    }));

  app.get('/api/shops/:shopId/warranty/claims/:claimId/events',
    (request,reply)=>guarded(reply,async()=>{
      const {shopId,claimId}=claimParams.parse(request.params);
      await ownerFromRequest(request,shopId);
      return scopedTx(shopId,async tx=>{
        const exists=await tx.query('SELECT id FROM warranty_claims WHERE shop_id=$1 AND id=$2',[shopId,claimId]);
        if(!exists.rowCount)fail(404,'CLAIM_NOT_FOUND','ক্লেইম পাওয়া যায়নি');
        const ready=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean)') IS NOT NULL AS ready")).rows[0]?.ready;
        const r=await tx.query(
          'SELECT id,status,note,recorded_at'+(ready?',physical_action,service_location_id':'')+
           ",to_jsonb(warranty_claim_events)->>'original_warranty_return_id' AS original_return_id"+
           ",to_jsonb(warranty_claim_events)->>'replacement_warranty_invoice_id' AS replacement_invoice_id"+
           ",to_jsonb(warranty_claim_events)->>'replacement_warranty_serial_unit_id' AS replacement_serial_unit_id"+
           ' FROM warranty_claim_events '+
          'WHERE shop_id=$1 AND claim_id=$2 ORDER BY recorded_at,id',[shopId,claimId]);
        return {events:r.rows.map(row=>({
          id:row.id,status:row.status,note:row.note,recordedAt:iso(row.recorded_at),
           originalReturnId:row.original_return_id??null,
           replacementInvoiceId:row.replacement_invoice_id??null,
           replacementSerialUnitId:row.replacement_serial_unit_id??null,
           ...(ready?{physicalAction:row.physical_action,serviceLocationId:row.service_location_id}:{})
        }))};
      },{readOnly:true});
    })
  );

  // Independent brand/showroom warranty service: no fabricated legacy
  // coverage is required, but a physically delivered unit AND original
  // immutable per-unit warranty must exist. This uses the same claim ledger.
  app.post('/api/shops/:shopId/warranty/serial-claims',
    {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},
    (request,reply)=>guarded(reply,async()=>{
      const {shopId}=shopParams.parse(request.params);
      const actor=await ownerFromRequest(request,shopId);
      if(!commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env))
        fail(404,'FEATURE_DISABLED','Serial warranty is not active');
      const body=z.strictObject({
        serialUnitId:warrantyId,
        complaint:z.string().trim().min(5).max(800)
      }).parse(request.body);
      const result=await scopedTx(shopId,async tx=>{
        await recheckWrite(tx,actor);
        if(await activeWarehouse(tx,shopId)){
          return openExactClaim(tx,actor,request,body.serialUnitId,body.complaint,null);
        }
        const cmd=await beginLegacyOpen(tx,actor,request,{kind:'serial',...body});
        if(cmd.replay)return cmd.replay;
        // Match the ordinary return/exchange lock hierarchy: original invoice,
        // then exact delivered unit, then claim. Revalidate after acquiring locks.
        const source=await tx.query<{invoice_id:string;invoice_line_id:string}>(`SELECT l.invoice_id,u.invoice_line_id FROM electronics_serial_units u
          JOIN invoice_lines l ON l.shop_id=u.shop_id AND l.id=u.invoice_line_id
          WHERE u.shop_id=$1 AND u.id=$2 AND u.state='DELIVERED'`,[shopId,body.serialUnitId]);
        if(!source.rows[0])fail(404,'SERIAL_NOT_DELIVERED','Serial unit is not currently delivered');
        await tx.query('SELECT id FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,source.rows[0].invoice_id]);
        const r=await tx.query<{
          id:string;serial_number:string;invoice_line_id:string;
          started_at:string|null;brand_expires_at:string|null;shop_expires_at:string|null;
          invoice_status:string;
        }>(`SELECT u.id,u.serial_number,u.invoice_line_id,w.started_at,
           w.brand_expires_at,w.shop_expires_at,i.status AS invoice_status
          FROM electronics_serial_units u JOIN electronics_serial_warranties w
           ON w.shop_id=u.shop_id AND w.unit_id=u.id AND w.invoice_line_id=u.invoice_line_id
          JOIN invoice_lines il ON il.shop_id=u.shop_id AND il.id=u.invoice_line_id
          JOIN invoices i ON i.shop_id=il.shop_id AND i.id=il.invoice_id
          WHERE u.shop_id=$1 AND u.id=$2 AND u.state='DELIVERED' AND u.invoice_line_id=$3
          FOR UPDATE OF u`,[shopId,body.serialUnitId,source.rows[0].invoice_line_id]);
        const unit=r.rows[0];
        if(!unit)fail(404,'SERIAL_NOT_DELIVERED','Serial unit is not currently delivered');
        if(unit.invoice_status!=='POSTED')
          fail(409,'INVOICE_CLOSED','The original invoice is no longer active');
        const now=Date.now();
        if(!unit.started_at||new Date(unit.started_at).getTime()>now||
          ![unit.brand_expires_at,unit.shop_expires_at].some(date=>
            date&&new Date(date).getTime()>now))
          fail(409,'SERIAL_WARRANTY_EXPIRED','Brand and showroom warranties have expired');
        const inserted=await tx.query<{id:string;status:string}>(`
          INSERT INTO warranty_claims(shop_id,coverage_id,serial_unit_id,serial_invoice_line_id,serial_number,
            complaint,created_by)
          VALUES($1,NULL,$2,$3,$4,$5,$6) RETURNING id,status`,
          [shopId,body.serialUnitId,unit.invoice_line_id,unit.serial_number,body.complaint,actor.id]);
        const event=await tx.query<{id:string}>(`INSERT INTO warranty_claim_events
          (shop_id,claim_id,status,note,actor_user_id)
          VALUES($1,$2,'OPEN',$3,$4) RETURNING id`,
          [shopId,inserted.rows[0].id,body.complaint,actor.id]);
        await audit(tx,actor,'WARRANTY_SERIAL_CLAIM_OPENED',inserted.rows[0].id,
          {serialUnitId:body.serialUnitId,invoiceLineId:unit.invoice_line_id});
        return finishLegacyOpen(tx,actor,cmd,inserted.rows[0].id,event.rows[0].id,body.serialUnitId);
      });
      return reply.code(result.replayed?200:201).send(result);
    })
  );

  app.post('/api/shops/:shopId/warranty/claims',
    {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},
    (request,reply)=>guarded(reply,async()=>{
      const {shopId}=shopParams.parse(request.params);
      const actor=await ownerFromRequest(request,shopId);
      const body=warrantyClaimInput.parse(request.body);
      const serial=body.serialNumber?.trim().toUpperCase()||null;
      const response=await scopedTx(shopId,async tx=>{
        await recheckWrite(tx,actor);
        const active=await activeWarehouse(tx,shopId);
        const cmd=await beginLegacyOpen(tx,actor,request,{kind:'coverage',coverageId:body.coverageId,serial,complaint:body.complaint});
        if(cmd.replay)return cmd.replay;
        // Recover an already committed coverage-based exact claim before any
        // mutable eligibility checks. The existing protected command receipt
        // and original actor/coverage/serial/complaint are the authority.
        if(active&&(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_open_exact_warranty_claim(uuid,uuid,uuid,text,text,uuid,text)') IS NOT NULL AS ready")).rows[0]?.ready){
          const prior=await tx.query<{unitId:string}>(`SELECT c.serial_unit_id AS "unitId" FROM warranty_claim_events e
            JOIN warranty_claims c ON c.shop_id=e.shop_id AND c.id=e.claim_id
            WHERE e.shop_id=$1 AND e.command_key=$2 AND e.status='OPEN' AND e.actor_user_id=$3
              AND c.created_by=$3 AND c.coverage_id=$4 AND upper(btrim(c.serial_number))=$5
              AND c.complaint=$6 AND e.note=$6 AND c.serial_unit_id IS NOT NULL`,
            [shopId,cmd.key,actor.id,body.coverageId,serial,body.complaint]);
          if(prior.rows.length===1)return openExactClaim(tx,actor,request,prior.rows[0].unitId,body.complaint,body.coverageId);
        }
        const coverage=await tx.query(
          'SELECT w.id,w.invoice_id,w.invoice_line_id,w.product_id,w.started_at,w.expires_at,'+
          'i.status AS invoice_status FROM warranty_coverages w '+
          'JOIN invoices i ON i.shop_id=w.shop_id AND i.id=w.invoice_id '+
          'WHERE w.shop_id=$1 AND w.id=$2 FOR UPDATE OF i',
          [shopId,body.coverageId]);
        const c=coverage.rows[0];
        if(!c)fail(404,'COVERAGE_NOT_FOUND','ওয়ারেন্টি রেকর্ড পাওয়া যায়নি');
        if(c.invoice_status!=='POSTED')
          fail(409,'INVOICE_CLOSED','বিল বাতিল বা রিফান্ড হয়েছে');
        if(!c.started_at)fail(409,'HANDOVER_PENDING','পণ্য হস্তান্তরের পরে ওয়ারেন্টি শুরু হবে');
        if(new Date(c.started_at).getTime()>Date.now()||
          new Date(c.expires_at).getTime()<=Date.now())
          fail(409,'WARRANTY_EXPIRED','ওয়ারেন্টির মেয়াদ শেষ অথবা এখনো শুরু হয়নি');
        // Any refunded invoice needs explicit owner review before new service
        // entitlement. Neither refunded cash nor stock is automatically reissued.
        const refunded=await tx.query(
          'SELECT 1 FROM refund_records WHERE shop_id=$1 AND invoice_id=$2 LIMIT 1',
          [shopId,c.invoice_id]);
        if(refunded.rowCount)
          fail(409,'REFUND_REVIEW_REQUIRED','এই বিলে রিফান্ড আছে; ম্যানুয়াল পর্যালোচনা প্রয়োজন');
        // A returned portion cannot be misrepresented as unreturned warranty
        // entitlement. Partial return needs per-unit adjudication in a later phase.
        const returned=await tx.query(
          'SELECT 1 FROM invoice_order_return_lines WHERE shop_id=$1 AND invoice_line_id=$2 '+
          'UNION ALL SELECT 1 FROM invoice_order_partial_return_lines '+
          'WHERE shop_id=$1 AND invoice_line_id=$2 LIMIT 1',
          [shopId,c.invoice_line_id]);
        if(returned.rowCount)fail(409,'RETURN_REVIEW_REQUIRED','এই লাইনে রিটার্ন আছে; ম্যানুয়াল পর্যালোচনা প্রয়োজন');
        let serialUnitId:string|null=null;
        const serialSchema=(await tx.query<{ready:boolean}>("SELECT to_regclass('public.electronics_serial_warranties') IS NOT NULL AS ready")).rows[0]?.ready;
        const witnessed=serialSchema&&!!(await tx.query('SELECT 1 FROM electronics_serial_warranties WHERE shop_id=$1 AND invoice_line_id=$2 LIMIT 1',[shopId,c.invoice_line_id])).rowCount;
        if(witnessed&&!commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env))
          fail(409,'SERIAL_HISTORICAL_CUSTODY_FEATURE_REQUIRED','Historical serialized warranty requires exact serial claim authority');
        if(commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env)){
          const policy=await tx.query<{serial_tracking_enabled:boolean}>(
            'SELECT serial_tracking_enabled FROM electronics_product_profiles WHERE shop_id=$1 AND product_id=$2',
            [shopId,c.product_id]);
          if(witnessed||policy.rows[0]?.serial_tracking_enabled){
            if(!serial)fail(422,'SERIAL_REQUIRED','Tracked electronics claims require the original sold serial');
            const source=await tx.query<{id:string;started_at:string|null;
              brand_expires_at:string|null;shop_expires_at:string|null}>(
              `SELECT u.id,w.started_at,w.brand_expires_at,w.shop_expires_at
               FROM electronics_serial_units u
               JOIN electronics_serial_warranties w ON w.shop_id=u.shop_id
                 AND w.unit_id=u.id AND w.invoice_line_id=$3
               WHERE u.shop_id=$1 AND u.serial_key=$2 AND u.invoice_line_id=$3
                 AND u.product_id=$4 AND u.state='DELIVERED' FOR UPDATE OF u`,
              [shopId,serial,c.invoice_line_id,c.product_id]);
            const s=source.rows[0];
            if(!s)fail(409,'SERIAL_NOT_SOLD_ON_INVOICE',
              'Claim serial must match a delivered physical unit on this invoice');
            const now=Date.now();
            if(!s.started_at||new Date(s.started_at).getTime()>now||
              ![s.brand_expires_at,s.shop_expires_at].some(expiry=>
                expiry&&new Date(expiry).getTime()>now))
              fail(409,'SERIAL_WARRANTY_EXPIRED','No active per-unit serial warranty');
            serialUnitId=s.id;
          }
        }
        if(serialUnitId&&active)return openExactClaim(tx,actor,request,serialUnitId,body.complaint,c.id);
        const serialFeature=commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env);
        const r=await tx.query(
          serialFeature?
            'INSERT INTO warranty_claims(shop_id,coverage_id,serial_number,complaint,created_by,serial_unit_id,serial_invoice_line_id) '+
            'VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,status':
            'INSERT INTO warranty_claims(shop_id,coverage_id,serial_number,complaint,created_by) '+
            'VALUES($1,$2,$3,$4,$5) RETURNING id,status',
          serialFeature?
            [shopId,body.coverageId,serial,body.complaint,actor.id,serialUnitId,serialUnitId?c.invoice_line_id:null]:
            [shopId,body.coverageId,serial,body.complaint,actor.id]);
        const event=await tx.query<{id:string}>(
          'INSERT INTO warranty_claim_events(shop_id,claim_id,status,note,actor_user_id) '+
          "VALUES($1,$2,'OPEN',$3,$4) RETURNING id",[shopId,r.rows[0].id,body.complaint,actor.id]);
        await audit(tx,actor,'WARRANTY_CLAIM_OPENED',r.rows[0].id,{
          coverageId:body.coverageId,serialNumber:serial,serialUnitId
        });
        return finishLegacyOpen(tx,actor,cmd,r.rows[0].id,event.rows[0].id,serialUnitId);
      });
      return reply.code('replayed' in response&&response.replayed?200:201).send(response);
    })
  );

  // Recover a lost opening response by original actor and immutable event, never generic cache.
  app.get('/api/shops/:shopId/warranty/claim-opening-receipt',(request,reply)=>guarded(reply,async()=>{
    const {shopId}=shopParams.parse(request.params),actor=await ownerFromRequest(request,shopId);
    reply.header('cache-control','private, no-store');
    const key=claimKey.parse(request.headers['idempotency-key']);
    return scopedTx(shopId,async tx=>{
      const ready=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_open_exact_warranty_claim(uuid,uuid,uuid,text,text,uuid,text)') IS NOT NULL AS ready")).rows[0]?.ready;
      const legacy=await readLegacyOpen(tx,actor,key);
      if(legacy){const {digest,...receipt}=legacy;return {committed:true,...receipt};}
      if(!ready)return {committed:false};
      const r=await tx.query(`SELECT c.id,e.id AS "eventId",c.serial_unit_id AS "serialUnitId",
        c.status AS "currentStatus",e.recorded_at AS "recordedAt"
        FROM warranty_claim_events e JOIN warranty_claims c ON c.shop_id=e.shop_id AND c.id=e.claim_id
        WHERE e.shop_id=$1 AND e.command_key=$2 AND e.status='OPEN' AND e.actor_user_id=$3
        AND c.created_by=$3 AND c.serial_unit_id IS NOT NULL`,[shopId,key,actor.id]);
      return r.rows.length===1?{committed:true,...r.rows[0]}:{committed:false};
    },{readOnly:true});
  }));

  app.get('/api/shops/:shopId/warranty/claims/:claimId/receipt',(request,reply)=>guarded(reply,async()=>{
    const {shopId,claimId}=claimParams.parse(request.params),actor=await ownerFromRequest(request,shopId);
    reply.header('cache-control','private, no-store');
    const key=claimKey.parse(request.headers['idempotency-key']);
    return scopedTx(shopId,async tx=>{
      const legacy=await legacyStatusReceipt(tx,actor,claimId,key);
      if(legacy){const {digest,...receipt}=legacy;return {committed:true,id:claimId,...receipt,stockChanged:false,moneyChanged:false};}
      const ready=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean,text)') IS NOT NULL AS ready")).rows[0]?.ready;
      if(!ready)return {committed:false};
      const r=await tx.query(`SELECT e.id AS "eventId",e.status,e.recorded_at AS "recordedAt",c.status AS "currentStatus"
        FROM warranty_claim_events e JOIN warranty_claims c ON c.shop_id=e.shop_id AND c.id=e.claim_id
        WHERE e.shop_id=$1 AND e.claim_id=$2 AND e.command_key=$3 AND e.actor_user_id=$4`,[shopId,claimId,key,actor.id]);
      return r.rows[0]?{committed:true,id:claimId,...r.rows[0],stockChanged:false,moneyChanged:false}:{committed:false};
    },{readOnly:true});
  }));

  app.post('/api/shops/:shopId/warranty/claims/:claimId/status',
    {config:{rateLimit:{max:30,timeWindow:'1 minute'}}},
    (request,reply)=>guarded(reply,async()=>{
      const {shopId,claimId}=claimParams.parse(request.params);
      const actor=await ownerFromRequest(request,shopId);
      const body=warrantyStatusInput.parse(request.body);
      return scopedTx(shopId,async tx=>{
        await recheckWrite(tx,actor);
        const schema=(await tx.query<{serial:boolean;ready:boolean}>(`SELECT
          EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.warranty_claims') AND attname='serial_unit_id' AND NOT attisdropped) AS serial,
          to_regprocedure('public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean,text)') IS NOT NULL AS ready`)).rows[0];
        const active=schema?.serial&&await activeWarehouse(tx,shopId)&&(await tx.query<{tracked:boolean}>("SELECT EXISTS(SELECT 1 FROM warranty_claims WHERE shop_id=$1 AND id=$2 AND serial_unit_id IS NOT NULL) AS tracked",[shopId,claimId])).rows[0]?.tracked;
        if(active){
          if(!schema.ready)fail(409,'G16_WARRANTY_REPAIR_NOT_READY','Physical serial repair custody is not certified');
          const token=request.cookies[cookieName],key=request.headers['idempotency-key'];
          if(!token||typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))fail(422,'IDEMPOTENCY_REQUIRED','Physical repair requires a durable request key');
          const action='G16_WARRANTY_REPAIR_'+claimId,digest=createHash('sha256').update(JSON.stringify({actor:actor.id,body})).digest('hex');
          await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shopId,action,key,digest]);
          const prior=(await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shopId,action,key])).rows[0];
          if(prior?.request_hash!==digest)fail(409,'IDEMPOTENCY_MISMATCH','Repair request changed');
          const proof=await tx.query<{id:string}>(`SELECT e.id FROM warranty_claim_events e JOIN warranty_claims c ON c.shop_id=e.shop_id AND c.id=e.claim_id
            WHERE e.shop_id=$1 AND e.claim_id=$2 AND e.command_key=$3 AND e.actor_user_id=$4 AND e.status=$5 AND e.note=$6
            AND e.service_location_id IS NOT DISTINCT FROM $7::uuid AND
            (($7::uuid IS NULL AND e.physical_action IS NULL) OR ($7::uuid IS NOT NULL AND e.physical_action IS NOT NULL AND upper(btrim(c.serial_number))=upper(btrim($8::text))))`,
            [shopId,claimId,key,actor.id,body.status,body.note,body.physicalEvidence?.locationId??null,body.physicalEvidence?.serialNumber??null]);
          if(proof.rows[0]){
            if(prior?.response_json&&prior.response_json.eventId!==proof.rows[0].id)fail(409,'G16_WARRANTY_RECEIPT_PROOF_REQUIRED','Committed repair receipt proof does not match');
            const recovered={ok:true,id:claimId,status:body.status,eventId:proof.rows[0].id,stockChanged:false,moneyChanged:false};
            await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',[shopId,action,key,JSON.stringify(recovered)]);
            return {...recovered,replayed:true};
          }
          if(prior?.response_json)fail(409,'G16_WARRANTY_RECEIPT_PROOF_REQUIRED','Committed repair receipt proof is unavailable');
          try{
            const e=await tx.query<{eventId:string}>('SELECT public.g16_apply_warranty_repair($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS "eventId"',
              [shopId,claimId,actor.id,sessionTokenHash(token),body.status,body.note,body.physicalEvidence?.serialNumber??null,body.physicalEvidence?.locationId??null,body.physicalEvidence?.confirmed??false,key]);
            const result={ok:true,id:claimId,status:body.status,eventId:e.rows[0].eventId,stockChanged:false,moneyChanged:false};
            await audit(tx,actor,'WARRANTY_SERIAL_PHYSICAL_SERVICE',claimId,{...result,physicalEvidence:body.physicalEvidence});
            await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',[shopId,action,key,JSON.stringify(result)]);
            return {...result,replayed:false};
          }catch(e){const x=e as {code?:string;message?:string};if(x.code==='42501'||x.code==='23514'||x.code==='23505')fail(x.code==='42501'?403:409,x.message?.startsWith('G16_')?x.message:'G16_WARRANTY_REPAIR_CONFLICT','Physical warranty custody verification failed');throw e;}
        }
        if(body.physicalEvidence)fail(409,'G16_WARRANTY_REPAIR_NOT_ACTIVE','Physical repair evidence is not enabled for this claim');
        const k=claimKey.safeParse(request.headers['idempotency-key']);
        if(!k.success)fail(422,'IDEMPOTENCY_REQUIRED','Warranty service requires a durable request key');
        const key=k.data,action='WARRANTY_LEGACY_STATUS_'+claimId,digest=createHash('sha256').update(JSON.stringify({actor:actor.id,body})).digest('hex');
        await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shopId,action,key,digest]);
        const prior=(await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shopId,action,key])).rows[0];
        if(prior?.request_hash!==digest)fail(409,'IDEMPOTENCY_MISMATCH','Warranty service request changed');
        const receipt=await legacyStatusReceipt(tx,actor,claimId,key);
        if(receipt){
          if(receipt.digest!==digest||receipt.status!==body.status||(prior.response_json&&prior.response_json.eventId!==receipt.eventId))fail(409,'WARRANTY_STATUS_RECEIPT_PROOF_REQUIRED','Original service receipt mismatch');
          return {ok:true,id:claimId,status:receipt.status,eventId:receipt.eventId,stockChanged:false,moneyChanged:false,replayed:true};
        }
        if(prior?.response_json)fail(409,'WARRANTY_STATUS_RECEIPT_PROOF_REQUIRED','Original service proof missing');
        const c=await tx.query(
          'SELECT status'+(schema?.serial?',serial_unit_id':'')+' FROM warranty_claims WHERE shop_id=$1 AND id=$2 FOR UPDATE',
          [shopId,claimId]);
        if(!c.rowCount)fail(404,'CLAIM_NOT_FOUND','ক্লেইম পাওয়া যায়নি');
        const old=c.rows[0].status as WarrantyClaimStatus;
        if(c.rows[0].serial_unit_id&&old==='REPLACEMENT_APPROVED'&&body.status==='RESOLVED')
          fail(409,'WARRANTY_REPLACEMENT_POST_REQUIRED','Exact original serial replacement must be handed over through the governed exchange writer');
        if(!mayTransitionWarrantyClaim(old,body.status))
          fail(409,'INVALID_CLAIM_TRANSITION','ক্লেইমের এই স্ট্যাটাস পরিবর্তন অনুমোদিত নয়');
        await tx.query(
          'UPDATE warranty_claims SET status=$3,updated_at=clock_timestamp() WHERE shop_id=$1 AND id=$2',
          [shopId,claimId,body.status]);
        const event=await tx.query<{id:string}>(
          'INSERT INTO warranty_claim_events(shop_id,claim_id,status,note,actor_user_id) '+
          'VALUES($1,$2,$3,$4,$5) RETURNING id',[shopId,claimId,body.status,body.note,actor.id]);
        const result={ok:true,id:claimId,status:body.status,eventId:event.rows[0].id,stockChanged:false,moneyChanged:false};
        await audit(tx,actor,'WARRANTY_CLAIM_UPDATED',claimId,{
          from:old,to:body.status,note:body.note,commandKey:key,requestHash:digest,eventId:result.eventId
        });
        await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',[shopId,action,key,JSON.stringify(result)]);
        // No stock, refund, new invoice or customer payment is created here.
        return {...result,replayed:false};
      });
    })
  );
}
