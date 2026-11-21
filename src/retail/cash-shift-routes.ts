import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,cookieName,sessionTokenHash,type ShopActor} from '../auth.js';
import {g16RuntimeEnabled} from '../branch/g16-immediate-sale.js';
import {g16PrincipalTx,g16BranchTx} from '../branch/g16-common.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {calculateCashShiftReconciliation} from '../../shared/cash-shift-reconciliation.js';
import {registerCashRefundPayoutRoutes} from './cash-refund-payout-routes.js';

const fail=(status:number,code:string,message:string):never=>{
  throw new HttpError(status,code,message);
};
const amount=z.string().regex(/^(?:0|[1-9][0-9]*)$/)
  .refine(raw=>BigInt(raw)<=BigInt(Number.MAX_SAFE_INTEGER),'টাকার পরিমাণ সীমা ছাড়িয়েছে');
const positiveAmount=amount.refine(raw=>BigInt(raw)>0n,'শূন্য টাকা নয়');
const opening=z.strictObject({openingFloatMinor:amount,branchId:z.string().uuid().optional(),handoverFromShiftId:z.string().uuid().optional()});
const closing=z.strictObject({countedCashMinor:amount,closingNote:z.string().trim().min(5).max(300),handoverToUserId:z.string().uuid().optional()});
const adjustment=z.strictObject({
  kind:z.enum(['CASH_TOPUP','CASH_PAID_OUT']),
  amountMinor:positiveAmount,
  reason:z.string().trim().min(5).max(300),
  reference:z.string().trim().min(1).max(120).nullable().default(null)
});
const shopParams=z.object({shopId:z.string().uuid()});
const shiftParams=shopParams.extend({shiftId:z.string().uuid()});
const idemPattern=/^[A-Za-z0-9_-]{16,100}$/;
async function authorize(request:FastifyRequest,shopId:string,write=false):Promise<ShopActor>{
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const actor=await shopActor(request,shopId);
  if(!actor)fail(403,'FORBIDDEN','এই দোকানের শিফট ব্যবহার করার অনুমতি নেই');
  if(write&&!activeSubscription(actor!))fail(403,'SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশন শেষ');
  return actor!;
}
async function recheck(tx:PoolClient,actor:ShopActor,write:boolean){
  const r=await tx.query(`SELECT m.active,m.role,m.invite_revoked_at,
    s.active_until,s.subscription_mode,s.subscription_disabled_at
    FROM shops s JOIN memberships m ON m.shop_id=s.id
    WHERE s.id=$1 AND m.user_id=$2`+(write?' FOR SHARE OF s,m':''),
    [actor.shopId,actor.id]);
  const x=r.rows[0];
  if(!x||!x.active||x.invite_revoked_at||x.role!==actor.role)
    fail(403,'FORBIDDEN','শিফটের অনুমতি আর সক্রিয় নেই');
  if(write&&(x.subscription_disabled_at||
      (x.subscription_mode!=='ONGOING'&&new Date(x.active_until).getTime()<=Date.now())))
    fail(403,'SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশন শেষ');
}
async function resolveActiveShiftBranch(tx:PoolClient,request:FastifyRequest,
  actor:ShopActor,branchId:string|undefined):Promise<string|null>{
  if(!g16RuntimeEnabled()){
    if(branchId)fail(403,'G16_BRANCH_RUNTIME_DISABLED','শাখা নির্বাচন এখন বন্ধ');
    return null;
  }
  const authority=await tx.query<{mode:string}>('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',
    [actor.shopId]);
  if(authority.rows[0]?.mode!=='ACTIVE'){
    if(branchId)fail(409,'G16_BRANCH_NOT_ACTIVE','শাখার Cash Shift এখনও সক্রিয় নয়');
    return null;
  }
  if(!branchId)fail(422,'G16_SHIFT_BRANCH_REQUIRED','ক্যাশ শিফটের শাখা নির্বাচন করুন');
  const token=request.cookies[cookieName];
  if(!token)fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const principal={actor,sessionHash:sessionTokenHash(token!)};
  await g16PrincipalTx(tx,principal);
  await g16BranchTx(tx,principal,branchId!,'SALE');
  return branchId!;
}
async function handoverReady(tx:PoolClient):Promise<boolean>{
  if(!g16RuntimeEnabled())return false;
  const r=await tx.query(`SELECT to_regprocedure('public.g16_offer_cash_shift_handover(uuid,uuid,uuid,text,text,uuid)') IS NOT NULL
    AND to_regprocedure('public.g16_accept_cash_shift_handover(uuid,uuid,uuid,uuid,text,text)') IS NOT NULL
    AND to_regprocedure('public.g16_open_original_cash_shift(uuid,uuid,text,text,uuid,bigint,uuid)') IS NOT NULL
    AND to_regprocedure('public.g16_close_original_cash_shift(uuid,uuid,uuid,text,text,bigint,text,uuid)') IS NOT NULL AS ready`);
  return r.rows[0]?.ready===true;
}
async function handoverReadContext(tx:PoolClient,actor:ShopActor,shift:{id:string;branchId?:string|null;status:string}|null){
  const enabled=g16RuntimeEnabled()&&(await tx.query<{mode:string}>('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[actor.shopId])).rows[0]?.mode==='ACTIVE'&&await handoverReady(tx);
  if(!enabled)return {handoverEnabled:false,pendingHandovers:[],eligibleHandoverReceivers:[],handover:null};
  const visibleBranch=`( $3='OWNER' OR EXISTS(SELECT 1 FROM branch_memberships bm WHERE bm.shop_id=b.shop_id AND bm.branch_id=b.id AND bm.user_id=$2 AND bm.active=true AND bm.revoked_at IS NULL))`;
  const pendingHandovers=(await tx.query(`SELECT o.source_shift_id AS "sourceShiftId",o.branch_id AS "branchId",
     o.counted_minor::text AS "countedMinor",o.offered_at AS "offeredAt"
     FROM g16_cash_shift_handover_offers o JOIN branches b ON b.shop_id=o.shop_id AND b.id=o.branch_id
     WHERE o.shop_id=$1 AND o.receiver_user_id=$2 AND b.active=true AND ${visibleBranch} AND NOT EXISTS(
       SELECT 1 FROM g16_cash_shift_handover_receipts r WHERE r.shop_id=o.shop_id AND r.source_shift_id=o.source_shift_id)
     ORDER BY o.offered_at`,[actor.shopId,actor.id,actor.role])).rows;
  if(!shift?.branchId)return {handoverEnabled:true,pendingHandovers,eligibleHandoverReceivers:[],handover:null};
  const eligibleHandoverReceivers=shift.status==='OPEN'?(await tx.query(`SELECT m.user_id AS "userId",u.display_name AS name
     FROM memberships m JOIN users u ON u.id=m.user_id JOIN branches b ON b.shop_id=m.shop_id AND b.id=$4
     WHERE m.shop_id=$1 AND m.active AND m.invite_revoked_at IS NULL AND b.active AND ${visibleBranch}
     AND (m.role='OWNER' OR (m.role='CASHIER' AND EXISTS(SELECT 1 FROM branch_memberships bm WHERE bm.shop_id=m.shop_id AND bm.branch_id=b.id AND bm.user_id=m.user_id AND bm.active AND bm.revoked_at IS NULL)))
     ORDER BY u.display_name,m.user_id`,[actor.shopId,actor.id,actor.role,shift.branchId])).rows:[];
  const handover=(await tx.query(`SELECT o.source_shift_id AS "sourceShiftId",o.receiver_user_id AS "receiverUserId",
     o.counted_minor::text AS "countedMinor",o.offered_at AS "offeredAt",r.destination_shift_id AS "destinationShiftId",r.accepted_at AS "acceptedAt"
     FROM g16_cash_shift_handover_offers o LEFT JOIN g16_cash_shift_handover_receipts r USING(shop_id,source_shift_id)
     WHERE o.shop_id=$1 AND (o.source_shift_id=$2 OR r.destination_shift_id=$2) ORDER BY o.offered_at DESC LIMIT 2`,[actor.shopId,shift.id])).rows;
  return {handoverEnabled:true,pendingHandovers,eligibleHandoverReceivers,handover};
}
async function originalShiftWrite(tx:PoolClient,request:FastifyRequest,sql:string,params:unknown[]){
  if(!await handoverReady(tx))fail(409,'G16_SHIFT_HANDOVER_UNAVAILABLE','ক্যাশ হস্তান্তর এখনও সক্রিয় নয়');
  const token=request.cookies[cookieName];
  if(!token)fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  try{return await tx.query(sql,[...params,sessionTokenHash(token!)]);}
  catch(e){
    const code=(e as {code?:string}).code;
    if(code==='42501')fail(403,'G16_SHIFT_HANDOVER_DENIED','ক্যাশ হস্তান্তরের অনুমতি নেই');
    if(code==='23505'||code==='23514')fail(409,'G16_SHIFT_HANDOVER_CONFLICT','ক্যাশ হস্তান্তরের তথ্য মিলছে না অথবা ইতিমধ্যে সম্পন্ন হয়েছে');
    throw e;
  }
}
async function audit(tx:PoolClient,actor:ShopActor,action:string,id:string,detail:unknown){
  await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
    VALUES($1,$2,$3,$4,$5::jsonb)`,
    [actor.shopId,actor.id,action,id,JSON.stringify(detail)]);
}
function idempotency(request:FastifyRequest):string{
  const key=request.headers['idempotency-key'];
  if(typeof key!=='string'||!idemPattern.test(key))
    return fail(422,'IDEMPOTENCY_REQUIRED','নিরাপদ Request ID দরকার');
  return key;
}
async function once<T>(tx:PoolClient,shopId:string,action:string,key:string,body:unknown,
  operation:()=>Promise<T>):Promise<T&{replayed:boolean}>{
  const hash=createHash('sha256').update(JSON.stringify({action,body})).digest('hex');
  await tx.query(`INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash)
    VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[shopId,action,key,hash]);
  const existing=await tx.query(`SELECT request_hash,response_json FROM idempotency_keys
    WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE`,[shopId,action,key]);
  if(existing.rows[0]?.request_hash!==hash)
    fail(409,'IDEMPOTENCY_MISMATCH','একই Request ID-তে ভিন্ন তথ্য দেওয়া হয়েছে');
  if(existing.rows[0].response_json)return {...existing.rows[0].response_json,replayed:true};
  const result=await operation();
  await tx.query(`UPDATE idempotency_keys SET response_json=$4::jsonb
    WHERE shop_id=$1 AND action=$2 AND idem_key=$3`,
    [shopId,action,key,JSON.stringify(result)]);
  return {...result,replayed:false};
}
type CashEventTotals={collectedMinor:string;refundedMinor:string;paidOutMinor:string;topupMinor:string;count:string};
async function totals(tx:PoolClient,shopId:string,shiftId:string):Promise<CashEventTotals>{
  const r=await tx.query(`SELECT
    COALESCE(SUM(amount_minor) FILTER(WHERE event_kind IN('CASH_SALE','CASH_COLLECTION')),0)::text AS "collectedMinor",
    COALESCE(SUM(amount_minor) FILTER(WHERE event_kind='CASH_REFUND'),0)::text AS "refundedMinor",
    COALESCE(SUM(amount_minor) FILTER(WHERE event_kind='CASH_PAID_OUT'),0)::text AS "paidOutMinor",
    COALESCE(SUM(amount_minor) FILTER(WHERE event_kind='CASH_TOPUP'),0)::text AS "topupMinor",
    COUNT(*)::text AS count
    FROM cash_drawer_events WHERE shop_id=$1 AND shift_id=$2`,
    [shopId,shiftId]);
  return r.rows[0];
}
function reconcile(openingFloatMinor:string,counts:CashEventTotals,countedCashMinor:string):ReturnType<typeof calculateCashShiftReconciliation>{
  try{return calculateCashShiftReconciliation({
    openingFloatMinor,
    attributedCashCollectedMinor:counts.collectedMinor,
    attributedCashRefundsMinor:counts.refundedMinor,
    attributedCashPaidOutMinor:counts.paidOutMinor,
    recordedDrawerCashInMinor:counts.topupMinor,
    countedCashMinor
  });}
  catch(e){return fail(422,'CASH_SHIFT_TOTAL_INVALID',(e as Error).message);}
}
async function shiftDetail(tx:PoolClient,actor:ShopActor,id:string,lock=false){
  const r=await tx.query(`SELECT id,shop_id AS "shopId",cashier_user_id AS "cashierUserId",
    opened_by AS "openedBy",opened_at AS "openedAt",opening_float_minor::text AS "openingFloatMinor",
    status,closed_at AS "closedAt",closed_by AS "closedBy",closing_note AS "closingNote",
    counted_cash_minor::text AS "countedCashMinor",
    expected_cash_minor::text AS "expectedCashMinor",variance_minor::text AS "varianceMinor",
    collected_cash_minor::text AS "collectedCashMinor",
    cash_refunds_minor::text AS "cashRefundsMinor",
    cash_paid_out_minor::text AS "cashPaidOutMinor",cash_topups_minor::text AS "cashTopupsMinor"
    ${g16RuntimeEnabled()? ',branch_id AS "branchId"':''}
    FROM cash_shifts WHERE shop_id=$1 AND id=$2`+(lock?' FOR UPDATE':''),
    [actor.shopId,id]);
  if(!r.rowCount||(actor.role!=='OWNER'&&r.rows[0].cashierUserId!==actor.id))
    fail(404,'SHIFT_NOT_FOUND','এই শিফট পাওয়া যায়নি');
  const shift=r.rows[0],counts=await totals(tx,actor.shopId,id);
  const expected=shift.status==='CLOSED'
    ?shift.expectedCashMinor:reconcile(shift.openingFloatMinor,counts,'0').expectedCashMinor;
  const supplierEvidence=g16RuntimeEnabled()&&(await tx.query<{ready:boolean}>(
    "SELECT to_regprocedure('public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid)') IS NOT NULL AS ready")).rows[0]?.ready===true;
  const events=await tx.query(`SELECT id,event_kind AS "kind",amount_minor::text AS "amountMinor",
    actor_user_id AS "actorUserId",invoice_payment_id AS "invoicePaymentId",
    reference,reason,recorded_at AS "recordedAt"
    ${supplierEvidence?',supplier_payment_id AS "supplierPaymentId",supplier_refund_receipt_id AS "supplierRefundReceiptId"':''}
    FROM cash_drawer_events WHERE shop_id=$1 AND shift_id=$2
    ORDER BY recorded_at DESC,id DESC LIMIT 100`,[actor.shopId,id]);
  return {shift:{...shift,expectedCashMinor:expected,
    collectedCashMinor:shift.collectedCashMinor??counts.collectedMinor,
    cashRefundsMinor:shift.cashRefundsMinor??counts.refundedMinor,
    cashPaidOutMinor:shift.cashPaidOutMinor??counts.paidOutMinor,
    cashTopupsMinor:shift.cashTopupsMinor??counts.topupMinor,
    eventCount:counts.count},events:events.rows};
}
export function registerCashShiftRoutes(app:FastifyInstance):void{
  registerCashRefundPayoutRoutes(app);
  app.get('/api/shops/:shopId/cash-shifts/current',async request=>{
    const {shopId}=shopParams.parse(request.params),actor=await authorize(request,shopId);
    return scopedTx(shopId,async tx=>{
      await recheck(tx,actor,false);
      const r=await tx.query(`SELECT id FROM cash_shifts WHERE shop_id=$1 AND cashier_user_id=$2
        AND status='OPEN'`,[shopId,actor.id]);
      // A00: expose authoritative ACTIVE mode without guessing from branch count.
      // Runtime OFF must not query an unadmitted G16 schema for legacy shops.
      const current=r.rowCount?await shiftDetail(tx,actor,r.rows[0].id):{shift:null,events:[]};
      if(!g16RuntimeEnabled())return {...current,g16Active:false};
      const authority=await tx.query<{mode:string}>(
        'SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
      const g16Active=authority.rows[0]?.mode==='ACTIVE';
      return {...current,g16Active,...await handoverReadContext(tx,actor,current.shift)};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.get('/api/shops/:shopId/cash-shifts/:shiftId',async request=>{
    const {shopId,shiftId}=shiftParams.parse(request.params),actor=await authorize(request,shopId);
    return scopedTx(shopId,async tx=>{
      await recheck(tx,actor,false);
      const detail=await shiftDetail(tx,actor,shiftId);
      return {...detail,...await handoverReadContext(tx,actor,detail.shift)};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.get('/api/shops/:shopId/cash-shifts',async request=>{
    const {shopId}=shopParams.parse(request.params),actor=await authorize(request,shopId);
    return scopedTx(shopId,async tx=>{
      await recheck(tx,actor,false);
      const r=await tx.query(`SELECT id,cashier_user_id AS "cashierUserId",
        status,opened_at AS "openedAt",closed_at AS "closedAt",
        opening_float_minor::text AS "openingFloatMinor",
        counted_cash_minor::text AS "countedCashMinor",
        expected_cash_minor::text AS "expectedCashMinor",
        variance_minor::text AS "varianceMinor"
        ${g16RuntimeEnabled()? ',branch_id AS "branchId"':''}
        FROM cash_shifts WHERE shop_id=$1 AND ($2::boolean OR cashier_user_id=$3)
        ORDER BY opened_at DESC,id DESC LIMIT 50`,
        [shopId,actor.role==='OWNER',actor.id]);
      return {shifts:r.rows};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/cash-shifts/open',async(request,reply)=>{
    const {shopId}=shopParams.parse(request.params),actor=await authorize(request,shopId,true);
    const body=opening.parse(request.body),key=idempotency(request);
    try{
      const result=await scopedTx(shopId,async tx=>{
        await recheck(tx,actor,true);
        return once(tx,shopId,'CASH_SHIFT_OPEN_'+actor.id,key,body,async()=>{
          const open=await tx.query(`SELECT id FROM cash_shifts WHERE shop_id=$1
            AND cashier_user_id=$2 AND status='OPEN' FOR UPDATE`,[shopId,actor.id]);
          if(open.rowCount)fail(409,'SHIFT_ALREADY_OPEN','আপনার ক্যাশ শিফট আগে থেকেই খোলা আছে');
          const branch=await resolveActiveShiftBranch(tx,request,actor,body.branchId);
          if(!branch&&body.handoverFromShiftId)fail(409,'G16_SHIFT_HANDOVER_UNAVAILABLE','Handover requires ACTIVE branch authority');
          const r=branch
            ?await originalShiftWrite(tx,request,'SELECT * FROM public.g16_open_original_cash_shift($1,$2,$7,$3,$4,$5::bigint,$6)',[shopId,actor.id,actor.role,branch,body.openingFloatMinor,body.handoverFromShiftId??null])
            :await tx.query('INSERT INTO cash_shifts(shop_id,cashier_user_id,opened_by,opening_float_minor) VALUES($1,$2,$2,$3) RETURNING id,opened_at',[shopId,actor.id,body.openingFloatMinor]);
          await audit(tx,actor,'CASH_SHIFT_OPENED',r.rows[0].id,{
            openingFloatMinor:body.openingFloatMinor,branchId:branch,
            attribution:'OWN_DRAWER_ONLY',...(body.handoverFromShiftId?{handoverFromShiftId:body.handoverFromShiftId}:{})});
          return {shiftId:r.rows[0].id,openedAt:r.rows[0].opened_at,
            branchId:branch,openingFloatMinor:body.openingFloatMinor,status:'OPEN',
            ...(body.handoverFromShiftId?{handoverFromShiftId:body.handoverFromShiftId}:{})};
        });
      });
      return reply.code(result.replayed?200:201).send(result);
    }catch(e){
      if((e as {code?:string}).code==='23505')
        fail(409,'SHIFT_ALREADY_OPEN','আপনার ক্যাশ শিফট আগে থেকেই খোলা আছে');
      throw e;
    }
  });
  app.post('/api/shops/:shopId/cash-shifts/:shiftId/adjustments',async(request,reply)=>{
    const {shopId,shiftId}=shiftParams.parse(request.params),actor=await authorize(request,shopId,true);
    if(actor.role!=='OWNER')fail(403,'OWNER_ONLY','শুধু মালিক নগদ সংযোজন বা খরচ রেকর্ড করতে পারবেন');
    const body=adjustment.parse(request.body),key=idempotency(request);
    const result=await scopedTx(shopId,async tx=>{
      await recheck(tx,actor,true);
      return once(tx,shopId,'CASH_SHIFT_ADJUST_'+shiftId,key,body,async()=>{
        const shift=await shiftDetail(tx,actor,shiftId,true);
        if(shift.shift.status!=='OPEN')fail(409,'SHIFT_CLOSED','বন্ধ শিফটে টাকা যোগ/বাদ দেওয়া যাবে না');
        const counts=await totals(tx,shopId,shiftId);
        const expected=reconcile(shift.shift.openingFloatMinor,counts,'0').expectedCashMinor;
        if(body.kind==='CASH_PAID_OUT'&&BigInt(body.amountMinor)>BigInt(expected))
          fail(422,'DRAWER_CASH_SHORT','ড্রয়ারের হিসাবের চেয়ে বেশি নগদ খরচ করা যাবে না');
        const branch= g16RuntimeEnabled()?shift.shift.branchId as string|null:null;
        const activeBranch=g16RuntimeEnabled()&&(await tx.query<{mode:string}>('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId])).rows[0]?.mode==='ACTIVE';
        let r;
        if(activeBranch){
          if(!branch||!(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_adjust_original_cash_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text)') IS NOT NULL AS ready")).rows[0]?.ready)
            fail(409,'G16_DRAWER_ADJUSTMENT_UNAVAILABLE','Original authenticated drawer adjustment is unavailable');
          r=await originalShiftWrite(tx,request,'SELECT * FROM public.g16_adjust_original_cash_drawer($1,$2,$3,$9,$4,$5::bigint,$6,$7,$8)',[shopId,shiftId,actor.id,body.kind,body.amountMinor,body.reason,body.reference,key]);
        }else{
          r=await tx.query(`INSERT INTO cash_drawer_events(
            shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
            amount_minor,reason,reference)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,recorded_at`,
            [shopId,shiftId,shift.shift.cashierUserId,actor.id,body.kind,body.amountMinor,body.reason,body.reference]);
        }
        await audit(tx,actor,'CASH_DRAWER_MANUAL_ADJUSTMENT',r.rows[0].id,{
          shiftId,kind:body.kind,amountMinor:body.amountMinor,reason:body.reason,
          recordedOnly:true,bankEffect:false,expenseEffect:false});
        return {eventId:r.rows[0].id,shiftId,kind:body.kind,amountMinor:body.amountMinor,
          recordedAt:r.rows[0].recorded_at,recordedOnly:true};
      });
    });
    return reply.code(result.replayed?200:201).send(result);
  });
  app.post('/api/shops/:shopId/cash-shifts/:shiftId/close',async(request,reply)=>{
    const {shopId,shiftId}=shiftParams.parse(request.params),actor=await authorize(request,shopId,true);
    const body=closing.parse(request.body),key=idempotency(request);
    const result=await scopedTx(shopId,async tx=>{
      await recheck(tx,actor,true);
      return once(tx,shopId,'CASH_SHIFT_CLOSE_'+shiftId,key,body.handoverToUserId?{...body,actorId:actor.id}:body,async()=>{
        const {shift}=await shiftDetail(tx,actor,shiftId,true);
        if(shift.status!=='OPEN')fail(409,'SHIFT_ALREADY_CLOSED','শিফট আগে থেকেই বন্ধ');
        if(shift.cashierUserId!==actor.id&&actor.role!=='OWNER')
          fail(403,'SHIFT_NOT_YOURS','অন্য ক্যাশিয়ারের শিফট বন্ধ করা যাবে না');
        if(shift.cashierUserId!==actor.id&&body.closingNote.length<8)
          fail(422,'OWNER_OVERRIDE_REASON','অন্যের শিফট বন্ধের পূর্ণ কারণ দিন');
        const counts=await totals(tx,shopId,shiftId);
        const result=reconcile(shift.openingFloatMinor,counts,body.countedCashMinor);
        const activeBranch=g16RuntimeEnabled()&&(await tx.query<{mode:string}>('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId])).rows[0]?.mode==='ACTIVE';
        let r;
        if(activeBranch){
          r=await originalShiftWrite(tx,request,'SELECT * FROM public.g16_close_original_cash_shift($1,$2,$3,$8,$4,$5::bigint,$6,$7)',[shopId,shiftId,actor.id,actor.role,body.countedCashMinor,body.closingNote,body.handoverToUserId??null]);
          const verified=r.rows[0];
          if(!verified||verified.expected_minor!==result.expectedCashMinor||verified.variance_minor!==result.varianceMinor||
             verified.collected_minor!==counts.collectedMinor||verified.refunds_minor!==counts.refundedMinor||verified.paid_out_minor!==counts.paidOutMinor||verified.topup_minor!==counts.topupMinor||verified.event_count!==counts.count)
            fail(409,'G16_SHIFT_CLOSE_EVIDENCE_MISMATCH','Original drawer reconciliation mismatch');
        }else{
          if(body.handoverToUserId)fail(409,'G16_SHIFT_HANDOVER_UNAVAILABLE','Handover requires ACTIVE branch authority');
          r=await tx.query(`UPDATE cash_shifts SET status='CLOSED',closed_at=clock_timestamp(),
          closed_by=$3,closing_note=$4,counted_cash_minor=$5,expected_cash_minor=$6,
          variance_minor=$7,collected_cash_minor=$8,cash_refunds_minor=$9,
          cash_paid_out_minor=$10,cash_topups_minor=$11
          WHERE shop_id=$1 AND id=$2 AND status='OPEN' RETURNING closed_at`,
          [shopId,shiftId,actor.id,body.closingNote,body.countedCashMinor,
            result.expectedCashMinor,result.varianceMinor,counts.collectedMinor,
            counts.refundedMinor,counts.paidOutMinor,counts.topupMinor]);

        }
        if(!r.rowCount)fail(409,'SHIFT_ALREADY_CLOSED','শিফট আগে থেকেই বন্ধ');
        await audit(tx,actor,'CASH_SHIFT_CLOSED',shiftId,{
          cashierUserId:shift.cashierUserId,openingFloatMinor:shift.openingFloatMinor,
          expectedCashMinor:result.expectedCashMinor,countedCashMinor:body.countedCashMinor,
          varianceMinor:result.varianceMinor,closeResult:result.result,
          note:body.closingNote,sourceEvents:counts.count,
          ...(body.handoverToUserId?{handoverToUserId:body.handoverToUserId}:{})});
        return {shiftId,status:'CLOSED',closedAt:r.rows[0].closed_at,
          ...result,collectedMinor:counts.collectedMinor,refundsMinor:counts.refundedMinor,
          paidOutMinor:counts.paidOutMinor,topupMinor:counts.topupMinor,
          eventCount:counts.count,...(body.handoverToUserId?{handoverToUserId:body.handoverToUserId}:{})};
      });
    });
    return reply.code(result.replayed?200:201).send(result);
  });
}
