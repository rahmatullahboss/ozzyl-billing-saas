import type {PoolClient} from 'pg';
import {HttpError} from '../http-error.js';
import {g16RuntimeEnabled} from '../branch/g16-immediate-sale.js';

/**
 * This is called INSIDE the original invoice/payment transaction. It never
 * attributes mobile/bank or supplier payments to the physical cash drawer.
 * The active shift row is locked: close must serialize with new cash events.
 */
export async function attributePostedCashPayment(
  tx:PoolClient,shopId:string,cashierUserId:string,paymentId:string,
  amountMinor:string|number,kind:'CASH_SALE'|'CASH_COLLECTION',expectedShiftId?:string
):Promise<{shiftId:string|null;unassigned:boolean}>{
  const amount=BigInt(amountMinor);
  if(amount<=0n)return {shiftId:null,unassigned:false};
  if(amount>BigInt(Number.MAX_SAFE_INTEGER))throw new RangeError('cash amount exceeds safe bounds');
  const active= g16RuntimeEnabled() && (await tx.query<{mode:string}>(
    'SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId])).rows[0]?.mode==='ACTIVE';
  // The original posted payment, not the UI or invoice issue branch, owns
  // actual cash-collection attribution.
  const eventBranch=active?(await tx.query<{collected_branch_id:string|null}>(`
    SELECT collected_branch_id FROM invoice_payments
    WHERE shop_id=$1 AND id=$2`,[shopId,paymentId])).rows[0]?.collected_branch_id:null;
  if(active&&!eventBranch)throw new HttpError(409,'G16_CASH_PAYMENT_BRANCH_REQUIRED',
    'G16: collected branch is required for cash drawer attribution');
  const shift=await tx.query<{id:string;branch_id?:string|null}>(
    active
      ?"SELECT id,branch_id FROM cash_shifts WHERE shop_id=$1 AND cashier_user_id=$2 AND status='OPEN' FOR UPDATE"
      :"SELECT id FROM cash_shifts WHERE shop_id=$1 AND cashier_user_id=$2 AND status='OPEN' FOR UPDATE",
    [shopId,cashierUserId]);
  if(expectedShiftId&&shift.rows[0]?.id!==expectedShiftId)
    throw new HttpError(409,'G16_CASH_SHIFT_CHANGED','G16: selected cash shift is no longer open');
  if(!shift.rowCount){
    // Cash Shift is opt-in. No extra audit write for a cashier who has never
    // opened a drawer; preserve fast legacy CASH checkout.
    const optedIn=await tx.query(`SELECT EXISTS(
      SELECT 1 FROM cash_shifts WHERE shop_id=$1 AND cashier_user_id=$2
    ) AS enabled`,[shopId,cashierUserId]);
    if(!optedIn.rows[0]?.enabled)return {shiftId:null,unassigned:false};
    // Previously opted-in cashiers with a CLOSED drawer require durable
    // unassigned evidence; never backdate cash into the old closed shift.
    await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
      VALUES($1,$2,'CASH_DRAWER_UNASSIGNED',$3,$4::jsonb)`,
      [shopId,cashierUserId,paymentId,JSON.stringify({kind,amountMinor:amount.toString(),
        branchId:eventBranch??null,reason:'NO_OPEN_CASH_SHIFT',recordedOnly:true})]);
    return {shiftId:null,unassigned:true};
  }
  const shiftId=shift.rows[0].id;
  if(active&&shift.rows[0].branch_id!==eventBranch)
    throw new HttpError(409,'G16_CASH_SHIFT_BRANCH_MISMATCH',
      'G16: collection branch and open cash drawer branch differ');
  await tx.query(active?`INSERT INTO cash_drawer_events(
    shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,
    invoice_payment_id,branch_id) VALUES($1,$2,$3,$3,$4,$5,$6,$7)`
    :`INSERT INTO cash_drawer_events(
    shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,
    invoice_payment_id) VALUES($1,$2,$3,$3,$4,$5,$6)`,
    active?[shopId,shiftId,cashierUserId,kind,amount.toString(),paymentId,eventBranch]
      :[shopId,shiftId,cashierUserId,kind,amount.toString(),paymentId]);
  return {shiftId,unassigned:false};
}
