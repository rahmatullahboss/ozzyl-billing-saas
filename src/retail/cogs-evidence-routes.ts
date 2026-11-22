import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import type {CogsCostSnapshot,CogsSource,CogsUnknownReason} from '../../shared/cogs-contract.js';
import {buildCogsCostPreview,type CogsPreviewLineRecord} from './cogs-preview-service.js';
import {actorFromRequest,shopActor,activeSubscription} from '../auth.js';
import {scopedTx} from '../db.js';
import {loadVerifiedMarginPage} from './ri06-verified-margin-service.js';
import {loadVerifiedMarginComparisons} from './ri06-period-comparison.js';
import {loadVerifiedDailyMonthlyMargins,serializeVerifiedMarginsCsv}
  from './ri06-daily-monthly-service.js';
import {loadHistoricalProductValuation,loadHistoricalShopValuation} from './cogs-historical-valuation.js';
import {loadHistoricalBranchProductValuation} from './cogs-historical-branch-valuation.js';
import {loadPhysicalCogsEvidence} from './cogs-physical-evidence-audit.js';
import {loadPharmacySaleCostProof} from './pharmacy-sale-cost-proof.js';
import {verifiedImmediateRefundInvoices} from './ri06-immediate-refund-margin.js';

export class CogsHttpError extends Error{
  constructor(readonly statusCode:number,readonly code:string,message:string){
    super(message);
  }
}
const params=z.strictObject({shopId:z.uuid()});
const invoiceParams=params.extend({invoiceId:z.uuid()});
const physicalProofQuery=z.strictObject({productId:z.uuid(),
  limit:z.coerce.number().int().min(1).max(100).default(50)});
const listQuery=z.strictObject({page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(25)});
const marginQuery=z.strictObject({
  days:z.coerce.number().int().refine(v=>v===30||v===60||v===90).default(30),
  page:z.coerce.number().int().min(1).max(10000).default(1),
  limit:z.coerce.number().int().min(1).max(25).default(20)
});
const dailyMonthlyQuery=z.strictObject({
  days:z.coerce.number().int().refine(v=>[30,60,90,180].includes(v)).default(90),
  format:z.enum(['json','daily-csv','monthly-csv']).default('json')
});
const opening=z.strictObject({
  productId:z.uuid(),
  physicalBaseUnits:z.string().regex(/^[1-9][0-9]*$/)
    .refine(v=>BigInt(v)<=1_000_000_000n),
  approvedAssetMinor:z.string().regex(/^(0|[1-9][0-9]*)$/)
    .refine(v=>BigInt(v)<=9007199254740991n),
  evidenceReference:z.string().trim().min(8).max(150),
  affirmative:z.literal(true)
});

async function owner(request:FastifyRequest,shopId:string){
  const actor=await actorFromRequest(request);
  if(!actor)throw new CogsHttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const member=await shopActor(request,shopId);
  if(!member||member.role!=='OWNER')
    throw new CogsHttpError(403,'OWNER_ONLY','স্টক খরচের তথ্য শুধু মালিক দেখবেন');
  if(!activeSubscription(member))
    throw new CogsHttpError(403,'SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে');
  return member;
}
async function enforceOwnerInTx(
  tx:Pick<import('pg').PoolClient,'query'>,shopId:string,ownerId:string){
  const r=await tx.query(`SELECT 1 FROM memberships WHERE shop_id=$1
    AND user_id=$2 AND role='OWNER' AND active=true AND invite_revoked_at IS NULL`,
  [shopId,ownerId]);
  if(r.rowCount!==1)
    throw new CogsHttpError(403,'OWNER_REVOKED','মালিকের অনুমতি পরিবর্তিত হয়েছে');
}
function failure(reply:import('fastify').FastifyReply,error:unknown){
  if(error instanceof CogsHttpError)
    return reply.code(error.statusCode).send({code:error.code,message:error.message});
  if(error instanceof ZodError)
    return reply.code(422).send({code:'COGS_VALIDATION_ERROR',
      message:'স্টক খরচের তথ্য সঠিক নয়'});
  if(['23505','23514','23503','42501'].includes((error as {code?:string})?.code??''))
    return reply.code(409).send({code:'COGS_EVIDENCE_CONFLICT',
      message:'স্টকের খরচের প্রমাণ ও বর্তমান অবস্থা মেলেনি'});
  throw error;
}

