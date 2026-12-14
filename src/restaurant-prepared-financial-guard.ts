/** REST-09J: original refund/void cannot restore a prepared food's
 * consumed raw ingredients. Read-only immutable prepared-source fence. Missing cost classification or GL linkage must never permit a raw-ingredient restock by falling through to the Retail refund.
 * A specialized non-restock money + GL correction workflow must replace it.
 */
import type {PoolClient} from 'pg';
type Tx=Pick<PoolClient,'query'>;
export async function hasPreparedRestaurantFoodSourceTx(
 tx:Tx,shopId:string,invoiceId:string
):Promise<boolean>{
 const r=await tx.query<{found:boolean}>(`
  SELECT EXISTS(
   SELECT 1 FROM restaurant_ticket_bill_links l
   JOIN restaurant_preparation_batches b
     ON b.shop_id=l.shop_id AND b.ticket_id=l.ticket_id
   WHERE l.shop_id=$1 AND l.invoice_id=$2
  ) AS found`,[shopId,invoiceId]);
 return r.rows[0]?.found===true;
}
