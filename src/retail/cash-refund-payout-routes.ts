import {createHash} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,sessionTokenHash,cookieName,type ShopActor} from '../auth.js';
import {scopedTx,scopedCashRefundTx} from '../db.js';
import {HttpError} from '../http-error.js';

const uuid=z.string().uuid();
const params=z.strictObject({shopId:uuid,shiftId:uuid});
const shopParams=z.strictObject({shopId:uuid});
const amount=z.string().regex(/^[1-9]\d*$/)
  .refine(s=>/^[1-9]\d*$/.test(s)&&BigInt(s)<=BigInt(Number.MAX_SAFE_INTEGER),
    'Amount is outside safe poisha range');
const input=z.strictObject({
  refundRecordId:uuid,amountMinor:amount,confirmed:z.literal(true),
  reason:z.string().trim().min(5).max(300),
  reference:z.string().trim().min(1).max(120).nullable().default(null)
});
const keyPattern=/^[A-Za-z0-9_-]{16,100}$/;
type PayoutRow={payout_id:string;event_id:string;paid_at:Date};
const fail=(status:number,code:string,message:string):never=>{throw new HttpError(status,code,message);};
async function ownerActor(request:FastifyRequest,shopId:string,write:boolean):Promise<ShopActor>{
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const actor=await shopActor(request,shopId);
  if(!actor||actor.role!=='OWNER')fail(403,'OWNER_ONLY','শুধু দোকানের মালিক নগদ রিফান্ড নিশ্চিত করতে পারবেন');
  if(write&&!activeSubscription(actor!))fail(403,'SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশন শেষ');
  return actor!;
}
function errorToHttp(error:unknown):never{
  const code=(error as {code?:string})?.code;
  if(code==='23505')fail(409,'CASH_REFUND_ALREADY_PAID','এই রিফান্ড ইতিমধ্যে নগদে দেওয়া হয়েছে');
  if(code==='23514')fail(409,'CASH_REFUND_NOT_ELIGIBLE','রিফান্ড, শিফট বা নগদের হিসাব যাচাই করা যায়নি');
  if(code==='23503')fail(422,'INVALID_REFUND_SOURCE','অন্য দোকানের বা অনুপস্থিত রিফান্ড');
  if(code==='42501')fail(403,'OWNER_ONLY','শুধু অনুমোদিত মালিক পারবেন');
  if(code==='CASH_REFUND_EXECUTOR_UNAVAILABLE')
    fail(503,'CASH_REFUND_UNAVAILABLE','নিরাপদ নগদ রিফান্ড সংযোগ প্রস্তুত নেই');
  throw error;
}
/** Registered by the existing G03 Cash Shift route module. No app.ts edits. */
export function registerCashRefundPayoutRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/cash-refunds/physical-status',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await ownerActor(request,shopId,false);
    return scopedTx(shopId,async tx=>{
      const member=await tx.query(
        "SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 AND role='OWNER' AND active=true AND invite_revoked_at IS NULL",
        [shopId,actor.id]);
      if(!member.rowCount)fail(403,'OWNER_ONLY','অনুমতি আর সক্রিয় নেই');
      const r=await tx.query(
        "SELECT r.id AS \"refundRecordId\",r.invoice_id AS \"invoiceId\",i.invoice_no AS \"invoiceNo\",r.amount_minor::text AS \"amountMinor\",r.method,r.recorded_at AS \"recordedAt\",p.id AS \"payoutId\",p.shift_id AS \"paidShiftId\",p.physically_disbursed_at AS \"paidAt\" "+
        "FROM refund_records r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id "+
        "LEFT JOIN cash_refund_payouts p ON p.shop_id=r.shop_id AND p.refund_record_id=r.id "+
        "WHERE r.shop_id=$1 AND r.method='CASH' ORDER BY r.recorded_at DESC,r.id DESC LIMIT 100",
        [shopId]);
      return {refunds:r.rows.map(x=>({...x,recordedOnly:true,
        cashPhysicallyDisbursed:x.payoutId!==null})),bankSettlementVerified:false};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/cash-shifts/:shiftId/refund-payouts',
    {config:{rateLimit:{max:12,timeWindow:'1 hour'}}},async(request,reply)=>{
      const {shopId,shiftId}=params.parse(request.params);
      const actor=await ownerActor(request,shopId,true);
      const body=input.parse(request.body);
      const key=request.headers['idempotency-key'];
      if(typeof key!=='string'||!keyPattern.test(key))
        fail(422,'IDEMPOTENCY_REQUIRED','নিরাপদ অনুরোধ আইডি প্রয়োজন');
      const fingerprint=createHash('sha256')
        .update(JSON.stringify({shopId,shiftId,actorId:actor.id,body})).digest('hex');
      try{
        const result=await scopedCashRefundTx(shopId,async tx=>{
          // Recheck owner and mutable subscription within the same financial transaction.
          // SECURITY DEFINER lock helper is granted only to the executor role;
          // avoids giving the payout login direct control of shop membership.
          const ready=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_assert_cash_refund_principal(uuid,uuid,text,uuid,uuid)') IS NOT NULL AS ready")).rows[0]?.ready===true;
          if(ready){
            const token=request.cookies[cookieName];
            if(!token)fail(401,'NOT_AUTHENTICATED','লগইন করুন');
            const sessionHash=sessionTokenHash(token!);
            await tx.query('SELECT public.g16_assert_cash_refund_principal($1,$2,$3,NULL,NULL)',[shopId,actor.id,sessionHash]);
            await tx.query("SELECT set_config('app.g16_cash_refund_session_hash',$1,true)",[sessionHash]);
          }else await tx.query('SELECT assert_cash_refund_owner($1,$2)',[shopId,actor.id]);
          const action='CASH_REFUND_PHYSICAL_DISBURSE';
          await tx.query(
            'INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
            [shopId,action,key,fingerprint]);
          const previous=await tx.query<{request_hash:string;response_json:Record<string,unknown>|null}>(
            'SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',
            [shopId,action,key]);
          if(previous.rows[0]?.request_hash!==fingerprint)
            fail(409,'IDEMPOTENCY_MISMATCH','এই অনুরোধ আইডিতে আগের থেকে ভিন্ন তথ্য রয়েছে');
          if(previous.rows[0].response_json)return {...previous.rows[0].response_json,replayed:true};
          // The SQL function serializes source refund then OPEN shift, inserts
          // payout + drawer event + audit, all inside this scoped transaction.
          const payout=await tx.query<PayoutRow>(
            'SELECT payout_id,event_id,paid_at FROM confirm_physical_cash_refund($1,$2,$3,$4,$5,$6,$7)',
            [shopId,body.refundRecordId,shiftId,actor.id,body.amountMinor,body.reason,body.reference]);
          if(payout.rowCount!==1)fail(500,'PAYOUT_NOT_POSTED','নগদ প্রদান সংরক্ষিত হয়নি');
          const x=payout.rows[0];
          const output={payoutId:x.payout_id,drawerEventId:x.event_id,shiftId,
            refundRecordId:body.refundRecordId,amountMinor:body.amountMinor,method:'CASH' as const,
            physicallyDisbursedAt:new Date(x.paid_at).toISOString(),
            cashPhysicallyDisbursed:true,originalRefundRecordedOnly:true,
            bankSettlementVerified:false,expensePosted:false};
          await tx.query(
            'UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',
            [shopId,action,key,JSON.stringify(output)]);
          return {...output,replayed:false};
        });
        return reply.code(result.replayed?200:201).send(result);
      }catch(e){return errorToHttp(e);}
    });
}
