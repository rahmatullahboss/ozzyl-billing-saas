import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {actorFromRequest,shopActor,activeSubscription,cookieName,sessionTokenHash,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {planBatchPriceQuote} from './batch-price-quote.js';
import {PharmacyAllocationError} from './fefo-allocation.js';

const uuid=z.string().uuid();
const params=z.strictObject({shopId:uuid});
const batchParams=params.extend({batchId:uuid});
const operatorParams=params.extend({operatorId:uuid});
const operatorRequestParams=params.extend({requestId:uuid});
const evidence=z.string().trim().min(8).max(200);
const holdBody=z.strictObject({
  kind:z.enum(['RECALL','EXPIRE_HOLD','QUARANTINE']),locationId:uuid.optional(),
  reason:z.string().trim().min(8).max(300),evidenceReference:evidence
});
const bulkHoldBody=z.strictObject({
  kind:z.enum(['RECALL','QUARANTINE','EXPIRE_HOLD']),
  reason:z.string().trim().min(8).max(300),evidenceReference:evidence,
  lots:z.array(z.strictObject({batchId:uuid,locationId:uuid})).min(1).max(25)
});
const disposeBody=z.strictObject({
  pieces:z.string().regex(/^[1-9][0-9]{0,9}$/),
  locationId:uuid.optional(),locationRevision:z.string().regex(/^(0|[1-9][0-9]{0,18})$/).optional(),
  reason:z.string().trim().min(8).max(300),evidenceReference:evidence
});
const relocateBody=z.strictObject({
 sourceLocationId:uuid,destinationLocationId:uuid,sourceRevision:z.string().regex(/^(0|[1-9][0-9]{0,18})$/),
 pieces:z.string().regex(/^[1-9][0-9]{0,9}$/),reason:z.string().trim().min(8).max(300),evidenceReference:evidence
});
const operatorBody=z.strictObject({credentialReference:z.string().trim().min(8).max(180)});
const manualContactBody=z.strictObject({
  invoiceId:uuid,
  contactMethod:z.enum(['PHONE','IN_PERSON','OTHER']),
  contactOutcome:z.enum(['REACHED_REPORTED','NO_ANSWER','INVALID_CONTACT','FOLLOW_UP_NEEDED']),
  evidenceReference:evidence
});

const fail=(status:number,code:string):never=>{throw new HttpError(status,code,code);};
function available(){
  if(process.env.NODE_ENV==='production'&&process.env.ENABLE_MUS04_PHARMACY!=='true')
    fail(404,'PHARMACY_NOT_ACTIVATED');
}
async function authorize(request:FastifyRequest,shop:string,owner=true):Promise<ShopActor>{
  available();
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED');
  const actor=await shopActor(request,shop);
  if(!actor||owner&&actor.role!=='OWNER')fail(403,'PHARMACY_OWNER_REQUIRED');
  if(!activeSubscription(actor!))fail(403,'SUBSCRIPTION_EXPIRED');
  return actor!;
}

function mutationKey(request:FastifyRequest):string{
  const key=request.headers['idempotency-key'];
  if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
    fail(422,'PHARMACY_IDEMPOTENCY_REQUIRED');
  return key as string;
}
async function assertOwnerTx(tx:PoolClient,shopId:string,userId:string,lockForWrite=true){
  const actor=await tx.query<{
    role:string;active:boolean;invite_revoked_at:Date|null;
    active_until:Date;subscription_mode:string;subscription_disabled_at:Date|null
  }>(
    'SELECT m.role,m.active,m.invite_revoked_at,s.active_until,'+
    's.subscription_mode,s.subscription_disabled_at FROM memberships m '+
    'JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 '+
    (lockForWrite?'FOR SHARE OF m,s':''),[shopId,userId]);
  const member=actor.rows[0];
  if(!member||member.role!=='OWNER'||!member.active||member.invite_revoked_at)
    fail(403,'PHARMACY_OWNER_REVOKED');
  if(member.subscription_disabled_at||
    member.subscription_mode!=='ONGOING'&&new Date(member.active_until).getTime()<=Date.now())
    fail(403,'SUBSCRIPTION_EXPIRED');
}
/** A read-only MRP quote is available to verified dispensing operators, never
 * a general cashier or a user whose membership has been revoked. */
async function assertPriceQuoteActorTx(tx:PoolClient,shopId:string,userId:string){
  const current=await tx.query<{role:string;active:boolean;invite_revoked_at:Date|null;active_until:Date;subscription_mode:string;subscription_disabled_at:Date|null}>(
    `SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at
       FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2`,[shopId,userId]);
  const member=current.rows[0];
  if(!member||!member.active||member.invite_revoked_at||!['OWNER','CASHIER'].includes(member.role))
    fail(403,'PHARMACY_OPERATOR_NOT_ACTIVE');
  if(member.subscription_disabled_at||member.subscription_mode!=='ONGOING'&&new Date(member.active_until).getTime()<=Date.now())
    fail(403,'SUBSCRIPTION_EXPIRED');
}
async function requireCustodyTable(tx:PoolClient,table:string){
  const exists=await tx.query<{ready:boolean}>('SELECT to_regclass($1) IS NOT NULL AS ready',
    ['public.'+table]);
  if(!exists.rows[0]?.ready)fail(503,'PHARMACY_CUSTODY_MIGRATION_NOT_INSTALLED');
}
async function requireCustodyFunction(tx:PoolClient,name:string,signature:string){
  const exists=await tx.query<{ready:boolean}>('SELECT to_regprocedure($1) IS NOT NULL AS ready',
    ['public.'+name+signature]);
  if(!exists.rows[0]?.ready)fail(503,'PHARMACY_CUSTODY_MIGRATION_NOT_INSTALLED');
}
async function claimMutation(tx:PoolClient,shopId:string,action:string,key:string,body:unknown){
  const digest=createHash('sha256').update(JSON.stringify(body)).digest('hex');
  await tx.query(
    'INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) '+
    'VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shopId,action,key,digest]);
  const previous=await tx.query<{request_hash:string;response_json:unknown}>(
    'SELECT request_hash,response_json FROM idempotency_keys '+
    'WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shopId,action,key]);
  if(previous.rows[0]?.request_hash!==digest)fail(409,'PHARMACY_IDEMPOTENCY_MISMATCH');
  return previous.rows[0].response_json??null;
}
function custodyDbError(error:unknown):never{
  const code=(error as {code?:string})?.code;
  if(code==='42501')fail(403,'PHARMACY_AUTHORIZATION_DENIED');
  if(code==='23514'||code==='23503'||code==='23505')
    fail(409,'PHARMACY_CUSTODY_PRECONDITION_FAILED');
  throw error;
}
async function finishMutation(tx:PoolClient,shopId:string,action:string,key:string,response:unknown){
  await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb '+
    'WHERE shop_id=$1 AND action=$2 AND idem_key=$3',
  [shopId,action,key,JSON.stringify(response)]);
}

/**
 * Pharmacy remains independently approved and production-disabled. Read-only
 * custody evidence is owner-scoped; NEW medicine lots must be posted through
 * the existing supplier GRN writer, never the legacy standalone stock-in.
 */
export async function registerPharmacyBatchRoutes(app:FastifyInstance){
  // Verified pharmacy operator preview: current source location, exact selling
  // unit and free original lots. Never a reservation or dispensing approval.
  app.get('/api/shops/:shopId/pharmacy/price-quote',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async request=>{
    const {shopId}=params.parse(request.params);
    const actor=await authorize(request,shopId,false);
    const q=z.strictObject({productId:uuid,locationId:uuid,sellingUnitId:uuid.optional(),
      quantity:z.string().regex(/^[1-9][0-9]{0,8}$/),requestedUnitPriceMinor:z.string().regex(/^(0|[1-9][0-9]{0,10})$/).refine(v=>BigInt(v)<=10000000000n).optional()}).parse(request.query);
    return scopedTx(shopId,async tx=>{
      await assertPriceQuoteActorTx(tx,shopId,actor.id);
      const ready=(await tx.query<{ready:boolean}>(`SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.pharmacy_batches'::regclass
        AND attname='printed_mrp_minor' AND NOT attisdropped) AND to_regclass('public.pharmacy_g16_batch_claims') IS NOT NULL AS ready`)).rows[0]?.ready;
      if(!ready)fail(503,'PHARMACY_BATCH_MRP_MIGRATION_REQUIRED');
      const source=(await tx.query<{factor:string;price:string;today:string}>(`SELECT COALESCE(u.base_units_per_unit,1)::text AS factor,
        COALESCE(u.retail_price_minor,p.unit_price_minor)::text AS price,
        (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date::text AS today
        FROM catalog_products p JOIN pharmacy_product_controls c ON c.shop_id=p.shop_id AND c.product_id=p.id
        JOIN g16_shop_authority a ON a.shop_id=p.shop_id AND a.mode='ACTIVE'
        JOIN inventory_locations l ON l.shop_id=p.shop_id AND l.id=$3 AND l.active AND l.kind='SALEABLE'
        JOIN branches br ON br.shop_id=l.shop_id AND br.id=l.branch_id AND br.active
        JOIN pharmacy_global_authority g ON g.singleton_id=1 AND g.approved
        LEFT JOIN product_selling_units u ON u.shop_id=p.shop_id AND u.product_id=p.id AND u.id=$4 AND u.active
        WHERE p.shop_id=$1 AND p.id=$2 AND p.active AND p.track_stock AND p.unit_code='PCS'
          AND c.enabled AND c.legal_class='OTC' AND c.regulatory_verified_at IS NOT NULL AND c.approved_at IS NOT NULL
          AND ($4::uuid IS NULL OR u.id IS NOT NULL)
          AND EXISTS(SELECT 1 FROM pharmacy_operator_approvals o JOIN pharmacy_operator_verification_requests v
            ON v.shop_id=o.shop_id AND v.operator_user_id=o.user_id WHERE o.shop_id=p.shop_id AND o.user_id=$5 AND o.active
            AND v.status='VERIFIED' AND v.verified_at IS NOT NULL AND v.verified_by<>v.operator_user_id AND v.verified_by<>v.requested_by
            AND NOT EXISTS(SELECT 1 FROM pharmacy_operator_verification_requests later WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
              AND (later.requested_at,later.id)>(v.requested_at,v.id)))`,[shopId,q.productId,q.locationId,q.sellingUnitId??null,actor.id])).rows[0];
      if(!source)fail(409,'PHARMACY_PRICE_QUOTE_SOURCE_UNAVAILABLE');
      const lots=await tx.query<{batchId:string;expiresOn:string;freeBase:string;printedMrpMinor:string|null;printedMrpBaseUnits:string|null}>(`SELECT b.id AS "batchId",b.expires_on::text AS "expiresOn",
        GREATEST(0,b.saleable_pieces-COALESCE((SELECT sum(c.reserved_base) FROM pharmacy_g16_batch_claims c
          WHERE c.shop_id=b.shop_id AND c.batch_id=b.id),0))::text AS "freeBase",
        b.printed_mrp_minor::text AS "printedMrpMinor",b.printed_mrp_base_units::text AS "printedMrpBaseUnits"
        FROM pharmacy_batches b JOIN g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.product_id=b.product_id AND v.batch_id=b.id
        WHERE b.shop_id=$1 AND b.product_id=$2 AND v.location_proven AND v.transit_line_id IS NULL AND v.source_location_id=$3
          AND b.purchase_receipt_line_id IS NOT NULL AND b.saleable_pieces>0 AND b.quarantined_pieces=0 AND NOT b.recalled
        ORDER BY b.expires_on,b.id LIMIT 5001`,[shopId,q.productId,q.locationId]);
      try{return {productId:q.productId,locationId:q.locationId,sellingUnitId:q.sellingUnitId??null,factor:source!.factor,configuredPriceMinor:q.requestedUnitPriceMinor??source!.price,
        ...planBatchPriceQuote({lots:lots.rows,today:source!.today,quantity:q.quantity,factor:source!.factor,configuredPriceMinor:q.requestedUnitPriceMinor??source!.price})};}
      catch(e){if(e instanceof PharmacyAllocationError)fail(409,e.code);throw e;}
    },{readOnly:true,isolation:'REPEATABLE READ'});
  });

  app.get('/api/shops/:shopId/pharmacy/batches',async request=>{
    const {shopId}=params.parse(request.params);
    const actor=await authorize(request,shopId);
    const query=z.strictObject({productId:uuid.optional()}).parse(request.query);
    return scopedTx(shopId,async tx=>{
      const member=await tx.query(
        `SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
          AND active AND role='OWNER' AND invite_revoked_at IS NULL`,
        [shopId,actor.id]);
      if(member.rowCount!==1)fail(403,'PHARMACY_OWNER_REVOKED');
      const products=await tx.query(
        `SELECT p.id,p.name,c.legal_class,c.enabled,c.regulatory_reference,
          p.stock_on_hand::text AS physical_base,
          p.min_stock_pieces::text AS min_stock_pieces,p.low_stock_enabled,
          COALESCE((SELECT SUM(b.saleable_pieces) FROM pharmacy_batches b
             WHERE b.shop_id=p.shop_id AND b.product_id=p.id),0)::text AS saleable_base,
          COALESCE((SELECT SUM(b.quarantined_pieces) FROM pharmacy_batches b
             WHERE b.shop_id=p.shop_id AND b.product_id=p.id),0)::text AS quarantine_base,
          COALESCE((SELECT SUM(b.saleable_pieces) FROM pharmacy_batches b
             WHERE b.shop_id=p.shop_id AND b.product_id=p.id
               AND b.purchase_receipt_line_id IS NOT NULL AND NOT b.recalled
               AND b.expires_on >
                 (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date),0)::text
                 AS provenanced_saleable_base
         FROM pharmacy_product_controls c
          JOIN catalog_products p ON p.shop_id=c.shop_id AND p.id=c.product_id
         WHERE c.shop_id=$1 AND ($2::uuid IS NULL OR c.product_id=$2)
         ORDER BY p.name,p.id LIMIT 101`,
        [shopId,query.productId??null]);
      const batches=await tx.query(
        `SELECT id,product_id,batch_number,expires_on::text,
           to_jsonb(pharmacy_batches)->>'printed_mrp_minor' AS printed_mrp_minor,
           to_jsonb(pharmacy_batches)->>'printed_mrp_base_units' AS printed_mrp_base_units,
          saleable_pieces::text,quarantined_pieces::text,recalled,
          evidence_reference,created_at,purchase_receipt_line_id,
          (expires_on-(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date) AS days_to_expiry,
          CASE
            WHEN purchase_receipt_line_id IS NULL THEN 'NO_ORIGINAL_GRN'
            WHEN recalled THEN 'RECALLED'
            WHEN expires_on <=
              (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date THEN 'EXPIRED'
            WHEN saleable_pieces=0 AND quarantined_pieces>0 THEN 'QUARANTINED'
            WHEN saleable_pieces=0 THEN 'DEPLETED'
            ELSE 'GRN_PROVENANCED'
          END AS custody_status
         FROM pharmacy_batches
         WHERE shop_id=$1 AND ($2::uuid IS NULL OR product_id=$2)
         ORDER BY product_id,expires_on,id LIMIT 251`,
        [shopId,query.productId??null]);
      const costReady=(await tx.query<{ready:boolean}>(`SELECT to_regclass('public.pharmacy_original_grn_cost_evidence') IS NOT NULL AS ready`)).rows[0]?.ready===true;
      const costs=new Map<string,{manufacturer:string|null;originalBase:string;originalCostMinor:string;originalMovementId:string}>();
      if(costReady){
        const evidence=await tx.query(`SELECT batch_id,manufacturer_snapshot,original_base::text,original_cost_minor::text,original_movement_id
          FROM pharmacy_original_grn_cost_evidence WHERE shop_id=$1 AND batch_id=ANY($2::uuid[])`,
          [shopId,batches.rows.slice(0,250).map(b=>b.id)]);
        for(const row of evidence.rows){
          if(costs.has(row.batch_id))fail(409,'PHARMACY_GRN_COST_AMBIGUOUS');
          costs.set(row.batch_id,{manufacturer:row.manufacturer_snapshot,originalBase:row.original_base,originalCostMinor:row.original_cost_minor,originalMovementId:row.original_movement_id});
        }
      }
      const locationSchema=(await tx.query<{ready:boolean}>("SELECT to_regclass('public.g16_pharmacy_lot_location') IS NOT NULL AS ready")).rows[0]?.ready===true;
      const mode=locationSchema?(await tx.query<{mode:string}>("SELECT mode FROM g16_shop_authority WHERE shop_id=$1",[shopId])).rows[0]?.mode:null;
      const locationScoped=mode==='ACTIVE';
      const transferSchema=locationScoped&&(await tx.query<{ready:boolean}>("SELECT to_regclass('public.g16_pharmacy_transfer_lot_receipts') IS NOT NULL AS ready")).rows[0]?.ready===true;
      const locations=locationScoped&&batches.rows.length?(await tx.query(
        `SELECT batch_id,source_location_id,location_name,location_proven
           ,${transferSchema?'transit_phase,transit_line_id,original_grn_location_id':'NULL::text AS transit_phase,NULL::uuid AS transit_line_id,source_location_id AS original_grn_location_id'}
          FROM g16_pharmacy_lot_location WHERE shop_id=$1 AND batch_id=ANY($2::uuid[])`,
        [shopId,batches.rows.slice(0,250).map(b=>b.id)])).rows:[];
      const byBatch=new Map(locations.map(l=>[l.batch_id,l]));
      const originalIds=[...new Set(locations.filter(l=>l.location_proven===true&&l.original_grn_location_id).map(l=>l.original_grn_location_id))];
      const originalLocations=originalIds.length?(await tx.query(
        'SELECT id,name,code FROM inventory_locations WHERE shop_id=$1 AND id=ANY($2::uuid[])',
        [shopId,originalIds])).rows:[];
      const originalById=new Map(originalLocations.map(l=>[l.id,{locationId:l.id,locationName:l.name,locationCode:l.code}]));
      const scopedTotals=transferSchema?(await tx.query(`SELECT v.product_id,
        COALESCE(sum(v.saleable_pieces) FILTER(WHERE v.location_proven AND v.transit_line_id IS NULL AND NOT b.recalled AND b.expires_on>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date),0)::text AS ready,
        COALESCE(sum(v.transit_pieces) FILTER(WHERE v.location_proven),0)::text AS in_transit
        FROM g16_pharmacy_lot_location v JOIN pharmacy_batches b ON b.shop_id=v.shop_id AND b.id=v.batch_id
        WHERE v.shop_id=$1 AND v.product_id=ANY($2::uuid[]) GROUP BY v.product_id`,[shopId,products.rows.slice(0,100).map(p=>p.id)])).rows:[];
      const totalsByProduct=new Map(scopedTotals.map(x=>[x.product_id,x]));
       const capabilities=(await tx.query<{disposal:boolean;hold:boolean;locatedHold:boolean;legacyDisposal:boolean}>(`SELECT
         to_regprocedure('public.pharmacy_g16_dispose_lot(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text)') IS NOT NULL AS disposal,
         to_regprocedure('public.pharmacy_post094_hold_lot(uuid,uuid,text,text,text,uuid)') IS NOT NULL AS hold,
         to_regprocedure('public.pharmacy_g16_hold_lot(uuid,uuid,uuid,text,text,text,uuid,text)') IS NOT NULL AS "locatedHold",
         to_regprocedure('public.pharmacy_post094_dispose_lot(uuid,uuid,bigint,text,text,uuid)') IS NOT NULL AS "legacyDisposal"`)).rows[0];
       const eligible=locationScoped&&capabilities.disposal&&batches.rows.length?(await tx.query(`SELECT v.batch_id,l.id AS "locationId",l.name AS "locationName",l.code AS "locationCode",
          v.quarantined_pieces::text AS "physicalBase",s.reserved_base::text AS "reservedBase",s.revision::text,l.active
          FROM g16_pharmacy_lot_location v JOIN inventory_locations l ON l.shop_id=v.shop_id AND l.id=v.source_location_id
          JOIN location_stock s ON s.shop_id=v.shop_id AND s.location_id=l.id AND s.product_id=v.product_id
          WHERE v.shop_id=$1 AND v.batch_id=ANY($2::uuid[]) AND v.location_proven AND v.transit_line_id IS NULL
          AND v.saleable_pieces=0 AND v.quarantined_pieces>0 AND l.active AND l.kind='QUARANTINE'
          AND s.reserved_base=0 AND s.physical_base>=v.quarantined_pieces
          AND EXISTS(SELECT 1 FROM pharmacy_original_grn_cost_evidence c WHERE c.shop_id=v.shop_id AND c.batch_id=v.batch_id AND c.product_id=v.product_id)
          AND EXISTS(SELECT 1 FROM pharmacy_operator_approvals a JOIN pharmacy_operator_verification_requests r ON r.shop_id=a.shop_id AND r.operator_user_id=a.user_id
            WHERE a.shop_id=v.shop_id AND a.user_id=$3 AND a.active AND r.status='VERIFIED' AND r.verified_at IS NOT NULL
            AND r.verified_by<>r.operator_user_id AND r.verified_by<>r.requested_by
            AND NOT EXISTS(SELECT 1 FROM pharmacy_operator_verification_requests later WHERE later.shop_id=r.shop_id AND later.operator_user_id=r.operator_user_id
                AND (later.requested_at,later.id)>(r.requested_at,r.id)))`,[shopId,batches.rows.slice(0,250).map(b=>b.id),actor.id])).rows:[];
       const disposalByLot=new Map(eligible.map(({batch_id,...loc})=>[batch_id,loc]));
       // Advisory eligibility mirrors the original hold writer. It is not a
       // dispensing approval; the writer rechecks locks and state at submission.
       const holdProof=locationScoped&&capabilities.locatedHold&&batches.rows.length?(await tx.query<{batch_id:string}>(`SELECT v.batch_id
         FROM g16_pharmacy_lot_location v JOIN inventory_locations l ON l.shop_id=v.shop_id AND l.id=v.source_location_id
         JOIN location_stock s ON s.shop_id=v.shop_id AND s.location_id=l.id AND s.product_id=v.product_id
         JOIN catalog_products p ON p.shop_id=v.shop_id AND p.id=v.product_id
         WHERE v.shop_id=$1 AND v.batch_id=ANY($2::uuid[]) AND v.location_proven AND v.transit_line_id IS NULL
           AND l.active AND l.kind IN('SALEABLE','QUARANTINE')
           AND (l.branch_id IS NULL OR EXISTS(SELECT 1 FROM branches br WHERE br.shop_id=l.shop_id AND br.id=l.branch_id AND br.active))
           AND p.track_stock AND p.unit_code='PCS' AND p.reserved_pieces=0 AND s.reserved_base=0
           AND v.saleable_pieces+v.quarantined_pieces>0 AND (v.saleable_pieces=0 OR v.quarantined_pieces=0)
           AND s.physical_base>=v.saleable_pieces+v.quarantined_pieces
           AND NOT EXISTS(SELECT 1 FROM electronics_serial_units e WHERE e.shop_id=p.shop_id AND e.product_id=p.id)
           AND NOT EXISTS(SELECT 1 FROM product_pack_allocations e WHERE e.shop_id=p.shop_id AND e.product_id=p.id)
           AND NOT EXISTS(SELECT 1 FROM product_bundle_components e WHERE e.shop_id=p.shop_id AND e.product_id=p.id)
           AND NOT EXISTS(SELECT 1 FROM catalog_product_variants e WHERE e.shop_id=p.shop_id AND e.product_id=p.id)`,
         [shopId,batches.rows.slice(0,250).map(b=>b.id)])).rows:[];
       const relocateReady=locationScoped&&(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.pharmacy_g16_relocate_held_lot(uuid,uuid,uuid,uuid,bigint,bigint,text,text,uuid,text)') IS NOT NULL AS ready")).rows[0]?.ready===true;
       const relocateRows=relocateReady&&batches.rows.length?(await tx.query(`SELECT v.batch_id,s.revision::text AS "sourceRevision",d.id AS "locationId",d.name AS "locationName",d.code AS "locationCode"
        FROM g16_pharmacy_lot_location v JOIN inventory_locations l ON l.shop_id=v.shop_id AND l.id=v.source_location_id
        JOIN location_stock s ON s.shop_id=v.shop_id AND s.location_id=l.id AND s.product_id=v.product_id
        JOIN inventory_locations d ON d.shop_id=l.shop_id AND d.branch_id IS NOT DISTINCT FROM l.branch_id AND d.kind='QUARANTINE' AND d.active
        LEFT JOIN location_stock ds ON ds.shop_id=v.shop_id AND ds.location_id=d.id AND ds.product_id=v.product_id
        WHERE v.shop_id=$1 AND v.batch_id=ANY($2::uuid[]) AND v.batch_id=ANY($3::uuid[])
         AND l.active AND l.kind='SALEABLE' AND v.saleable_pieces=0 AND v.quarantined_pieces>0
         AND COALESCE(ds.reserved_base,0)=0 AND COALESCE(ds.physical_base,0)+v.quarantined_pieces<=1000000000
         AND EXISTS(SELECT 1 FROM pharmacy_lot_custody_actions a WHERE a.shop_id=v.shop_id AND a.batch_id=v.batch_id AND a.product_id=v.product_id AND a.location_id=l.id AND a.kind IN('RECALL','EXPIRE_HOLD','QUARANTINE') AND a.pieces=v.quarantined_pieces)
         AND NOT EXISTS(SELECT 1 FROM pharmacy_g16_held_relocations r WHERE r.shop_id=v.shop_id AND r.batch_id=v.batch_id)
        ORDER BY v.batch_id,d.code,d.id`,[shopId,batches.rows.slice(0,250).map(b=>b.id),holdProof.map(x=>x.batch_id)])).rows:[];
       const relocateByLot=new Map<string,{sourceRevision:string;destinations:{locationId:string;locationName:string;locationCode:string}[]}>();
       for(const {batch_id,sourceRevision,...destination} of relocateRows){
         const entry:{sourceRevision:string;destinations:{locationId:string;locationName:string;locationCode:string}[]}=relocateByLot.get(batch_id)??{sourceRevision,destinations:[]};
         entry.destinations.push(destination);relocateByLot.set(batch_id,entry);
       }
       const holdable=new Set(holdProof.map(x=>x.batch_id));
       const holdKinds=(b:typeof batches.rows[number]):string[]=>{
         if(!holdable.has(b.id))return [];
         return [...(!b.recalled?['RECALL']:[]),...(BigInt(b.saleable_pieces)>0n?['QUARANTINE',...(b.days_to_expiry<=0?['EXPIRE_HOLD']:[])]:[])];
       };
      return {products:products.rows.slice(0,100).map(p=>{const available=transferSchema?(totalsByProduct.get(p.id)?.ready??'0'):p.provenanced_saleable_base;return {...p,provenanced_saleable_base:available,...(transferSchema?{in_transit_base:totalsByProduct.get(p.id)?.in_transit??'0'}:{}),low_stock:p.low_stock_enabled===true&&BigInt(available)<=BigInt(p.min_stock_pieces)};}),locationScoped,batches:batches.rows.slice(0,250).map(b=>({
        ...b,location_relocation:relocateByLot.get(b.id)??null,location_hold_required:locationScoped,location_hold_ready:locationScoped&&holdKinds(b).length>0,...(locationScoped?{location_hold_kinds:holdKinds(b)}:{}),location_disposal_required:locationScoped,location_disposal_ready:locationScoped&&disposalByLot.has(b.id),
         current_locations:locationScoped?(disposalByLot.has(b.id)?[disposalByLot.get(b.id)]:[]):null,original_grn_cost:costs.get(b.id)??null,near_expiry:b.days_to_expiry>0&&b.days_to_expiry<=30&&BigInt(b.saleable_pieces)+BigInt(b.quarantined_pieces)>0n,...(locationScoped?{source_location_id:byBatch.get(b.id)?.source_location_id??null,
          location_name:byBatch.get(b.id)?.location_name??null,location_proven:byBatch.get(b.id)?.location_proven===true,transit_phase:byBatch.get(b.id)?.transit_phase??null,original_grn_location_id:byBatch.get(b.id)?.location_proven===true?byBatch.get(b.id)?.original_grn_location_id??null:null,original_grn_location:byBatch.get(b.id)?.location_proven===true?originalById.get(byBatch.get(b.id)?.original_grn_location_id)??null:null}:{}),
      })),holdReady:locationScoped?capabilities.locatedHold:capabilities.hold,legacyDisposalReady:!locationScoped&&capabilities.legacyDisposal,
         truncated:products.rows.length>100||batches.rows.length>250,scope:locationScoped?'ORIGINAL_LOCATION_PROVENANCE':'SHOP_ONLY',nearExpiryDays:30};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  // Immutable original-lot movement trace, including affected invoice lines for recalls.
  // A location on a historical movement is not proof of current lot location.
  app.get('/api/shops/:shopId/pharmacy/lots/:batchId/trace',async request=>{
    const {shopId,batchId}=batchParams.parse(request.params);
    const actor=await authorize(request,shopId);
    const {offset,limit,transferOffset,customerOffset,contactOffset}=z.strictObject({offset:z.coerce.number().int().min(0).max(100000).default(0),
      transferOffset:z.coerce.number().int().min(0).max(100000).default(0),
      customerOffset:z.coerce.number().int().min(0).max(100000).default(0),
      contactOffset:z.coerce.number().int().min(0).max(100000).default(0),
      limit:z.coerce.number().int().min(1).max(200).default(50)}).parse(request.query);
    return scopedTx(shopId,async tx=>{
      await assertOwnerTx(tx,shopId,actor.id,false);
      const batch=await tx.query(`SELECT id,product_id,batch_number,expires_on::text,recalled,
        purchase_receipt_line_id,saleable_pieces::text,quarantined_pieces::text
        FROM pharmacy_batches WHERE shop_id=$1 AND id=$2`,[shopId,batchId]);
      if(batch.rowCount!==1)fail(404,'PHARMACY_BATCH_NOT_FOUND');
      const events=await tx.query(`SELECT e.id,e.kind,e.pieces::text,e.recorded_at,e.stock_movement_id,
        e.original_sale_event_id,m.invoice_line_id,l.invoice_id,
        to_jsonb(m)->>'location_id' AS movement_location_id
        FROM pharmacy_batch_events e JOIN stock_movements m
          ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
        LEFT JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id
        WHERE e.shop_id=$1 AND e.batch_id=$2
        ORDER BY e.recorded_at,e.id LIMIT $3 OFFSET $4`,[shopId,batchId,limit+1,offset]);
      // Transfer receipts are not stock movements; expose them separately without
      // inventing a movement or implying that historical location is current.
      const transferReady=(await tx.query<{ready:boolean}>("SELECT to_regclass('public.g16_pharmacy_transfer_lot_receipts') IS NOT NULL AS ready")).rows[0]?.ready===true;
      const transfers=transferReady?await tx.query(`SELECT r.transfer_event_id,r.transfer_line_id,e.transfer_id,r.lane,r.pieces::text,
        r.location_id,l.name AS location_name,e.created_at AS recorded_at,e.actor_user_id,
        e.event_detail->>'inspectionEvidence' AS inspection_evidence
        FROM g16_pharmacy_transfer_lot_receipts r
        JOIN branch_transfer_events e ON e.shop_id=r.shop_id AND e.id=r.transfer_event_id
        LEFT JOIN inventory_locations l ON l.shop_id=r.shop_id AND l.id=r.location_id
        WHERE r.shop_id=$1 AND r.batch_id=$2
        ORDER BY e.created_at,r.transfer_event_id LIMIT $3 OFFSET $4`,[shopId,batchId,limit+1,transferOffset]):{rows:[]};
      // A recall contact is derived ONLY from immutable original SALE events.
      // This is not a customer notification or confirmation that a buyer still
      // possesses the item. Original returned pieces are accounted separately.
      const affected=await tx.query<{
        invoiceId:string;invoiceNo:string;invoiceStatus:string;issuedAt:Date;
        customerName:string|null;customerPhone:string|null;firstSoldAt:Date;
        originalSoldBase:string;originalReturnedBase:string
      }>(`SELECT i.id AS "invoiceId",i.invoice_no::text AS "invoiceNo",
           i.status AS "invoiceStatus",i.created_at AS "issuedAt",
           NULLIF(btrim(i.customer_name),'') AS "customerName",
           NULLIF(btrim(i.customer_phone),'') AS "customerPhone",
           min(e.recorded_at) AS "firstSoldAt",sum(e.pieces)::text AS "originalSoldBase",
           COALESCE(sum((SELECT coalesce(sum(ret.pieces),0) FROM pharmacy_batch_events ret
             WHERE ret.shop_id=e.shop_id AND ret.original_sale_event_id=e.id
               AND ret.batch_id=e.batch_id AND ret.kind='QUARANTINE_RETURN')),0)::text AS "originalReturnedBase"
         FROM pharmacy_batch_events e JOIN stock_movements m
           ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
         JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id
           AND l.product_id=e.product_id
         JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
         WHERE e.shop_id=$1 AND e.batch_id=$2 AND e.kind='SALE' AND m.kind='SALE'
         GROUP BY i.id,i.invoice_no,i.status,i.created_at,i.customer_name,i.customer_phone
         ORDER BY i.created_at,i.id LIMIT $3 OFFSET $4`,[shopId,batchId,limit+1,customerOffset]);
      const affectedInvoices=affected.rows.slice(0,limit).map(r=>{
        const sold=BigInt(r.originalSoldBase),returned=BigInt(r.originalReturnedBase);
        if(sold<=0n||returned<0n||returned>sold)fail(409,'PHARMACY_RECALL_SOURCE_INTEGRITY');
        return {...r,unreturnedBase:(sold-returned).toString()};
      });
      const contactReady=(await tx.query<{ready:boolean}>(
        "SELECT to_regclass('public.pharmacy_recall_manual_contacts') IS NOT NULL AS ready"
      )).rows[0]?.ready===true;
      const contacts=contactReady?await tx.query<{
        id:string;invoiceId:string;contactMethod:string;contactOutcome:string;
        evidenceReference:string;actorUserId:string;recordedAt:Date
      }>(`SELECT id,invoice_id AS "invoiceId",contact_method AS "contactMethod",
          contact_outcome AS "contactOutcome",evidence_reference AS "evidenceReference",
          actor_user_id AS "actorUserId",recorded_at AS "recordedAt"
          FROM pharmacy_recall_manual_contacts
          WHERE shop_id=$1 AND batch_id=$2
          ORDER BY recorded_at DESC,id DESC LIMIT $3 OFFSET $4`,
        [shopId,batchId,limit+1,contactOffset]):{rows:[]};
      return {batch:batch.rows[0],events:events.rows.slice(0,limit),
        nextOffset:events.rows.length>limit?offset+limit:null,currentLocationVerified:false,
        affectedInvoices,customerNextOffset:affected.rows.length>limit?customerOffset+limit:null,
        contactsAreNotNotifications:true,manualContactReady:contactReady,
        manualContacts:contacts.rows.slice(0,limit),
        contactNextOffset:contacts.rows.length>limit?contactOffset+limit:null,
        transfers:transfers.rows.slice(0,limit),transferNextOffset:transfers.rows.length>limit?transferOffset+limit:null};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });

  // A genuinely posted follow-up receipt. This NEVER sends an SMS/call/email.
  // The original recalled lot + sold invoice are verified again by the
  // restricted DB trigger; immutable receipts cannot assert provider delivery.
  app.post('/api/shops/:shopId/pharmacy/lots/:batchId/manual-contact',
    async(request,reply)=>{
      const {shopId,batchId}=batchParams.parse(request.params);
      const actor=await authorize(request,shopId);
      const body=manualContactBody.parse(request.body),key=mutationKey(request);
      const action='PHARMACY_MANUAL_RECALL_CONTACT_'+batchId;
      const result=await scopedTx(shopId,async tx=>{
        await assertOwnerTx(tx,shopId,actor.id);
        await requireCustodyTable(tx,'pharmacy_recall_manual_contacts');
        const existing=await claimMutation(tx,shopId,action,key,{batchId,...body});
        if(existing)return {replayed:true,response:existing};
        const saved=await tx.query<{id:string;recorded_at:Date}>(`
          INSERT INTO pharmacy_recall_manual_contacts(
            shop_id,batch_id,invoice_id,actor_user_id,
            contact_method,contact_outcome,evidence_reference)
          VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,recorded_at`,
          [shopId,batchId,body.invoiceId,actor.id,
            body.contactMethod,body.contactOutcome,body.evidenceReference]);
        const receipt=saved.rows[0];
        if(!receipt?.id)fail(409,'PHARMACY_CONTACT_RECEIPT_MISSING');
        await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
          VALUES($1,$2,'PHARMACY_RECALL_MANUAL_CONTACT_RECORDED',$3,$4::jsonb)`,
          [shopId,actor.id,batchId,JSON.stringify({
            contactId:receipt.id,invoiceId:body.invoiceId,
            method:body.contactMethod,outcome:body.contactOutcome,
            externalNotificationSent:false,providerVerified:false})]);
        const response={contactId:receipt.id,batchId,invoiceId:body.invoiceId,
          recordedAt:receipt.recorded_at,recorded:true,
          providerVerified:false,notificationSent:false};
        await finishMutation(tx,shopId,action,key,response);
        return {replayed:false,response};
      }).catch(custodyDbError);
      return reply.code(result.replayed?200:201).send(result.response);
    });

  // Historical physical allocations, independent of invoice current status.
  // Acquisition cost basis is not posted COGS and must not be summed per event.
  app.get('/api/shops/:shopId/pharmacy/invoices/:invoiceId/batch-allocations',async request=>{
    const {shopId,invoiceId}=params.extend({invoiceId:uuid}).parse(request.params);
    const actor=await authorize(request,shopId);
    const {offset,limit}=z.strictObject({offset:z.coerce.number().int().min(0).max(100000).default(0),
      limit:z.coerce.number().int().min(1).max(200).default(50)}).parse(request.query);
    return scopedTx(shopId,async tx=>{
      await assertOwnerTx(tx,shopId,actor.id,false);
      const invoice=await tx.query(`SELECT id FROM invoices WHERE shop_id=$1 AND id=$2`,[shopId,invoiceId]);
      if(invoice.rowCount!==1)fail(404,'PHARMACY_INVOICE_NOT_FOUND');
      const ready=(await tx.query<{ready:boolean}>(`SELECT to_regclass('public.pharmacy_original_grn_cost_evidence') IS NOT NULL AS ready`)).rows[0]?.ready===true;
      const result=await tx.query(`SELECT e.id AS "batchSaleEventId",e.batch_id AS "batchId",b.batch_number AS "batchNumber",
        b.expires_on::text AS "expiresOn",to_jsonb(b)->>'manufacturer_snapshot' AS "manufacturer",
        b.purchase_receipt_line_id AS "originalReceiptLineId",e.pieces::text AS "soldBase",
        m.id AS "stockMovementId",l.id AS "invoiceLineId",l.description AS "description",l.line_no AS "lineNo",e.recorded_at AS "recordedAt",
        to_jsonb(m)->>'location_id' AS "locationId",
        COALESCE((SELECT SUM(r.pieces) FROM pharmacy_batch_events r WHERE r.shop_id=e.shop_id AND r.original_sale_event_id=e.id),0)::text AS "returnedBase"
        ${ready?',c.original_base::text AS "originalBase",c.original_cost_minor::text AS "originalCostMinor"':',NULL::text AS "originalBase",NULL::text AS "originalCostMinor"'}
        FROM pharmacy_batch_events e JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id AND b.product_id=e.product_id
        JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id AND m.product_id=e.product_id
        JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id AND l.product_id=m.product_id
        ${ready?'LEFT JOIN pharmacy_original_grn_cost_evidence c ON c.shop_id=b.shop_id AND c.batch_id=b.id':''}
        WHERE e.shop_id=$1 AND l.invoice_id=$2 AND e.kind='SALE' AND m.kind='SALE'
        ORDER BY e.recorded_at,e.id LIMIT $3 OFFSET $4`,[shopId,invoiceId,limit+1,offset]);
      return {invoiceId,allocations:result.rows.slice(0,limit).map(r=>{
        if(BigInt(r.returnedBase)>BigInt(r.soldBase))fail(409,'PHARMACY_SOURCE_RETURN_HISTORY_DRIFT');
        return {...r,remainingBase:(BigInt(r.soldBase)-BigInt(r.returnedBase)).toString()};
      }),nextOffset:result.rows.length>limit?offset+limit:null,costBasis:'ORIGINAL_GRN_NOT_POSTED_COGS'};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });

  // Legacy standalone stock-in is intentionally retired. Its old handler
  // fabricated an original pharmacy lot using only merchant-entered evidence,
  // bypassing SQL 093's immutable supplier Purchase Receipt Line provenance.
  // Medicines must enter through the existing approved supplier GRN transaction.
  // Keep a stable 409 for old Web/Android clients; never post inventory here.
  app.post('/api/shops/:shopId/pharmacy/products/:productId/batches/receive',
    async request=>{
      const {shopId}=params.extend({productId:uuid}).parse(request.params);
      await authorize(request,shopId);
      fail(409,'PHARMACY_SUPPLIER_GRN_REQUIRED');
    });

  // Explicit original physical handover sources for inspected pharmacy returns.
  // The UI must select the exact source when an invoice line has multiple SALE
  // movements. No guessing based on FEFO or invoice line totals.
  app.get('/api/shops/:shopId/pharmacy/orders/:invoiceId/return-sources',async request=>{
    const {shopId,invoiceId}=params.extend({invoiceId:uuid}).parse(request.params);
    const actor=await authorize(request,shopId);
    return scopedTx(shopId,async tx=>{
      const member=await tx.query(
        `SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
         AND active AND role='OWNER' AND invite_revoked_at IS NULL`,[shopId,actor.id]);
      if(member.rowCount!==1)fail(403,'PHARMACY_OWNER_REVOKED');
      const order=await tx.query(
        `SELECT 1 FROM invoices WHERE shop_id=$1 AND id=$2
          AND tracked_order AND status='POSTED'`,[shopId,invoiceId]);
      if(order.rowCount!==1)fail(404,'PHARMACY_ORDER_NOT_FOUND');
      const lines=await tx.query<{id:string}>(
        `SELECT l.id FROM invoice_lines l JOIN pharmacy_product_controls c
          ON c.shop_id=l.shop_id AND c.product_id=l.product_id
         WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.line_no,l.id`,
        [shopId,invoiceId]);
      const sources=await tx.query<{
        invoice_line_id:string;original_sale_movement_id:string;
        handover_on:string|null;sold_base:string;returned_base:string
      }>(
        `SELECT m.invoice_line_id,m.id AS original_sale_movement_id,
           h.handed_over_on::text AS handover_on,
           (-m.delta_pieces)::text AS sold_base,
           COALESCE((SELECT SUM(e.pieces) FROM pharmacy_batch_events e
             WHERE e.shop_id=m.shop_id AND e.kind='QUARANTINE_RETURN'
               AND e.original_sale_event_id IN (
                 SELECT orig.id FROM pharmacy_batch_events orig
                  WHERE orig.shop_id=m.shop_id AND orig.stock_movement_id=m.id
                   AND orig.kind='SALE'
               )),0)::text AS returned_base
         FROM stock_movements m JOIN invoice_lines l ON
           l.shop_id=m.shop_id AND l.id=m.invoice_line_id
          JOIN pharmacy_product_controls c ON c.shop_id=l.shop_id
           AND c.product_id=l.product_id
          LEFT JOIN invoice_handover_lines hl ON hl.shop_id=m.shop_id
            AND hl.id=m.handover_line_id
          LEFT JOIN invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id
         WHERE m.shop_id=$1 AND l.invoice_id=$2 AND m.kind='SALE'
         ORDER BY m.invoice_line_id,h.handed_over_on,m.id LIMIT 201`,
        [shopId,invoiceId]);
      if(sources.rows.length>200)fail(409,'PHARMACY_SOURCE_HISTORY_TOO_LARGE');
      const lots=await tx.query<{
        invoice_line_id:string;movement_id:string;event_id:string;batch_id:string;
        batch_number:string;expires_on:string;sold_base:string;returned_base:string
      }>(`SELECT m.invoice_line_id,m.id AS movement_id,e.id AS event_id,b.id AS batch_id,
          b.batch_number,b.expires_on::text,e.pieces::text AS sold_base,
          COALESCE((SELECT SUM(r.pieces) FROM pharmacy_batch_events r
            WHERE r.shop_id=e.shop_id AND r.original_sale_event_id=e.id),0)::text AS returned_base
         FROM pharmacy_batch_events e JOIN pharmacy_batches b
           ON b.shop_id=e.shop_id AND b.id=e.batch_id AND b.product_id=e.product_id
         JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
         JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id
         WHERE e.shop_id=$1 AND l.invoice_id=$2 AND e.kind='SALE' AND m.kind='SALE'
         ORDER BY m.invoice_line_id,b.expires_on,e.id LIMIT 1001`,[shopId,invoiceId]);
      if(lots.rows.length>1000)fail(409,'PHARMACY_SOURCE_HISTORY_TOO_LARGE');
      const exactBatchSources=lots.rows.map(x=>{
        const remaining=BigInt(x.sold_base)-BigInt(x.returned_base);
        if(remaining<0n)fail(409,'PHARMACY_SOURCE_RETURN_HISTORY_DRIFT');
        return {invoiceLineId:x.invoice_line_id,originalSaleMovementId:x.movement_id,
          originalBatchSaleEventId:x.event_id,batchId:x.batch_id,batchNumber:x.batch_number,
          expiresOn:x.expires_on,soldBase:x.sold_base,returnedBase:x.returned_base,remainingBase:remaining.toString()};
      });
      const migration=await tx.query<{ready:boolean}>(`SELECT to_regprocedure('public.pharmacy_g16_verify_customer_return()') IS NOT NULL
         AND to_regclass('public.pharmacy_g16_reservation_evidence') IS NOT NULL
         AND EXISTS(SELECT 1 FROM pg_attribute
        WHERE attrelid='public.stock_movements'::regclass AND attname='pharmacy_original_batch_sale_event_id'
          AND NOT attisdropped) AS ready`);
      return {invoiceId,pharmacyLineIds:lines.rows.map(x=>x.id),
        exactBatchSources,exactBatchReturnReady:migration.rows[0]?.ready===true,
        sources:sources.rows.map(x=>{
          const rest=BigInt(x.sold_base)-BigInt(x.returned_base);
          if(rest<0n)fail(409,'PHARMACY_SOURCE_RETURN_HISTORY_DRIFT');
          return {invoiceLineId:x.invoice_line_id,
            originalSaleMovementId:x.original_sale_movement_id,
            handoverOn:x.handover_on,soldBase:x.sold_base,
            returnedBase:x.returned_base,remainingBase:rest.toString()};
        })};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });

  // Separate verified custody workflows. All mutations are unavailable until
  // A00 has numbered and applied the reviewed post-094 forward-only migration.
  // Production remains disabled independently by ENABLE_MUS04_PHARMACY.
  app.get('/api/shops/:shopId/pharmacy/lots/:batchId/actions',async request=>{
    const {shopId,batchId}=batchParams.parse(request.params);
    const actor=await authorize(request,shopId);
    return scopedTx(shopId,async tx=>{
      await assertOwnerTx(tx,shopId,actor.id,false);
      await requireCustodyTable(tx,'pharmacy_lot_custody_actions');
      const r=await tx.query(
        'SELECT id,kind,pieces::text,saleable_delta::text,quarantine_delta::text,'+
        'physical_delta::text,stock_movement_id,reason,evidence_reference,'+
        'actor_user_id,recorded_at FROM pharmacy_lot_custody_actions '+
        'WHERE shop_id=$1 AND batch_id=$2 ORDER BY recorded_at DESC,id DESC LIMIT 100',
        [shopId,batchId]);
      const relocationSchema=(await tx.query<{ready:boolean}>("SELECT to_regclass('public.pharmacy_g16_held_relocations') IS NOT NULL AS ready")).rows[0]?.ready;
      const relocations=relocationSchema?(await tx.query(`SELECT r.id,r.pieces::text,r.recorded_at,r.reason,r.evidence_reference,
        r.source_location_id,r.destination_location_id,s.name AS source_name,d.name AS destination_name
        FROM pharmacy_g16_held_relocations r JOIN inventory_locations s ON s.shop_id=r.shop_id AND s.id=r.source_location_id
        JOIN inventory_locations d ON d.shop_id=r.shop_id AND d.id=r.destination_location_id
        WHERE r.shop_id=$1 AND r.batch_id=$2`,[shopId,batchId])).rows:[];
      return {batchId,actions:r.rows,relocations};
    },{readOnly:true,isolation:'REPEATABLE READ'});
  });

  app.post('/api/shops/:shopId/pharmacy/lots/:batchId/hold',async(request,reply)=>{
    const {shopId,batchId}=batchParams.parse(request.params);
    const actor=await authorize(request,shopId);
    const body=holdBody.parse(request.body),key=mutationKey(request);
    const action='PHARMACY_LOT_HOLD_'+batchId;
    const result=await scopedTx(shopId,async tx=>{
      await assertOwnerTx(tx,shopId,actor.id);
      const existing=await claimMutation(tx,shopId,action,key,{batchId,...body});
      if(existing)return {replayed:true,response:existing};
      const authority=(await tx.query<{ready:boolean}>("SELECT to_regclass('public.g16_shop_authority') IS NOT NULL AS ready")).rows[0]?.ready;
      const active=authority&&(await tx.query("SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE'",[shopId])).rowCount===1;
      if(active&&!body.locationId)fail(422,'PHARMACY_HOLD_LOCATION_REQUIRED');
      if(!active&&body.locationId)fail(409,'PHARMACY_LOCATION_AUTHORITY_REQUIRED');
      if(active)await requireCustodyFunction(tx,'pharmacy_g16_hold_lot','(uuid,uuid,uuid,text,text,text,uuid,text)');
      else await requireCustodyFunction(tx,'pharmacy_post094_hold_lot','(uuid,uuid,text,text,text,uuid)');
      const token=request.cookies[cookieName];
      if(active&&!token)fail(401,'NOT_AUTHENTICATED');
      const r=active?await tx.query<{id:string}>('SELECT pharmacy_g16_hold_lot($1,$2,$3,$4,$5,$6,$7,$8) AS id',
        [shopId,batchId,body.locationId,body.kind,body.reason,body.evidenceReference,actor.id,sessionTokenHash(token!)]):
        await tx.query<{id:string}>('SELECT pharmacy_post094_hold_lot($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::uuid) AS id',
        [shopId,batchId,body.kind,body.reason,body.evidenceReference,actor.id]);
      const response={actionId:r.rows[0].id,batchId,kind:body.kind,
        physicalStockChanged:false,pharmacySellingEnabled:false,...(active?{locationId:body.locationId,physicalRelocation:false}:{})};
      await finishMutation(tx,shopId,action,key,response);
      return {replayed:false,response};
    }).catch(custodyDbError);
    return reply.code(result.replayed?200:201).send(result.response);
  });

  // A single owner-selected set of original located lots, with all-or-none
  // source authorization. No worker automation, phantom stock or money posting.
  app.post('/api/shops/:shopId/pharmacy/lots/bulk-hold',async(request,reply)=>{
    const {shopId}=params.parse(request.params);
    const actor=await authorize(request,shopId);
    const body=bulkHoldBody.parse(request.body),key=mutationKey(request);
    if(new Set(body.lots.map(l=>l.batchId)).size!==body.lots.length)
      fail(422,'PHARMACY_BULK_HOLD_DUPLICATE_LOT');
    const action='PHARMACY_BULK_LOT_HOLD';
    const result=await scopedTx(shopId,async tx=>{
      await assertOwnerTx(tx,shopId,actor.id);
      const existing=await claimMutation(tx,shopId,action,key,body);
      if(existing)return {replayed:true,response:existing};
      await requireCustodyFunction(tx,'pharmacy_g16_hold_lot','(uuid,uuid,uuid,text,text,text,uuid,text)');
      const active=await tx.query('SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode=\'ACTIVE\'',[shopId]);
      if(active.rowCount!==1)fail(409,'PHARMACY_BULK_ACTIVE_CUSTODY_REQUIRED');
      const token=request.cookies[cookieName];
      if(!token)fail(401,'NOT_AUTHENTICATED');
      const original=await tx.query<{id:string;product_id:string}>(`SELECT id,product_id
        FROM pharmacy_batches WHERE shop_id=$1 AND id=ANY($2::uuid[])
        ORDER BY product_id,id`,[shopId,body.lots.map(l=>l.batchId)]);
      if(original.rows.length!==body.lots.length)fail(409,'PHARMACY_BULK_ORIGINAL_LOT_REQUIRED');
      const requested=new Map(body.lots.map(l=>[l.batchId,l.locationId]));
      const session=sessionTokenHash(token!);
      const held:{batchId:string;locationId:string;actionId:string}[]=[];
      for(const lot of original.rows){
        const location=requested.get(lot.id)!;
        const record=await tx.query<{id:string}>(`SELECT public.pharmacy_g16_hold_lot(
          $1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::uuid,$8::text) AS id`,
          [shopId,lot.id,location,body.kind,body.reason,body.evidenceReference,actor.id,session]);
        if(!record.rows[0]?.id)fail(409,'PHARMACY_BULK_HOLD_RECEIPT_MISSING');
        held.push({batchId:lot.id,locationId:location,actionId:record.rows[0].id});
      }
      const response={kind:body.kind,held,heldCount:held.length,
        physicalStockChanged:false,financialPosting:false,physicalRelocation:false,
        physicalSegregationStillRequired:true};
      await finishMutation(tx,shopId,action,key,response);
      return {replayed:false,response};
    }).catch(custodyDbError);
    return reply.code(result.replayed?200:201).send({...result.response,replayed:result.replayed});
  });

  app.post('/api/shops/:shopId/pharmacy/lots/:batchId/relocate-held',async(request,reply)=>{
    const {shopId,batchId}=batchParams.parse(request.params);
    const actor=await authorize(request,shopId);
    const body=relocateBody.parse(request.body),key=mutationKey(request);
    const action='PHARMACY_HELD_RELOCATION_'+batchId;
    const result=await scopedTx(shopId,async tx=>{
      await assertOwnerTx(tx,shopId,actor.id);
      await requireCustodyFunction(tx,'pharmacy_g16_relocate_held_lot','(uuid,uuid,uuid,uuid,bigint,bigint,text,text,uuid,text)');
      const existing=await claimMutation(tx,shopId,action,key,{batchId,...body});
      if(existing)return {replayed:true,response:existing};
      const token=request.cookies[cookieName];if(!token)fail(401,'NOT_AUTHENTICATED');
      const r=await tx.query<{id:string}>('SELECT pharmacy_g16_relocate_held_lot($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id',
        [shopId,batchId,body.sourceLocationId,body.destinationLocationId,body.sourceRevision,body.pieces,body.reason,body.evidenceReference,actor.id,sessionTokenHash(token!)]);
      const response={relocationId:r.rows[0].id,batchId,sourceLocationId:body.sourceLocationId,destinationLocationId:body.destinationLocationId,pieces:body.pieces,physicalRelocation:true,globalStockChanged:false,pharmacySellingEnabled:false};
      await finishMutation(tx,shopId,action,key,response);
      return {replayed:false,response};
    }).catch(custodyDbError);
    return reply.code(result.replayed?200:201).send(result.response);
  });

  app.post('/api/shops/:shopId/pharmacy/lots/:batchId/dispose',async(request,reply)=>{
    const {shopId,batchId}=batchParams.parse(request.params);
    const actor=await authorize(request,shopId);
    const body=disposeBody.parse(request.body),key=mutationKey(request);
    const action='PHARMACY_LOT_DISPOSE_'+batchId;
    const result=await scopedTx(shopId,async tx=>{
      await assertOwnerTx(tx,shopId,actor.id);
      const existing=await claimMutation(tx,shopId,action,key,{batchId,...body});
      if(existing)return {replayed:true,response:existing};
      const hasAuthority=(await tx.query<{ready:boolean}>(`SELECT to_regclass('public.g16_shop_authority') IS NOT NULL AS ready`)).rows[0]?.ready===true;
      const active=hasAuthority&&(await tx.query(`SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE'`,[shopId])).rowCount===1;
      if(active&&(!body.locationId||body.locationRevision===undefined))fail(422,'PHARMACY_G16_DISPOSAL_LOCATION_REQUIRED');
      if(!active&&(body.locationId||body.locationRevision!==undefined))fail(409,'PHARMACY_LOCATION_AUTHORITY_REQUIRED');
      if(active)await requireCustodyFunction(tx,'pharmacy_g16_dispose_lot','(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text)');
      else await requireCustodyFunction(tx,'pharmacy_post094_dispose_lot','(uuid,uuid,bigint,text,text,uuid)');
      const token=request.cookies[cookieName];
      if(active&&!token)fail(401,'NOT_AUTHENTICATED');
      const r=active?await tx.query<{id:string}>(
        'SELECT pharmacy_g16_dispose_lot($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',
        [shopId,batchId,body.locationId,body.locationRevision,body.pieces,body.reason,body.evidenceReference,actor.id,sessionTokenHash(token!)]):
        await tx.query<{id:string}>(
          'SELECT pharmacy_post094_dispose_lot($1::uuid,$2::uuid,$3::bigint,$4::text,$5::text,$6::uuid) AS id',
          [shopId,batchId,body.pieces,body.reason,body.evidenceReference,actor.id]);
      const response={actionId:r.rows[0].id,batchId,disposedPieces:body.pieces,
        source:'ORIGINAL_BATCH',physicalStockChanged:true,
        ...(active?{locationId:body.locationId,valuationStatus:'REVIEW_REQUIRED'}:{}),
        moneyReceived:false,pharmacySellingEnabled:false};
      await finishMutation(tx,shopId,action,key,response);
      return {replayed:false,response};
    }).catch(custodyDbError);
    return reply.code(result.replayed?200:201).send(result.response);
  });

  app.get('/api/shops/:shopId/pharmacy/supplier-lot-returns',async request=>{
    const {shopId}=params.parse(request.params);
    const actor=await authorize(request,shopId);
    const {batchId}=z.strictObject({batchId:uuid.optional()}).parse(request.query);
    return scopedTx(shopId,async tx=>{
      await assertOwnerTx(tx,shopId,actor.id,false);
      await requireCustodyTable(tx,'pharmacy_supplier_lot_return_evidence');
      const r=await tx.query(
        'SELECT e.supplier_return_id,e.product_id,e.batch_id,'+
        'e.purchase_receipt_line_id,e.stock_movement_id,e.returned_pieces::text,'+
        'e.from_saleable::text,e.from_quarantine::text,e.credit_minor::text,'+
        'a.ap_offset_minor::text,a.receivable_minor::text,'+
        'COALESCE((SELECT SUM(r.amount_minor) FROM purchase_supplier_refund_receipts r '+
        'WHERE r.shop_id=e.shop_id AND r.receivable_id=c.id),0)::text '+
        'AS refund_recorded_minor,'+
        'e.recorded_at FROM pharmacy_supplier_lot_return_evidence e '+
        'JOIN purchase_supplier_return_allocations a ON a.shop_id=e.shop_id '+
        'AND a.return_id=e.supplier_return_id '+
        'LEFT JOIN purchase_supplier_refund_receivables c ON c.shop_id=a.shop_id '+
        'AND c.return_allocation_id=a.id '+
        'WHERE e.shop_id=$1 AND ($2::uuid IS NULL OR e.batch_id=$2) '+
        'ORDER BY e.recorded_at DESC,e.supplier_return_id DESC LIMIT 100',
        [shopId,batchId??null]);
      return {returns:r.rows,moneyReceivedByThisRoute:false};
    },{readOnly:true,isolation:'REPEATABLE READ'});
  });

  app.get('/api/shops/:shopId/pharmacy/operator-candidates',async request=>{
    const {shopId}=params.parse(request.params);
    const actor=await authorize(request,shopId);
    return scopedTx(shopId,async tx=>{
      await assertOwnerTx(tx,shopId,actor.id,false);
      await requireCustodyTable(tx,'pharmacy_operator_verification_requests');
      const users=await tx.query(
        'SELECT m.user_id AS id,u.display_name AS name,m.role,'+
        "COALESCE(a.active,false) AND EXISTS(SELECT 1 FROM "+
        "pharmacy_operator_verification_requests v WHERE v.shop_id=m.shop_id "+
        "AND v.operator_user_id=m.user_id AND v.status='VERIFIED' "+
        "AND NOT EXISTS(SELECT 1 FROM pharmacy_operator_verification_requests later "+
        "WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id "+
        "AND (later.requested_at,later.id)>(v.requested_at,v.id))) "+
        'AS operator_approved '+
        'FROM memberships m JOIN users u ON u.id=m.user_id '+
        'LEFT JOIN pharmacy_operator_approvals a ON a.shop_id=m.shop_id '+
        'AND a.user_id=m.user_id WHERE m.shop_id=$1 AND m.active '+
        "AND m.invite_revoked_at IS NULL AND m.role IN ('OWNER','CASHIER') "+
        'ORDER BY u.display_name,m.user_id LIMIT 100',[shopId]);
      return {operators:users.rows,merchantMayApprove:false};
    },{readOnly:true,isolation:'REPEATABLE READ'});
  });

  app.get('/api/shops/:shopId/pharmacy/operator-verifications',async request=>{
    const {shopId}=params.parse(request.params);
    const actor=await authorize(request,shopId);
    return scopedTx(shopId,async tx=>{
      await assertOwnerTx(tx,shopId,actor.id,false);
      await requireCustodyTable(tx,'pharmacy_operator_verification_requests');
      const r=await tx.query(
        'SELECT v.id,v.operator_user_id,v.credential_reference,v.status,'+
        'v.authority_reference,v.verified_at,v.requested_at,'+
        "COALESCE(a.active,false) AND v.status='VERIFIED' "+
        "AND NOT EXISTS(SELECT 1 FROM pharmacy_operator_verification_requests later "+
        "WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id "+
        "AND (later.requested_at,later.id)>(v.requested_at,v.id)) "+
        'AS dispensing_approved '+
        'FROM pharmacy_operator_verification_requests v '+
        'LEFT JOIN pharmacy_operator_approvals a ON a.shop_id=v.shop_id '+
        'AND a.user_id=v.operator_user_id '+
        'WHERE v.shop_id=$1 ORDER BY v.requested_at DESC,v.id DESC LIMIT 100',[shopId]);
      return {requests:r.rows,merchantMayApprove:false};
    },{readOnly:true,isolation:'REPEATABLE READ'});
  });

  app.get('/api/shops/:shopId/pharmacy/operator-verifications/:requestId/events',
    async request=>{
      const {shopId,requestId}=operatorRequestParams.parse(request.params);
      const actor=await authorize(request,shopId);
      return scopedTx(shopId,async tx=>{
        await assertOwnerTx(tx,shopId,actor.id,false);
        await requireCustodyTable(tx,'pharmacy_operator_verification_events');
        const events=await tx.query(
          'SELECT id,request_id,previous_status,new_status,authority_reference,'+
          'actor_user_id,recorded_at FROM pharmacy_operator_verification_events '+
          'WHERE shop_id=$1 AND request_id=$2 ORDER BY recorded_at,id LIMIT 100',
          [shopId,requestId]);
        return {requestId,events:events.rows,merchantMayApprove:false};
      },{readOnly:true,isolation:'REPEATABLE READ'});
    });

  app.post('/api/shops/:shopId/pharmacy/operators/:operatorId/verification-requests',
    async(request,reply)=>{
      const {shopId,operatorId}=operatorParams.parse(request.params);
      const actor=await authorize(request,shopId);
      const body=operatorBody.parse(request.body),key=mutationKey(request);
      const action='PHARMACY_OPERATOR_VERIFICATION_'+operatorId;
      const result=await scopedTx(shopId,async tx=>{
        await assertOwnerTx(tx,shopId,actor.id);
        await requireCustodyTable(tx,'pharmacy_operator_verification_requests');
        const existing=await claimMutation(tx,shopId,action,key,{operatorId,...body});
        if(existing)return {replayed:true,response:existing};
        const saved=await tx.query<{id:string}>(
          'INSERT INTO pharmacy_operator_verification_requests('+
          'shop_id,operator_user_id,requested_by,credential_reference) '+
          'VALUES($1,$2,$3,$4) RETURNING id',
          [shopId,operatorId,actor.id,body.credentialReference]);
        await tx.query(
          'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) '+
          "VALUES($1,$2,'PHARMACY_OPERATOR_VERIFICATION_REQUESTED',$3,$4::jsonb)",
          [shopId,actor.id,operatorId,JSON.stringify({
            requestId:saved.rows[0].id,approvalGranted:false})]);
        const response={requestId:saved.rows[0].id,operatorId,
          status:'PENDING',approvalGranted:false,merchantMayApprove:false};
        await finishMutation(tx,shopId,action,key,response);
        return {replayed:false,response};
      }).catch(custodyDbError);
      return reply.code(result.replayed?200:201).send(result.response);
    });

}
