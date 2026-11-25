/**
 * Original G16/G10 Warranty Exchange HTTP orchestration. No independent stock,
 * payment, refund or EMI writer: a single owner-scoped db transaction invokes
 * the existing source compositors and stores a recovery receipt atomically.
 */
import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {shopActor,cookieName,sessionTokenHash,type ShopActor} from './auth.js';
import {scopedTx} from './db.js';
import {readG16WarrantyReplacementPreflightTx} from './commerce/exchange-g16-warranty-preflight.js';
import {composeG16FundedWarrantyNoCashTx} from './commerce/exchange-g16-warranty-funded-composer.js';
import {composeG16ZeroBackedWarrantyExchangeTx} from './commerce/exchange-g16-warranty-zero-backed-composer.js';
import {g16WarrantyScenario,assertG16WarrantyFinancialWitness}
 from './commerce/exchange-g16-warranty-financial-witness.js';

const uuid=z.string().uuid(),key=z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);
const money=z.string().regex(/^(0|[1-9][0-9]*)$/);
const positiveMoney=z.string().regex(/^[1-9][0-9]*$/);
const parameters=z.strictObject({shopId:uuid,claimId:uuid});
const quoteWitness=z.strictObject({
 returnedCreditMinor:money,originalPriorRemainingDueMinor:money,
 originalDueReleasedMinor:money,originalRemainingDueAfterMinor:money,
 refundablePaidBackingMinor:money,internalCreditPossibleMinor:money,
 physicalRefundPossibleMinor:money,replacementTotalMinor:positiveMoney
});
const emiTerms=z.strictObject({
 frequency:z.enum(['WEEKLY','MONTHLY']),
 firstDueOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
 installmentCount:z.number().int().min(1).max(120)
});
const note=z.string().trim().min(12).max(300);
const originalEmi=z.discriminatedUnion('action',[
 z.strictObject({action:z.literal('NONE')}),
 z.strictObject({action:z.literal('CANCEL'),planId:uuid,reason:note}),
 z.strictObject({action:z.literal('RESCHEDULE'),planId:uuid,terms:emiTerms,reason:note})
]);
const actualCollection=z.strictObject({
 amountMinor:positiveMoney,method:z.enum(['CASH','MANUAL_BANK','MANUAL_MOBILE']),
 receivedOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
 reference:z.string().trim().min(8).max(160),branchId:uuid,
 cashShiftId:uuid.optional(),ownerConfirmedActuallyReceived:z.literal(true)
});
const bodySchema=z.strictObject({
 replacementSerialNumber:z.string().trim().min(4).max(120),
 sourceLocationId:uuid,
 scenario:z.enum(['EQUAL','UPGRADE','DOWNGRADE']),
 customerAgreedSubstituteOrUpgrade:z.literal(true).optional(),
 expectedFinancialPosition:quoteWitness,
 expectedOriginalEmiRevision:z.number().int().min(1).nullable(),
 originalEmi,
 replacementEmi:z.strictObject({terms:emiTerms,reason:note}).optional(),
 actualNewCollection:actualCollection.optional(),
 originalReturnReason:note,resolutionNote:note,
 ownerConfirmedExactTerms:z.literal(true)
});
type ExchangeBody=z.infer<typeof bodySchema>;
type StoredReceipt={
 claimId:string;requestKey:string;scenario:string;
 originalInvoiceId:string;replacementInvoiceId:string;
 originalReturnId:string;replacementSerialUnitId:string;
 warrantyResolutionEventId:string;physicalRefundMinor:string;
 internalCreditMinor:string;replacementRemainingDueMinor:string;
 originalRemainingDueMinor:string;originalEmiPlanId:string|null;
 replacementEmiPlanId:string|null;createdAt:string
};
type Dependencies={
 ownerFromRequest:(request:FastifyRequest,shopId:string)=>Promise<ShopActor>;
 recheckWrite:(tx:PoolClient,actor:ShopActor)=>Promise<void>;
 guarded:(reply:FastifyReply,run:()=>Promise<unknown>)=>Promise<unknown>;
 fail:(status:number,code:string,message:string)=>never;
 audit:(tx:PoolClient,actor:ShopActor,action:string,targetId:string,detail:object)=>Promise<void>;
};
const action=(claimId:string)=>'G16_WARRANTY_EXCHANGE_'+claimId;
async function committedReceipt(tx:PoolClient,actor:ShopActor,claimId:string,
 receipt:StoredReceipt|null,keyValue:string):Promise<StoredReceipt|null>{
 if(!receipt||receipt.claimId!==claimId||receipt.requestKey!==keyValue)return null;
 // Never trust cached idempotency JSON in isolation. Verify the original
 // immutable resolved event, physical return and replacement serial delivery.
 const check=await tx.query<{verified:boolean}>(`
 SELECT EXISTS(
   SELECT 1 FROM warranty_claims c
   JOIN warranty_claim_events e ON e.shop_id=c.shop_id AND e.claim_id=c.id
   JOIN invoice_order_partial_returns r ON r.shop_id=c.shop_id
     AND r.warranty_exchange_claim_id=c.id
   JOIN electronics_serial_units u ON u.shop_id=c.shop_id
     AND u.id=$6 AND u.state='DELIVERED'
   JOIN invoice_lines l ON l.shop_id=u.shop_id AND l.id=u.invoice_line_id
   JOIN invoices replacement ON replacement.shop_id=l.shop_id
     AND replacement.id=l.invoice_id
   WHERE c.shop_id=$1 AND c.id=$2 AND c.status='RESOLVED'
     AND e.id=$3 AND e.status='RESOLVED'
     AND e.command_key=$4 AND e.actor_user_id=$5
     AND r.id=$7 AND r.invoice_id=$8
     AND replacement.id=$9 AND replacement.status='POSTED'
 ) AS verified`,[actor.shopId,claimId,receipt.warrantyResolutionEventId,keyValue,
 actor.id,receipt.replacementSerialUnitId,receipt.originalReturnId,
 receipt.originalInvoiceId,receipt.replacementInvoiceId]);
 return check.rows[0]?.verified?receipt:null;
}
async function getReceipt(tx:PoolClient,actor:ShopActor,claimId:string,keyValue:string){
 const row=await tx.query<{response_json:StoredReceipt|null;request_hash:string}>(`
 SELECT response_json,request_hash FROM idempotency_keys
 WHERE shop_id=$1 AND action=$2 AND idem_key=$3`,
 [actor.shopId,action(claimId),keyValue]);
 const value=row.rows[0]?.response_json??null;
 return await committedReceipt(tx,actor,claimId,value,keyValue);
}
export function registerWarrantyExchangeRoutes(app:FastifyInstance,d:Dependencies):void{
 app.get('/api/shops/:shopId/warranty/claims/:claimId/exchange-receipt',
 (request,reply)=>d.guarded(reply,async()=>{
  const {shopId,claimId}=parameters.parse(request.params);
  const actor=await d.ownerFromRequest(request,shopId);
  const requestKey=key.parse(request.headers['idempotency-key']);
  reply.header('cache-control','private, no-store');
  return scopedTx(shopId,async tx=>{
   const receipt=await getReceipt(tx,actor,claimId,requestKey);
   return receipt?{committed:true,receipt}:{committed:false};
  },{readOnly:true});
 }));
 app.post('/api/shops/:shopId/warranty/claims/:claimId/exchange',
 {config:{rateLimit:{max:5,timeWindow:'1 minute'}}},
 (request,reply)=>d.guarded(reply,async()=>{
  const {shopId,claimId}=parameters.parse(request.params);
  const actor=await d.ownerFromRequest(request,shopId);
  const token=request.cookies[cookieName];
  if(!token)d.fail(401,'SESSION_REQUIRED','Owner session is required');
  const requestKey=key.parse(request.headers['idempotency-key']);
  const body=bodySchema.parse(request.body) as ExchangeBody;
  // A physically paid refund needs Agent 3's original CASH drawer/payout
  // executor in this SAME transaction, never a phantom EXCHANGE_CREDIT payout.
  if(body.expectedFinancialPosition.physicalRefundPossibleMinor!=='0')
   d.fail(409,'G16_WARRANTY_CASH_REFUND_EXECUTOR_PENDING',
    'Actual cash refund is not enabled until its original restricted cash executor is certified.');
  const digest=createHash('sha256').update(JSON.stringify({actor:actor.id,claimId,body})).digest('hex');
  reply.header('cache-control','private, no-store');
  const receipt=await scopedTx(shopId,async tx=>{
   await d.recheckWrite(tx,actor);
   await tx.query(`INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash)
    VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
    [shopId,action(claimId),requestKey,digest]);
   const prior=await tx.query<{request_hash:string;response_json:StoredReceipt|null}>(`
    SELECT request_hash,response_json FROM idempotency_keys
    WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE`,
    [shopId,action(claimId),requestKey]);
   if(prior.rows[0]?.request_hash!==digest)
    d.fail(409,'IDEMPOTENCY_MISMATCH','Different exchange request uses the same key');
   const previous=await getReceipt(tx,actor,claimId,requestKey);
   if(previous)return {...previous,replayed:true};
   if(prior.rows[0]?.response_json)
    d.fail(409,'G16_WARRANTY_EXCHANGE_RECEIPT_UNVERIFIED','Original exchange receipt cannot be verified');
   const event=await tx.query(`
    SELECT id FROM warranty_claim_events
    WHERE shop_id=$1 AND claim_id=$2 AND command_key=$3 AND actor_user_id=$4
    AND status='RESOLVED'`,[shopId,claimId,requestKey,actor.id]);
   if(event.rowCount)
    d.fail(409,'G16_WARRANTY_EXCHANGE_RECEIPT_UNVERIFIED','Original completed exchange receipt is missing');
   const preflight=await readG16WarrantyReplacementPreflightTx(
    tx,actor,sessionTokenHash(token),{
      claimId,replacementSerialNumber:body.replacementSerialNumber,
      sourceLocationId:body.sourceLocationId,coveragePolicy:'NEW_SALE_TERMS',
      ...(body.customerAgreedSubstituteOrUpgrade?{customerAgreedSubstituteOrUpgrade:true as const}:{})
    });
   assertG16WarrantyFinancialWitness(preflight.financialPosition,body.expectedFinancialPosition);
   if(g16WarrantyScenario(preflight.financialPosition)!==body.scenario)
    d.fail(409,'G16_WARRANTY_SCENARIO_CHANGED','Price changed; review the latest quote');
   if(preflight.financialPosition.physicalRefundPossibleMinor!=='0')
    d.fail(409,'G16_WARRANTY_CASH_REFUND_EXECUTOR_PENDING','Actual restricted refund is not enabled');
   const paid=BigInt(preflight.financialPosition.refundablePaidBackingMinor);
   const shared={
    claimId,replacementSerialNumber:body.replacementSerialNumber,
    sourceLocationId:body.sourceLocationId,
    ...(body.customerAgreedSubstituteOrUpgrade?{customerAgreedSubstituteOrUpgrade:true as const}:{}),
    expectedFinancialPosition:body.expectedFinancialPosition,
    originalReturnReason:body.originalReturnReason,
    resolutionNote:body.resolutionNote,requestKey
   };
   let result:{
    originalInvoiceId:string;replacementInvoiceId:string;
    originalReturnId:string;replacementSerialUnitId:string;
    warrantyResolutionEventId?:string;newWarrantyResolutionId?:string;
    physicalRefundMinor:string;
    internalMoneyCreditMinor?:string;internalCreditMinor?:string;
    originalRemainingDueMinor:string;replacementRemainingDueMinor:string;
    originalEmiPlanId:string|null;replacementEmiPlanId:string|null;
   };
   if(paid>0n){
    if(body.originalEmi.action!=='CANCEL'||
       body.expectedOriginalEmiRevision===null)
     d.fail(422,'G16_WARRANTY_ORIGINAL_SIGNED_EMI_REQUIRED',
      'Funded exchange requires signed cancellation of the original EMI');
    result=await composeG16FundedWarrantyNoCashTx(tx,actor,sessionTokenHash(token),{
     ...shared,expectedOriginalEmiRevision:body.expectedOriginalEmiRevision,
     originalEmiCancellationReason:body.originalEmi.reason,
     ...(body.replacementEmi?{replacementEmi:body.replacementEmi}:{}),
     ...(body.actualNewCollection?{actualExtraCollection:body.actualNewCollection}:{})
    });
   }else{
    result=await composeG16ZeroBackedWarrantyExchangeTx(tx,actor,sessionTokenHash(token),{
     ...shared,expectedOriginalEmiRevision:body.expectedOriginalEmiRevision,
     originalEmi:body.originalEmi,
     ...(body.replacementEmi?{replacementEmi:body.replacementEmi}:{}),
     ...(body.actualNewCollection?{actualNewCollection:body.actualNewCollection}:{})
    });
   }
   const stored:StoredReceipt={
    claimId,requestKey,scenario:body.scenario,
    originalInvoiceId:result.originalInvoiceId,
    replacementInvoiceId:result.replacementInvoiceId,
    originalReturnId:result.originalReturnId,
    replacementSerialUnitId:result.replacementSerialUnitId,
    warrantyResolutionEventId:result.warrantyResolutionEventId??result.newWarrantyResolutionId??'',
    physicalRefundMinor:result.physicalRefundMinor,
    internalCreditMinor:result.internalCreditMinor??result.internalMoneyCreditMinor??'0',
    originalRemainingDueMinor:result.originalRemainingDueMinor,
    replacementRemainingDueMinor:result.replacementRemainingDueMinor,
    originalEmiPlanId:result.originalEmiPlanId,
    replacementEmiPlanId:result.replacementEmiPlanId,
    createdAt:new Date().toISOString()
   };
   if(!stored.warrantyResolutionEventId)d.fail(409,'G16_WARRANTY_RECEIPT_EVENT_MISSING','Original warranty event receipt missing');
   await d.audit(tx,actor,'G16_WARRANTY_EXCHANGE_COMMITTED',claimId,{
    requestKey,scenario:body.scenario,originalInvoiceId:stored.originalInvoiceId,
    replacementInvoiceId:stored.replacementInvoiceId,
    originalReturnId:stored.originalReturnId,
    warrantyResolutionEventId:stored.warrantyResolutionEventId,
    physicalRefundMinor:stored.physicalRefundMinor,
    internalCreditMinor:stored.internalCreditMinor
   });
   await tx.query(`UPDATE idempotency_keys SET response_json=$4::jsonb
    WHERE shop_id=$1 AND action=$2 AND idem_key=$3`,
    [shopId,action(claimId),requestKey,JSON.stringify(stored)]);
   // Durable success is returned only after scopedTx COMMIT has completed.
   return stored;
  });
  return {committed:true,receipt};
 }));
}
