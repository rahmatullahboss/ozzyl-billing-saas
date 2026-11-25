/**
 * Genuine G16 funded downgrade: execute the ORIGINAL 038 physical CASH payout,
 * original drawer append, and original 103 G10 cash-split link on the SAME
 * authenticated ozzyl_app PoolClient used for return, serial, G10 and EMI.
 * No detached payout connection; owner-signed physical disbursement required.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import type {G16FundedSettlementPlan} from './exchange-g16-funded-downgrade-contract.js';
import {G16FundedDowngradeError} from './exchange-g16-funded-downgrade-contract.js';

export type G16ActualCashDisbursement=Readonly<{
 cashShiftId:string;
 reason:string;
 reference:string;
 ownerConfirmedPhysicallyDisbursed:true;
}>;
type Receipt={
 cashRefundId:string;physicalPayoutId:string;drawerEventId:string;
 cashShiftId:string;physicalCashRefundMinor:number|string;
 internalCreditMinor:number|string;cashPhysicallyDisbursed:boolean;
 postingAllowed:boolean;commitCertified:boolean;
};
const deny=(code:string):never=>{throw new G16FundedDowngradeError(code);};
export async function executeG16Original038CashSplitTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,
 plan:G16FundedSettlementPlan,source:Readonly<{
 claimId:string;originalReturnId:string;originalRefundId:string;
 originalInternalAllocationId:string;observedAuthorityEpoch:string;
 cashRefundId:string|null
 }>,
 payout:G16ActualCashDisbursement
){
 if(actor.role!=='OWNER'||!sessionHash||sessionHash.length<16||
   plan.physicalCashRefundMinor==='0'||!source.cashRefundId||
   !source.originalRefundId||!source.originalInternalAllocationId||
   !payout||payout.ownerConfirmedPhysicallyDisbursed!==true||
   !/^[0-9a-f-]{36}$/i.test(payout.cashShiftId)||
   payout.reason?.trim().length<12||payout.reason.length>300||
   payout.reference?.trim().length<8||payout.reference.length>120||
   !/^[1-9][0-9]*$/.test(source.observedAuthorityEpoch))
   deny('G16_FUNDED_DOWNGRADE_OWNER_ATTESTED_CASH_REQUIRED');
 const ready=(await tx.query<{ready:boolean}>(`
  SELECT to_regprocedure(
    'public.g16_execute_funded_warranty_cash_split(uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text)'
  ) IS NOT NULL AS ready`)).rows[0]?.ready;
 if(ready!==true)deny('G16_FUNDED_DOWNGRADE_ORIGINAL_038_SQL_NOT_ADMITTED');
 const received=(await tx.query<{receipt:Receipt}>(`
  SELECT public.g16_execute_funded_warranty_cash_split(
   $1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10,$11) AS receipt`,[
   actor.shopId,source.claimId,source.originalReturnId,source.originalRefundId,
   source.originalInternalAllocationId,actor.id,sessionHash,
   source.observedAuthorityEpoch,payout.cashShiftId,payout.reason.trim(),
   payout.reference.trim()
 ])).rows[0]?.receipt;
 if(!received||!received.physicalPayoutId||
   !received.drawerEventId||received.physicalPayoutId!==received.drawerEventId||
   received.cashRefundId!==source.cashRefundId||
   received.cashShiftId!==payout.cashShiftId||
   String(received.physicalCashRefundMinor)!==plan.physicalCashRefundMinor||
   String(received.internalCreditMinor)!==plan.internalCreditMinor||
   received.cashPhysicallyDisbursed!==true||
   received.postingAllowed!==false||received.commitCertified!==false)
   deny('G16_FUNDED_DOWNGRADE_CANONICAL_038_RECEIPT_MISMATCH');
 return Object.freeze({
   cashRefundId:received.cashRefundId,
   payoutId:received.physicalPayoutId,
   drawerEventId:received.drawerEventId,
   shiftId:received.cashShiftId,
   amountMinor:plan.physicalCashRefundMinor,
   cashPhysicallyDisbursed:true as const,
   postingAllowed:false as const,commitCertified:false as const
 });
}
