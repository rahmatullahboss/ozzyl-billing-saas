/** REST-09L — Owner's preparation-month Food Cost / Waste read-model.
 * GL257 books COGS once, at PREPARED. SOLD and WASTE are a classification
 * of that ORIGINAL cost, NOT extra expense or a second journal posting.
 * No return of cooked ingredients into raw stock. No reporting backfill.
 */
import {scopedTx} from './db.js';
import {RestaurantTicketError} from './restaurant-ticket-repository.js';
type Row={
 batch_count:string;journal_count:string;
 sold_batches:string;waste_batches:string;refunded_batches:string;unclassified_batches:string;
 verified_total_minor:string;sold_minor:string;waste_minor:string;refunded_minor:string;
 unclassified_minor:string;missing_journal_batches:string;
};
const asAmount=(value:string):bigint=>{
 if(!/^(?:0|[1-9][0-9]{0,24})$/.test(value))
  throw new RestaurantTicketError(409,'RESTAURANT_COST_REPORT_INVALID','Food Cost source অযাচাইকৃত');
 return BigInt(value);
};
const asCount=(value:string):number=>{
 const n=asAmount(value);if(n>100000000n)
  throw new RestaurantTicketError(409,'RESTAURANT_COST_REPORT_OVERFLOW','Food Cost source সীমা অতিক্রম করেছে');
 return Number(n);
};
export function reconcileRestaurantFoodCostMonth(month:string,row:Row){
 if(!/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(month))
  throw new RestaurantTicketError(422,'RESTAURANT_COST_MONTH_INVALID','মাস YYYY-MM দিন');
 const total=asAmount(row.verified_total_minor),sold=asAmount(row.sold_minor),
  waste=asAmount(row.waste_minor),refunded=asAmount(row.refunded_minor),
  unclassified=asAmount(row.unclassified_minor);
 const batches=asCount(row.batch_count),linked=asCount(row.journal_count),
  soldCount=asCount(row.sold_batches),wasteCount=asCount(row.waste_batches),
  refundedCount=asCount(row.refunded_batches),
  unclassifiedCount=asCount(row.unclassified_batches),
  missing=asCount(row.missing_journal_batches);
 if(sold+waste+refunded+unclassified!==total||
  soldCount+wasteCount+refundedCount+unclassifiedCount!==batches||
  linked+missing!==batches)
  throw new RestaurantTicketError(409,'RESTAURANT_COST_SOURCE_DRIFT',
   'Food Cost ও original GL receipt মেলেনি');
 return {
  month,preparedBatches:batches,glLinkedBatches:linked,
  totalOriginalPreparedCostMinor:total.toString(),
  foodSoldCostMinor:sold.toString(),foodWasteCostMinor:waste.toString(),
  foodRefundedCostMinor:refunded.toString(),
  unclassifiedPreparedCostMinor:unclassified.toString(),
  soldBatches:soldCount,wasteBatches:wasteCount,refundedBatches:refundedCount,
  unclassifiedBatches:unclassifiedCount,
  missingJournalBatches:missing,
  complete:missing===0,
  expenseRecognition:'PREPARED_ORIGINAL_GL_COST_ONLY' as const,
  wasteCostIsSubsetOfOriginalExpense:true as const,
  refundedCostIsSubsetOfOriginalExpense:true as const,
  additionalWasteExpensePosted:false as const,
  rawIngredientRestocked:false as const,
  revenueOrNetProfitNotCalculated:true as const,
  snapshotOnly:true as const
 };
}
export async function readRestaurantFoodCostMonth(shopId:string,month:string){
 if(!/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(month))
  throw new RestaurantTicketError(422,'RESTAURANT_COST_MONTH_INVALID','মাস YYYY-MM দিন');
 return scopedTx(shopId,async tx=>{
  const result=await tx.query<Row>(`
   WITH batch_cost AS (
    SELECT b.id,l.amount_minor,
      CASE WHEN d.disposition='FOOD_SOLD'
        AND EXISTS(SELECT 1 FROM restaurant_prepared_refund_receipts r
          WHERE r.shop_id=b.shop_id AND r.ticket_id=b.ticket_id
            AND r.invoice_id=d.related_invoice_id AND r.total_minor>0)
       THEN 'FOOD_REFUNDED'
       ELSE COALESCE(d.disposition,'UNCLASSIFIED') END AS cost_disposition
    FROM restaurant_preparation_batches b
    LEFT JOIN restaurant_preparation_journal_links l
      ON l.shop_id=b.shop_id AND l.batch_id=b.id
    LEFT JOIN restaurant_preparation_dispositions d
      ON d.shop_id=b.shop_id AND d.batch_id=b.id
    WHERE b.shop_id=$1
     AND b.recorded_at>=($2::date::timestamp AT TIME ZONE 'Asia/Dhaka')
     AND b.recorded_at<((($2::date+INTERVAL '1 month')::timestamp)
                        AT TIME ZONE 'Asia/Dhaka')
   )
   SELECT COUNT(*)::text AS batch_count,
    COUNT(amount_minor)::text AS journal_count,
    COUNT(*) FILTER (WHERE cost_disposition='FOOD_SOLD')::text AS sold_batches,
    COUNT(*) FILTER (WHERE cost_disposition='FOOD_WASTE')::text AS waste_batches,
    COUNT(*) FILTER (WHERE cost_disposition='FOOD_REFUNDED')::text AS refunded_batches,
    COUNT(*) FILTER (WHERE cost_disposition='UNCLASSIFIED')::text AS unclassified_batches,
    COALESCE(SUM(amount_minor),0)::text AS verified_total_minor,
    COALESCE(SUM(amount_minor) FILTER (WHERE cost_disposition='FOOD_SOLD'),0)::text AS sold_minor,
    COALESCE(SUM(amount_minor) FILTER (WHERE cost_disposition='FOOD_WASTE'),0)::text AS waste_minor,
    COALESCE(SUM(amount_minor) FILTER (WHERE cost_disposition='FOOD_REFUNDED'),0)::text AS refunded_minor,
    COALESCE(SUM(amount_minor) FILTER (WHERE cost_disposition='UNCLASSIFIED'),0)::text AS unclassified_minor,
    COUNT(*) FILTER (WHERE amount_minor IS NULL)::text AS missing_journal_batches
   FROM batch_cost`,[shopId,month+'-01']);
  if(!result.rows[0])
   throw new RestaurantTicketError(409,'RESTAURANT_COST_REPORT_UNAVAILABLE',
    'Food Cost রিপোর্টের মূল তথ্য পাওয়া যায়নি');
  return reconcileRestaurantFoodCostMonth(month,result.rows[0]);
 },{isolation:'REPEATABLE READ',readOnly:true});
}
