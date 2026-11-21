/** POS-ELEC-05: owner-only serial lookup and opt-in product profiles.
 * All physical serial mutations belong to the existing canonical GRN, invoice,
 * handover and return transactions, never an independent stock writer.
 */
import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
import {requireShopCommerceCapability} from './commerce-shop-capability-authority.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {z,ZodError} from 'zod';
import {shopActor,activeSubscription,cookieName,sessionTokenHash,type ShopActor} from './auth.js';
import {g16RuntimeEnabled,prepareG16ImmediateFinanceSourceTx} from './branch/g16-immediate-sale.js';
import {scopedTx} from './db.js';
import {electronicsUuid,electronicsProfileInput,electronicsSerialSearch} from './electronics-serial-contract.js';
import {serialNumberInput} from './electronics-serial-domain.js';

const params=z.object({shopId:electronicsUuid});
const productParams=params.extend({productId:electronicsUuid});
const unitParams=params.extend({unitId:electronicsUuid});
const ready=()=>commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env);
class SerialApiError extends Error{
 constructor(readonly statusCode:number,readonly code:string,message:string){super(message);}
}
const fail=(statusCode:number,code:string,message=code):never=>{throw new SerialApiError(statusCode,code,message);};
async function actorFor(request:FastifyRequest,shopId:string,write=false):Promise<ShopActor>{
 const a=await shopActor(request,shopId);
 if(!a||a.role!=='OWNER')throw new SerialApiError(403,'OWNER_REQUIRED','Owner authorization required');
 if(write&&!activeSubscription(a))fail(403,'SUBSCRIPTION_EXPIRED');
 return a;
}
async function recheckOwner(tx:PoolClient,actor:ShopActor){
 const r=await tx.query(
   `SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,
     s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id
     WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE`,[actor.shopId,actor.id]);
 const m=r.rows[0];
 if(!m||m.role!=='OWNER'||!m.active||m.invite_revoked_at)fail(403,'OWNER_REQUIRED');
 if(m.subscription_disabled_at||
  (m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now()))
  fail(403,'SUBSCRIPTION_EXPIRED');
}
async function schemaReady(shopId:string){
 return scopedTx(shopId,async tx=>{
  const r=await tx.query<{ready:boolean}>(
    `SELECT to_regclass('public.electronics_serial_units') IS NOT NULL
       AND to_regclass('public.electronics_product_profiles') IS NOT NULL AS ready`);
  return r.rows[0]?.ready??false;
 },{readOnly:true});
}
async function guard<T>(reply:{code:(status:number)=>{send:(body:unknown)=>unknown}},run:()=>Promise<T>){
 try{return await run();}
 catch(e){
  if(e instanceof SerialApiError)return reply.code(e.statusCode).send({code:e.code,message:e.message});
  if(e instanceof ZodError)return reply.code(422).send({code:'VALIDATION_ERROR',message:'Invalid serial data'});
  if((e as {code?:string}).code==='23505')return reply.code(409).send({code:'SERIAL_ALREADY_EXISTS'});
  throw e;
 }
}
export function registerElectronicsSerialRoutes(app:FastifyInstance){
 // Low-PII, tenant-bound exact-unit picker shared by Web and Capacitor.
 // AVAILABLE is visible to active cashiers; an allocated invoice requires owner.
 // Existing bill refund UI needs its original invoice-line IDs. Restrict
 // ordinary cashiers to invoices actually issued by them TODAY.
 app.get('/api/shops/:shopId/warranty/invoice-serial-lines',(req,reply)=>guard(reply,async()=>{
   reply.header('cache-control','private, no-store');
   const {shopId}=params.parse(req.params);
   const actor=await shopActor(req,shopId);
   if(!actor)throw new SerialApiError(403,'FORBIDDEN','Shop membership required');
   const q=z.strictObject({invoiceId:electronicsUuid}).parse(req.query);
   if(!ready())return {lines:[]};
   if(!await schemaReady(shopId))fail(503,'SERIAL_SCHEMA_NOT_READY');
   return scopedTx(shopId,async tx=>{
     const permitted=await tx.query(`SELECT 1 FROM invoices
       WHERE shop_id=$1 AND id=$2 AND
        ($3::text='OWNER' OR (cashier_user_id=$4 AND
          (created_at AT TIME ZONE 'Asia/Dhaka')::date=
          (now() AT TIME ZONE 'Asia/Dhaka')::date))`,
       [shopId,q.invoiceId,actor.role,actor.id]);
     if(!permitted.rowCount)fail(404,'INVOICE_NOT_FOUND');
     const r=await tx.query(`SELECT l.id AS "invoiceLineId",l.product_id AS "productId",
       l.description,l.quantity::text AS quantity,COUNT(u.id)::int AS "serialCount"
       FROM invoice_lines l JOIN electronics_product_profiles p
         ON p.shop_id=l.shop_id AND p.product_id=l.product_id AND p.serial_tracking_enabled=true
       LEFT JOIN electronics_serial_units u ON u.shop_id=l.shop_id
         AND u.invoice_line_id=l.id AND u.state='DELIVERED'
       WHERE l.shop_id=$1 AND l.invoice_id=$2
       GROUP BY l.id,l.product_id,l.description,l.quantity,l.line_no
       ORDER BY l.line_no LIMIT 50`,[shopId,q.invoiceId]);
     return {lines:r.rows};
   },{readOnly:true});
 }));
 app.get('/api/shops/:shopId/warranty/serial-options',(req,reply)=>guard(reply,async()=>{
   reply.header('cache-control','private, no-store');
   const {shopId}=params.parse(req.params);
   const actor=await shopActor(req,shopId);
   if(!actor)throw new SerialApiError(403,'FORBIDDEN','Shop membership required');
   const q=z.strictObject({
     productId:electronicsUuid,
     state:z.enum(['AVAILABLE','ALLOCATED','DELIVERED']).default('AVAILABLE'),
     invoiceLineId:electronicsUuid.optional(),
     sourceLocationId:electronicsUuid.optional(),
     serialNumber:serialNumberInput.optional()
   }).parse(req.query);
   if(q.state!=='AVAILABLE'&&actor.role!=='OWNER')fail(403,'OWNER_REQUIRED');
   if(q.state!=='AVAILABLE'&&!q.invoiceLineId)fail(422,'INVOICE_LINE_REQUIRED');
   if(!ready())return {tracked:false,units:[]};
   if(!await schemaReady(shopId))fail(503,'SERIAL_SCHEMA_NOT_READY');
   return scopedTx(shopId,async tx=>{
     const cfg=await tx.query<{serial_tracking_enabled:boolean}>(`
       SELECT serial_tracking_enabled FROM electronics_product_profiles
       WHERE shop_id=$1 AND product_id=$2`,[shopId,q.productId]);
     const tracking=cfg.rows[0]?.serial_tracking_enabled===true;
     if(!tracking)return {tracked:false,units:[]};
     let exactSource:string|null=null;
     if(g16RuntimeEnabled()&&q.state==='AVAILABLE'){
       const authority=await tx.query<{mode:string}>(
         'SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
       if(authority.rows[0]?.mode==='ACTIVE'){
         const guard=await tx.query<{ready:boolean}>(`SELECT
           to_regprocedure('public.g16_serial_unit_custody_guard()') IS NOT NULL AND
           to_regprocedure('public.g16_serial_verify_location_event()') IS NOT NULL AS ready`);
         if(!guard.rows[0]?.ready)fail(409,'G16_SERIAL_LOCATION_SCHEMA_PENDING');
         if(!q.sourceLocationId)fail(422,'G16_SERIAL_SOURCE_LOCATION_REQUIRED');
         const token=req.cookies[cookieName];
         const source=await prepareG16ImmediateFinanceSourceTx(tx,shopId,actor,
           token?sessionTokenHash(token):null,q.sourceLocationId);
         if(!source)fail(409,'G16_SERIAL_SOURCE_LOCATION_REQUIRED');
         exactSource=source!.sourceLocationId;
       }else if(q.sourceLocationId)fail(409,'G16_LOCATION_STOCK_NOT_ACTIVE');
     }else if(q.sourceLocationId)fail(409,'G16_SERIAL_LOCATION_NOT_SUPPORTED');
     const installed=await tx.query<{present:boolean;custody:boolean}>(`
        SELECT to_regclass('public.electronics_serial_pack_memberships') IS NOT NULL AS present,
          to_regprocedure('public.g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text)') IS NOT NULL AS custody`);
      const currentLocation=installed.rows[0]?.custody
        ? "u.custody_phase IN ('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=$5"
        : 'm.location_id=$5';
      const looseOnly=installed.rows[0]?.present===true&&q.state==='AVAILABLE'
        ? `AND NOT EXISTS(SELECT 1 FROM electronics_serial_pack_memberships m
             WHERE m.shop_id=u.shop_id AND m.unit_id=u.id AND m.box_id IS NOT NULL)`
        : '';
      // Exact scans must not be limited to the first 500 alphabetic options.
      // Use the same tenant/product/state/location predicates and serial key index.
      const serialParam=exactSource?6:5;
      const r=await tx.query<{id:string;serial_number:string}>(`
       SELECT u.id,u.serial_number FROM electronics_serial_units u
       WHERE u.shop_id=$1 AND u.product_id=$2 AND u.state=$3
         AND ($4::uuid IS NULL OR u.invoice_line_id=$4)
          ${looseOnly}
          ${exactSource?`AND EXISTS(SELECT 1 FROM electronics_serial_pack_memberships m
               WHERE m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id
                 AND m.receipt_line_id=u.receipt_line_id AND ${currentLocation} AND m.box_id IS NULL)`:''}
       ${q.serialNumber?`AND u.serial_key=upper(btrim($${serialParam}::text))`:''}
       ORDER BY u.serial_key,u.id LIMIT ${q.serialNumber?1:500}`,
       [shopId,q.productId,q.state,q.state!=='AVAILABLE'?q.invoiceLineId:null,
        ...(exactSource?[exactSource]:[]),...(q.serialNumber?[q.serialNumber]:[])]);
     return {tracked:true,units:r.rows.map(x=>({id:x.id,serialNumber:x.serial_number}))};
   },{readOnly:!g16RuntimeEnabled()});
 }));
 app.get('/api/shops/:shopId/warranty/serial-capability',(req,reply)=>guard(reply,async()=>{
   reply.header('cache-control','private, no-store');
   const {shopId}=params.parse(req.params);await actorFor(req,shopId);
   if(!ready()||!await schemaReady(shopId))return {enabled:false};
   // Read-only status: new serial admission is independently enforced under
   // the original canonical writer transaction with a locking authority read.
   // Do not show an opted-out shop as enabled solely due to a global flag.
   return scopedTx(shopId,async tx=>{
     const installed=await tx.query<{ready:boolean}>(`SELECT
       to_regclass('public.commerce_shop_capabilities') IS NOT NULL AS ready`);
     if(installed.rows[0]?.ready!==true)return {enabled:false};
     const row=await tx.query<{enabled:boolean}>(`SELECT enabled
       FROM commerce_shop_capabilities
       WHERE shop_id=$1 AND capability='SERIAL_TRACKING'`,[shopId]);
     return {enabled:row.rows[0]?.enabled===true};
   },{readOnly:true});
 }));
 app.get('/api/shops/:shopId/warranty/serial-profiles',(req,reply)=>guard(reply,async()=>{
   const {shopId}=params.parse(req.params);await actorFor(req,shopId);
   if(!ready()||!await schemaReady(shopId))fail(404,'FEATURE_DISABLED');
   const {search}=z.object({search:z.string().trim().max(120).default('')}).strict().parse(req.query);
   return scopedTx(shopId,async tx=>{
     const r=await tx.query(`SELECT p.id AS "productId",p.name AS "productName",p.sku,
       p.track_stock AS "trackStock",p.stock_on_hand::text AS "stockOnHand",
       p.reserved_pieces::text AS "reservedPieces",p.unit_code AS "unitCode",
       COALESCE(e.manufacturer,'') AS manufacturer,COALESCE(e.brand,'') AS brand,
       COALESCE(e.model,'') AS model,
       COALESCE(e.serial_tracking_enabled,false) AS "serialTrackingEnabled",
       COALESCE(e.brand_warranty_months,0) AS "brandWarrantyMonths",
       COALESCE(e.shop_warranty_months,0) AS "shopWarrantyMonths",
       COALESCE(e.brand_terms,'') AS "brandTerms",
       COALESCE(e.shop_terms,'') AS "shopTerms"
       FROM catalog_products p LEFT JOIN electronics_product_profiles e
         ON e.shop_id=p.shop_id AND e.product_id=p.id
       WHERE p.shop_id=$1 AND p.active
         AND ($2='' OR p.name ILIKE '%'||$2||'%' OR COALESCE(p.sku,'') ILIKE '%'||$2||'%'
           OR COALESCE(e.brand,'') ILIKE '%'||$2||'%'
           OR COALESCE(e.model,'') ILIKE '%'||$2||'%')
       ORDER BY p.name,p.id LIMIT 100`,[shopId,search]);
     return {profiles:r.rows};
   },{readOnly:true});
 }));
 app.put('/api/shops/:shopId/warranty/serial-profiles/:productId',
   {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},
   (req,reply)=>guard(reply,async()=>{
     const {shopId,productId}=productParams.parse(req.params);
     const actor=await actorFor(req,shopId,true);
     if(!ready()||!await schemaReady(shopId))fail(404,'FEATURE_DISABLED');
     const input=electronicsProfileInput.parse(req.body);
     return scopedTx(shopId,async tx=>{
       await recheckOwner(tx,actor);
       // Revocation blocks NEW serial tracking; disabling a previously
       // enabled profile remains possible for safe clean-up.
       if(input.serialTrackingEnabled)
         await requireShopCommerceCapability(tx,shopId,'SERIAL_TRACKING');
       const r=await tx.query<{
          id:string;track_stock:boolean;unit_code:string;stock_on_hand:string;reserved_pieces:string
       }>(`SELECT id,track_stock,unit_code,stock_on_hand::text,reserved_pieces::text
          FROM catalog_products WHERE shop_id=$1 AND id=$2 AND active FOR UPDATE`,
          [shopId,productId]);
       if(!r.rowCount)fail(404,'PRODUCT_NOT_FOUND');
       const p=r.rows[0];
       const old=await tx.query<{serial_tracking_enabled:boolean}>(`SELECT serial_tracking_enabled
         FROM electronics_product_profiles WHERE shop_id=$1 AND product_id=$2 FOR UPDATE`,
         [shopId,productId]);
       const previouslyEnabled=!!old.rows[0]?.serial_tracking_enabled;
       if(input.serialTrackingEnabled&&!previouslyEnabled){
         if(!p.track_stock||p.unit_code!=='PCS')fail(409,'SERIAL_REQUIRES_TRACKED_PIECES');
         if(p.stock_on_hand!=='0'||p.reserved_pieces!=='0')
           fail(409,'EXISTING_STOCK_REQUIRES_REAL_SERIAL_INTAKE',
             'Existing unsourced stock cannot receive invented serial numbers');
       }
       if(previouslyEnabled&&!input.serialTrackingEnabled){
         const active=await tx.query(`SELECT 1 FROM electronics_serial_units
            WHERE shop_id=$1 AND product_id=$2 AND state<>'SUPPLIER_RETURNED' LIMIT 1`,
            [shopId,productId]);
         if(active.rowCount)fail(409,'SERIAL_TRACKING_HAS_UNITS');
       }
       await tx.query(`INSERT INTO electronics_product_profiles
         (shop_id,product_id,manufacturer,brand,model,serial_tracking_enabled,
          brand_warranty_months,shop_warranty_months,brand_terms,shop_terms,updated_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT(shop_id,product_id) DO UPDATE SET
         manufacturer=EXCLUDED.manufacturer,brand=EXCLUDED.brand,model=EXCLUDED.model,
         serial_tracking_enabled=EXCLUDED.serial_tracking_enabled,
         brand_warranty_months=EXCLUDED.brand_warranty_months,
         shop_warranty_months=EXCLUDED.shop_warranty_months,
         brand_terms=EXCLUDED.brand_terms,shop_terms=EXCLUDED.shop_terms,
         updated_by=EXCLUDED.updated_by,updated_at=clock_timestamp()`,
         [shopId,productId,input.manufacturer,input.brand,input.model,
          input.serialTrackingEnabled,input.brandWarrantyMonths,input.shopWarrantyMonths,
          input.brandTerms,input.shopTerms,actor.id]);
       await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
          VALUES($1,$2,'ELECTRONICS_SERIAL_PROFILE_CHANGED',$3,$4::jsonb)`,
          [shopId,actor.id,productId,JSON.stringify({previouslyEnabled,...input})]);
       return {ok:true,productId,...input};
     });
   }));
 app.get('/api/shops/:shopId/warranty/serials',(req,reply)=>guard(reply,async()=>{
   const {shopId}=params.parse(req.params);await actorFor(req,shopId);
   if(!ready()||!await schemaReady(shopId))fail(404,'FEATURE_DISABLED');
   const {search,status}=electronicsSerialSearch.parse(req.query);
   return scopedTx(shopId,async tx=>{
     const r=await tx.query(`SELECT u.id,u.product_id AS "productId",p.name AS "productName",
       ep.manufacturer,ep.brand,ep.model,u.serial_number AS "serialNumber",u.state,
       u.invoice_line_id AS "invoiceLineId",u.handover_line_id AS "handoverLineId",
       u.receipt_line_id AS "receiptLineId",rl.receipt_id AS "receiptId",
       u.acquired_at AS "acquiredAt",i.invoice_no::text AS "invoiceNumber",
       w.brand_warranty_months AS "brandWarrantyMonths",
       w.shop_warranty_months AS "shopWarrantyMonths",w.started_at AS "startedAt",
       w.brand_expires_at AS "brandExpiresAt",w.shop_expires_at AS "shopExpiresAt"
       FROM electronics_serial_units u JOIN catalog_products p
         ON p.shop_id=u.shop_id AND p.id=u.product_id
       JOIN electronics_product_profiles ep ON ep.shop_id=u.shop_id AND ep.product_id=u.product_id
       JOIN purchase_receipt_lines rl ON rl.shop_id=u.shop_id AND rl.id=u.receipt_line_id
       LEFT JOIN invoice_lines il ON il.shop_id=u.shop_id AND il.id=u.invoice_line_id
       LEFT JOIN invoices i ON i.shop_id=il.shop_id AND i.id=il.invoice_id
       LEFT JOIN LATERAL(SELECT w.* FROM electronics_serial_warranties w
         WHERE w.shop_id=u.shop_id AND w.unit_id=u.id
         ORDER BY w.recorded_at DESC,w.id DESC LIMIT 1) w ON true
       WHERE u.shop_id=$1 AND ($2='ALL' OR u.state=$2)
         AND ($3='' OR u.serial_key LIKE '%'||upper($3)||'%'
           OR p.name ILIKE '%'||$3||'%' OR ep.brand ILIKE '%'||$3||'%'
           OR ep.model ILIKE '%'||$3||'%' OR ep.manufacturer ILIKE '%'||$3||'%'
           OR i.invoice_no::text=$3)
       ORDER BY u.changed_at DESC,u.id DESC LIMIT 150`,[shopId,status,search]);
     return {units:r.rows};
   },{readOnly:true});
 }));
 app.get('/api/shops/:shopId/warranty/serials/:unitId/history',(req,reply)=>guard(reply,async()=>{
   const {shopId,unitId}=unitParams.parse(req.params);await actorFor(req,shopId);
   if(!ready()||!await schemaReady(shopId))fail(404,'FEATURE_DISABLED');
   return scopedTx(shopId,async tx=>{
     const u=await tx.query('SELECT id,serial_number,state FROM electronics_serial_units WHERE shop_id=$1 AND id=$2',[shopId,unitId]);
     if(!u.rowCount)fail(404,'SERIAL_NOT_FOUND');
     const events=await tx.query(`SELECT event_type AS "eventType",invoice_line_id AS "invoiceLineId",
       handover_line_id AS "handoverLineId",note,recorded_at AS "recordedAt"
       FROM electronics_serial_events WHERE shop_id=$1 AND unit_id=$2
       ORDER BY recorded_at,id LIMIT 300`,[shopId,unitId]);
     const warranties=await tx.query(`SELECT invoice_line_id AS "invoiceLineId",brand,model,
       brand_warranty_months AS "brandWarrantyMonths",shop_warranty_months AS "shopWarrantyMonths",
       brand_terms AS "brandTerms",shop_terms AS "shopTerms",
       started_at AS "startedAt",brand_expires_at AS "brandExpiresAt",
       shop_expires_at AS "shopExpiresAt"
       FROM electronics_serial_warranties WHERE shop_id=$1 AND unit_id=$2
       ORDER BY recorded_at,id`,[shopId,unitId]);
     const claims=await tx.query(`SELECT id,status,complaint,created_at AS "createdAt"
       FROM warranty_claims WHERE shop_id=$1 AND serial_unit_id=$2 ORDER BY created_at,id`,[shopId,unitId]);
     return {unit:u.rows[0],events:events.rows,warranties:warranties.rows,claims:claims.rows};
   },{readOnly:true});
 }));
}
