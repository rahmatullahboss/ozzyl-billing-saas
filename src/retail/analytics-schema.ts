import {z} from 'zod';
import type {UnitCode} from '../../shared/quantity-units.js';

export const retailAnalyticsParams = z.object({shopId:z.string().uuid()});

function validCalendarDate(value:string):boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day=new Date(value+'T00:00:00Z');
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0,10)===value;
}
const calendarDay=z.string().refine(validCalendarDate,'সঠিক YYYY-MM-DD তারিখ দিন');
export const retailAnalyticsQuery=z.object({
  from:calendarDay,
  to:calendarDay,
  categoryId:z.union([z.string().uuid(),z.literal('uncategorized')]).optional()
}).strict().superRefine((value,ctx)=>{
  const first=Date.parse(value.from+'T00:00:00Z');
  const last=Date.parse(value.to+'T00:00:00Z');
  if (!Number.isFinite(first)||!Number.isFinite(last)||last<first||last-first>366*86_400_000)
    ctx.addIssue({code:'custom',path:['to'],message:'তারিখের পরিসর সর্বোচ্চ ৩৬৭ দিন হতে পারে'});
});

export type RetailAnalyticsFilter=z.infer<typeof retailAnalyticsQuery>;
export type TopRetailProduct={
  productId:string;name:string;sku:string;categoryId:string|null;categoryName:string|null;
  quantitySold:string;salesMinor:string;unitCode?:UnitCode;
};
export type RetailDailySale={date:string;quantitySold:string;salesMinor:string};
export type RetailValuation={
  knownCostValueMinor:string;
  unknownCostProducts:number;unknownCostPieces:string;
  trackedProducts:number;trackedPieces:string;hasMeasuredStock?:boolean;
  costBasis:'CURRENT_COST';asOf:string;
};
/** Immutable purchase/opening source-backed inventory coverage, separate from
 * the legacy editable catalog-cost estimate and from historical sale COGS. */
export type VerifiedInventoryValuation={
  basis:'IMMUTABLE_OPENING_OR_ACCEPTED_RECEIPT';
  verifiedOnlyAssetMinor:string;completeAssetMinor:string|null;
  verifiedProducts:number;unknownProducts:number;unknownBaseUnits:string;
  trackedProducts:number;complete:boolean;netProfitMinor:null;
};
export type RetailAnalyticsResponse={
  from:string;to:string;timezone:'Asia/Dhaka';categoryId:string|null;
  topProducts:TopRetailProduct[];dailySales:RetailDailySale[];hasMeasuredSales?:boolean;
  valuation:RetailValuation;
  verifiedValuation?:VerifiedInventoryValuation;
  statusContract:'POSTED_ONLY';
  partialRefundSupport:'FULL_REFUNDS_EXCLUDED';
};
export function bangladeshDateWindow(input:RetailAnalyticsFilter){
  // Bangladesh has had UTC+06:00 with no DST for the billing app's supported dates.
  return {
    begin:new Date(input.from+'T00:00:00+06:00'),
    endExclusive:new Date(new Date(input.to+'T00:00:00+06:00').getTime()+86_400_000)
  };
}