type CostLine={id:string;product_id:string|null;track_stock:boolean|null;
  physical_base:string};
type StockEvent={stock_movement_id:string;invoice_line_id:string;product_id:string;
  handover_line_id:string|null;physical_base:string;valuation_version:string;
  cost_minor:string|null;unknown_reason:string|null;source_evidence:CogsSource[];
  unit_code:CogsCostSnapshot['unitCode'];
  on_hand_before:string;on_hand_after:string;asset_before:string;asset_after:string;
  unknown_before:string;unknown_after:string};
const unknownReasons=new Set<CogsUnknownReason>([
  'LEGACY_NO_IMMUTABLE_SNAPSHOT','UNVERIFIED_OPENING','MIXED_UNKNOWN_STOCK',
  'MISSING_RECEIPT_PROVENANCE','MISSING_COST_EVIDENCE',
  'NONTRACKED_OR_SERVICE','INCOMPLETE_LINE_COVERAGE','STALE_SOURCE_VERSION'
]);
function sourceSnapshot(shopId:string,invoiceId:string,evt:StockEvent):CogsCostSnapshot{
  const reason=evt.unknown_reason&&unknownReasons.has(evt.unknown_reason as CogsUnknownReason)
    ?evt.unknown_reason as CogsUnknownReason:'MISSING_COST_EVIDENCE';
  return {
    shopId,invoiceId,invoiceLineId:evt.invoice_line_id,productId:evt.product_id,
    recognition:evt.handover_line_id?'PHYSICAL_HANDOVER':'IMMEDIATE_SALE',
    stockExitEventId:evt.stock_movement_id,recognizedBaseUnits:(-BigInt(evt.physical_base)).toString(),
    unitCode:evt.unit_code,costMethod:'MOVING_WAC_V1',
    costMinor:evt.cost_minor,unknownCostReason:evt.cost_minor!==null?null:reason,
    sourceValuationVersion:evt.valuation_version,sourceEvidence:evt.source_evidence,
    wacBefore:evt.unknown_before==='0'&&BigInt(evt.on_hand_before)>0n
      ?{numeratorMinor:evt.asset_before,denominatorBaseUnits:evt.on_hand_before}:null,
    wacAfter:evt.unknown_after==='0'&&BigInt(evt.on_hand_after)>0n
      ?{numeratorMinor:evt.asset_after,denominatorBaseUnits:evt.on_hand_after}:null,
    immutable:true
  };
}

