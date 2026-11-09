import type {PoolClient} from 'pg';

/**
 * This is called INSIDE the original invoice/payment transaction. It never
 * attributes mobile/bank or supplier payments to the physical cash drawer.
 * The active shift row is locked: close must serialize with new cash events.
 */
export async function attributePostedCashPayment(
  tx:PoolClient,shopId:string,cashierUserId:string,paymentId:string,
  amountMinor:string|number,kind:'CASH_SALE'|'CASH_COLLECTION'
):Promise<{shiftId:string|null;unassigned:boolean}>{
  const amount=BigInt(amountMinor);
  if(amount<=0n)return {shiftId:null,unassigned:false};
  if(amount>BigInt(Number.MAX_SAFE_INTEGER))throw new RangeError('cash amount exceeds safe bounds');
  const shift=await tx.query<{id:string}>(
    "SELECT id FROM cash_shifts WHERE shop_id=$1 AND cashier_user_id=$2 AND status='OPEN' FOR UPDATE",
    [shopId,cashierUserId]);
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
        reason:'NO_OPEN_CASH_SHIFT',recordedOnly:true})]);
    return {shiftId:null,unassigned:true};
  }
  const shiftId=shift.rows[0].id;
  await tx.query(`INSERT INTO cash_drawer_events(
    shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,invoice_payment_id)
    VALUES($1,$2,$3,$3,$4,$5,$6)`,
    [shopId,shiftId,cashierUserId,kind,amount.toString(),paymentId]);
  return {shiftId,unassigned:false};
}