export function registerCogsEvidenceRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/retail/cogs/historical-branch-valuation',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    try{
      const {shopId}=params.parse(request.params),actor=await owner(request,shopId);
      const {branchId,productId,through}=z.strictObject({branchId:z.uuid(),productId:z.uuid(),through:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)}).parse(request.query);
      const result=await scopedTx(shopId,async tx=>{
        await enforceOwnerInTx(tx,shopId,actor.id);
        const installed=await tx.query<{ready:boolean}>("SELECT to_regclass('public.location_stock_events') IS NOT NULL AND to_regclass('public.g16_shop_authority') IS NOT NULL AS ready");
        if(!installed.rows[0]?.ready)throw new CogsHttpError(409,'G16_LOCATION_SCHEMA_PENDING','Location evidence unavailable');
        return loadHistoricalBranchProductValuation(tx,shopId,branchId,productId,through);
      },{isolation:'REPEATABLE READ',readOnly:true});
      if(!result)return reply.code(404).send({code:'BRANCH_OR_PRODUCT_NOT_FOUND'});
      return reply.header('Cache-Control','private, no-store').send(result);
    }catch(error){
      if(error instanceof Error&&error.message==='COGS_HISTORICAL_FUTURE_DATE')return reply.code(422).send({code:error.message});
      return failure(reply,error);
    }
  });
  app.get('/api/shops/:shopId/retail/cogs/historical-shop-valuation',
    {config:{rateLimit:{max:3,timeWindow:'1 minute'}}},async(request,reply)=>{
    try{
      const {shopId}=params.parse(request.params),actor=await owner(request,shopId);
      const {through}=z.strictObject({through:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)}).parse(request.query);
      const result=await scopedTx(shopId,async tx=>{
        await enforceOwnerInTx(tx,shopId,actor.id);
        return loadHistoricalShopValuation(tx,shopId,through);
      },{isolation:'REPEATABLE READ',readOnly:true});
      return reply.header('Cache-Control','private, no-store').send(result);
    }catch(error){
      if(error instanceof Error&&error.message==='COGS_HISTORICAL_FUTURE_DATE')return reply.code(422).send({code:error.message});
      if(error instanceof Error&&error.message==='COGS_HISTORICAL_COHORT_DRIFT')return reply.code(409).send({code:error.message});
      return failure(reply,error);
    }
  });
  app.get('/api/shops/:shopId/retail/cogs/historical-valuation',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    try{
      const {shopId}=params.parse(request.params),actor=await owner(request,shopId);
      const {productId,through}=z.strictObject({productId:z.uuid(),through:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)}).parse(request.query);
      const result=await scopedTx(shopId,async tx=>{
        await enforceOwnerInTx(tx,shopId,actor.id);
        return loadHistoricalProductValuation(tx,shopId,productId,through);
      },{isolation:'REPEATABLE READ',readOnly:true});
      if(!result)return reply.code(404).send({code:'PRODUCT_NOT_FOUND'});
      return reply.header('Cache-Control','private, no-store').send(result);
    }catch(error){
      if(error instanceof Error&&error.message==='COGS_HISTORICAL_FUTURE_DATE')return reply.code(422).send({code:error.message});
      return failure(reply,error);
    }
  });
  // Read-only source audit. An original receipt proves acquisition, but never
  // silently certifies exact sale-lot attribution or supplier-return WAC.
  app.get('/api/shops/:shopId/retail/cogs/physical-evidence',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    try{
      const {shopId}=params.parse(request.params),actor=await owner(request,shopId);
      const {productId,limit}=physicalProofQuery.parse(request.query);
      return scopedTx(shopId,async tx=>{
        await enforceOwnerInTx(tx,shopId,actor.id);
        const proof=await loadPhysicalCogsEvidence(tx,shopId,productId,limit);
         const pharmacySaleCost=await loadPharmacySaleCostProof(tx,shopId,productId,proof.events);
         return {...proof,pharmacySaleCost};
      },{isolation:'REPEATABLE READ',readOnly:true});
    }catch(error){return failure(reply,error);}
  });
  // Read-only, source-backed grouped margin. Existing stock/money writers remain
  // authoritative. The scan is bounded to 1000 invoices / past 180 Dhaka days.
  app.get('/api/shops/:shopId/retail/cogs/verified-daily-monthly',
    {config:{rateLimit:{max:3,timeWindow:'1 minute'}}},async(request,reply)=>{
    try{
      const {shopId}=params.parse(request.params),actor=await owner(request,shopId);
      const query=dailyMonthlyQuery.parse(request.query);
      const report=await scopedTx(shopId,async tx=>{
        await enforceOwnerInTx(tx,shopId,actor.id);
        return loadVerifiedDailyMonthlyMargins(tx,shopId,query.days as 30|60|90|180);
      },{isolation:'REPEATABLE READ',readOnly:true});
      if(query.format==='json')return report;
      if(report.reportState!=='COMPLETE_SCAN')
        return reply.code(409).send({code:'RI06_SOURCE_SCAN_TOO_LARGE',
          message:'নিরাপদ ১৮০ দিনের স্ক্যান সীমা অতিক্রম করেছে; সম্পূর্ণ রপ্তানি সম্ভব নয়'});
      const granularity=query.format==='daily-csv'?'DAILY':'MONTHLY';
      reply.header('Content-Type','text/csv; charset=utf-8');
      reply.header('Content-Disposition',
        'attachment; filename="verified-gross-margin-'+granularity.toLowerCase()+'-'+
          report.asOfDhakaDate+'.csv"');
      reply.header('Cache-Control','private, no-store');
      return serializeVerifiedMarginsCsv(report,granularity);
    }catch(error){
      if(error instanceof Error&&error.message.startsWith('RI06_'))
        return reply.code(409).send({code:'RI06_UNVERIFIED_EVIDENCE',
          message:'অসম্পূর্ণ বা অসংগত মূল তথ্যের কারণে রিপোর্ট দেখানো যাচ্ছে না'});
      return failure(reply,error);
    }
  });
  app.get('/api/shops/:shopId/retail/cogs/verified-margin-comparison',
    {config:{rateLimit:{max:3,timeWindow:'1 minute'}}},async(request,reply)=>{
    try{
      const {shopId}=params.parse(request.params),actor=await owner(request,shopId);
      return scopedTx(shopId,async tx=>{
        await enforceOwnerInTx(tx,shopId,actor.id);
        return loadVerifiedMarginComparisons(tx,shopId);
      },{isolation:'REPEATABLE READ',readOnly:true});
    }catch(error){
      if(error instanceof Error&&error.message.startsWith('RI06_'))
        return reply.code(409).send({code:'RI06_UNVERIFIED_EVIDENCE',
          message:'অসম্পূর্ণ বা অসংগত হিসাবের কারণে তুলনা দেখানো যাচ্ছে না'});
      return failure(reply,error);
    }
  });
  app.get('/api/shops/:shopId/retail/cogs/verified-margin',async(request,reply)=>{
    try{
      const {shopId}=params.parse(request.params),actor=await owner(request,shopId);
      const {days,page,limit}=marginQuery.parse(request.query);
      return scopedTx(shopId,async tx=>{
        await enforceOwnerInTx(tx,shopId,actor.id);
        return loadVerifiedMarginPage(tx,shopId,days,page,limit);
      },{isolation:'REPEATABLE READ',readOnly:true});
    }catch(error){
      if(error instanceof Error&&error.message.startsWith('RI06_'))
        return reply.code(409).send({code:'RI06_UNVERIFIED_EVIDENCE',
          message:'অসম্পূর্ণ বা অসংগত হিসাবের কারণে লাভ দেখানো যাচ্ছে না'});
      return failure(reply,error);
    }
  });
  app.get('/api/shops/:shopId/retail/cogs/coverage',async(request,reply)=>{
    try{
      const {shopId}=params.parse(request.params);
      const actor=await owner(request,shopId),{page,limit}=listQuery.parse(request.query);
      return scopedTx(shopId,async tx=>{
        await enforceOwnerInTx(tx,shopId,actor.id);
        const items=await tx.query(`
          SELECT p.id,p.name,p.unit_code,
            p.stock_on_hand::text AS on_hand_base,
            v.on_hand_base::text AS valued_on_hand_base,
            v.unknown_base::text AS unknown_base,
            v.known_asset_minor::text AS known_asset_minor,
            v.version::text AS version,
            (EXISTS(SELECT 1 FROM cogs_opening_evidence o
                WHERE o.shop_id=p.shop_id AND o.product_id=p.id)
              OR EXISTS(SELECT 1 FROM cogs_stock_events e
                WHERE e.shop_id=p.shop_id AND e.product_id=p.id
                  AND e.kind='PURCHASE' AND e.source_purchase_receipt_line_id IS NOT NULL))
              AS has_source
          FROM catalog_products p
          LEFT JOIN cogs_product_valuations v ON v.shop_id=p.shop_id AND v.product_id=p.id
          WHERE p.shop_id=$1 AND p.track_stock=true
          ORDER BY p.active DESC,p.name,p.id LIMIT $2 OFFSET $3`,
          [shopId,limit,(page-1)*limit]);
        const total=await tx.query<{count:string}>(
          'SELECT count(*)::text AS count FROM catalog_products WHERE shop_id=$1 AND track_stock=true',
          [shopId]);
        return {page,limit,total:total.rows[0].count,
          verifiedProfit:false,items:items.rows.map(row=>{
            const known=row.unknown_base==='0'&&
              row.valued_on_hand_base===row.on_hand_base&&row.has_source;
            return {
              productId:row.id,name:row.name,unitCode:row.unit_code,
              onHandBase:row.on_hand_base,valuedOnHandBase:row.valued_on_hand_base,
              coverage:known?'KNOWN':'UNKNOWN',
              unknownBase:row.unknown_base??row.on_hand_base,
              knownAssetMinor:known?row.known_asset_minor:null,
              version:row.version??null,
              canApproveOpening:!row.has_source&&row.known_asset_minor===null||
                (!row.has_source&&row.known_asset_minor==='0'),
              reason:known?null:'প্রমাণিত opening cost বা goods receipt-এর সম্পূর্ণ ভিত্তি অনুপস্থিত'
            };
          })};
      },{isolation:'REPEATABLE READ',readOnly:true});
    }catch(error){return failure(reply,error);}
  });
  app.post('/api/shops/:shopId/retail/cogs/opening-evidence',
    {config:{rateLimit:{max:12,timeWindow:'1 hour'}}},async(request,reply)=>{
    try{
      const {shopId}=params.parse(request.params),actor=await owner(request,shopId);
      const data=opening.parse(request.body);
      const result=await scopedTx(shopId,async tx=>{
        await enforceOwnerInTx(tx,shopId,actor.id);
        const inserted=await tx.query<{id:string;recorded_at:Date}>(
          `INSERT INTO cogs_opening_evidence
           (shop_id,product_id,physical_base,approved_asset_minor,evidence_reference,approved_by)
           VALUES($1,$2,$3,$4,$5,$6) RETURNING id,recorded_at`,
          [shopId,data.productId,data.physicalBaseUnits,data.approvedAssetMinor,
           data.evidenceReference,actor.id]);
        await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
          VALUES($1,$2,'COGS_OPENING_EVIDENCE_APPROVED',$3,$4)`,
          [shopId,actor.id,inserted.rows[0].id,{
            productId:data.productId,physicalBase:data.physicalBaseUnits,
            assetMinor:data.approvedAssetMinor}]);
        return {openingEvidenceId:inserted.rows[0].id,
          recordedAt:inserted.rows[0].recorded_at,physicalStockChanged:false,
          moneyPosted:false};
      });
      return reply.code(201).send(result);
    }catch(error){return failure(reply,error);}
  });
  app.get('/api/shops/:shopId/retail/cogs/invoices/:invoiceId',async(request,reply)=>{
    try{
      const {shopId,invoiceId}=invoiceParams.parse(request.params);
      const actor=await owner(request,shopId);
      return scopedTx(shopId,async tx=>{
        await enforceOwnerInTx(tx,shopId,actor.id);
        const invoice=await tx.query('SELECT status,tracked_order FROM invoices WHERE shop_id=$1 AND id=$2',
          [shopId,invoiceId]);
        if(invoice.rowCount===0)
          throw new CogsHttpError(404,'INVOICE_NOT_FOUND','বিল পাওয়া যায়নি');
        const lines=await tx.query<CostLine>(`
          SELECT l.id,l.product_id,p.track_stock,
            COALESCE(-SUM(m.delta_pieces) FILTER(WHERE m.kind='SALE'),0)::text AS physical_base
          FROM invoice_lines l
          LEFT JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
          LEFT JOIN stock_movements m ON m.shop_id=l.shop_id AND m.invoice_line_id=l.id
             AND m.kind='SALE'
          WHERE l.shop_id=$1 AND l.invoice_id=$2
          GROUP BY l.id,l.product_id,p.track_stock ORDER BY l.line_no,l.id`,
          [shopId,invoiceId]);
        const events=await tx.query<StockEvent>(`
          SELECT e.stock_movement_id,e.invoice_line_id,e.product_id,
            m.handover_line_id,e.physical_base::text,e.valuation_version::text,
            e.cost_minor::text,e.unknown_reason,e.source_evidence,p.unit_code,
            e.on_hand_before::text,e.on_hand_after::text,e.asset_before::text,
            e.asset_after::text,e.unknown_before::text,e.unknown_after::text
          FROM cogs_stock_events e
          JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
          JOIN invoice_lines l ON l.shop_id=e.shop_id AND l.id=e.invoice_line_id
          JOIN catalog_products p ON p.shop_id=e.shop_id AND p.id=e.product_id
          WHERE e.shop_id=$1 AND l.invoice_id=$2 AND e.kind='SALE'
          ORDER BY e.recorded_at,e.id`,[shopId,invoiceId]);
        const grouped=new Map<string,CogsCostSnapshot[]>();
        for(const event of events.rows){
          const list=grouped.get(event.invoice_line_id)??[];
          list.push(sourceSnapshot(shopId,invoiceId,event));
          grouped.set(event.invoice_line_id,list);
        }
        const preview: CogsPreviewLineRecord[]=lines.rows.map(line=>({
          shopId,invoiceId,invoiceLineId:line.id,productId:line.product_id,
          trackedStock:line.track_stock===true,
          physicalExitedBaseUnits:line.physical_base,
          immutableSnapshots:grouped.get(line.id)??[]
        }));
        const original=buildCogsCostPreview({shopId,invoiceId,
          actor:{shopId,role:'OWNER'}},preview);
        // Return recognition is a different physical event. Do not silently
        // label original stock exit cost as NET COGS after a partial return.
        const immediateRefund=invoice.rows[0].status==='REFUNDED'&&invoice.rows[0].tracked_order===false;
        const certifiedImmediateRefund=immediateRefund&&(await verifiedImmediateRefundInvoices(tx,shopId,[invoiceId])).has(invoiceId);
        const returned=await tx.query<{
          returned_minor:string;physical_events:string;matched_events:string;known_events:string
        }>(`
          SELECT COALESCE(SUM(e.cost_minor),0)::text AS returned_minor,
            COUNT(*)::text AS physical_events,COUNT(e.id)::text AS matched_events,
            COUNT(e.cost_minor) FILTER(WHERE e.unknown_before=0 AND e.unknown_after=0 AND e.unknown_reason IS NULL
              AND e.asset_after-e.asset_before=e.cost_minor AND e.physical_base=m.delta_pieces AND m.delta_pieces>0)::text AS known_events
          FROM stock_movements m
          LEFT JOIN cogs_stock_events e ON e.shop_id=m.shop_id
            AND e.stock_movement_id=m.id AND e.kind=m.kind AND e.product_id=m.product_id
            AND e.invoice_line_id=m.invoice_line_id AND e.physical_base=m.delta_pieces
            AND e.on_hand_before=m.before_pieces AND e.on_hand_after=m.after_pieces
            AND e.unknown_before=0 AND e.unknown_after=0 AND e.unknown_reason IS NULL
            AND m.delta_pieces>0 AND e.asset_after-e.asset_before=e.cost_minor
          WHERE m.shop_id=$1 AND m.kind IN('RETURN','REFUND')
            AND m.invoice_line_id IN (
              SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2
            )`,[shopId,invoiceId]);
        const returnedRow=returned.rows[0];
        const returnCovered=(!immediateRefund||certifiedImmediateRefund)&&returnedRow.physical_events===returnedRow.matched_events
          &&returnedRow.physical_events===returnedRow.known_events
          &&(original.originalPhysicalExitCostMinor===null||BigInt(returnedRow.returned_minor)<=BigInt(original.originalPhysicalExitCostMinor));
        const recovered=returnCovered?returnedRow.returned_minor:null;
        const net=original.originalPhysicalExitCostMinor!==null && recovered!==null
          && BigInt(original.originalPhysicalExitCostMinor)>=BigInt(recovered)
          ?(BigInt(original.originalPhysicalExitCostMinor)-BigInt(recovered)).toString():null;
        return {...original,invoiceStatus:invoice.rows[0].status,
          physicalReturnCostRecoveredMinor:recovered,
          netPhysicalCogsMinor:net,
          displayScope:'STOCK_EXIT_AND_PHYSICAL_RESTOCK_ONLY',
          verifiedProfit:false as const};
      },{isolation:'REPEATABLE READ',readOnly:true});
    }catch(error){return failure(reply,error);}
  });
}
