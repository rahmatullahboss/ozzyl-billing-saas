import React,{useState} from 'react';
type CostMonth={
 month:string;preparedBatches:number;glLinkedBatches:number;
 totalOriginalPreparedCostMinor:string;foodSoldCostMinor:string;
 foodWasteCostMinor:string;foodRefundedCostMinor:string;unclassifiedPreparedCostMinor:string;
 soldBatches:number;wasteBatches:number;refundedBatches:number;unclassifiedBatches:number;
 missingJournalBatches:number;complete:boolean;
 expenseRecognition:'PREPARED_ORIGINAL_GL_COST_ONLY';
 wasteCostIsSubsetOfOriginalExpense:true;refundedCostIsSubsetOfOriginalExpense:true;additionalWasteExpensePosted:false;
 rawIngredientRestocked:false;revenueOrNetProfitNotCalculated:true;snapshotOnly:true;
};
function dhakaMonth(){
 const pieces=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Dhaka',
  year:'numeric',month:'2-digit'}).formatToParts(new Date());
 const year=pieces.find(p=>p.type==='year')?.value??'2026';
 const month=pieces.find(p=>p.type==='month')?.value??'01';
 return year+'-'+month;
}
export function RestaurantFoodCostReportPanel({shopId}:{shopId:string}){
 const [month,setMonth]=useState(dhakaMonth);
 const [result,setResult]=useState<CostMonth|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function load(){
  if(busy||!/^20[0-9]{2}-(?:0[1-9]|1[0-2])$/.test(month))return;
  setBusy(true);setError('');setResult(null);
  try{
   const endpoint='/api/shops/'+encodeURIComponent(shopId)+'/restaurant/food-cost-month?month='+month;
   const response=await fetch(endpoint,{credentials:'same-origin',cache:'no-store',
    redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}});
   const data:unknown=await response.json().catch(()=>null);
   if(!response.ok)throw Error('RESTAURANT_COST_HTTP_'+response.status);
   const item=data as CostMonth|null;
   if(!item||item.month!==month||item.wasteCostIsSubsetOfOriginalExpense!==true||
    item.refundedCostIsSubsetOfOriginalExpense!==true||
    item.additionalWasteExpensePosted!==false||item.rawIngredientRestocked!==false||
    item.expenseRecognition!=='PREPARED_ORIGINAL_GL_COST_ONLY')
    throw Error('RESTAURANT_COST_SOURCE_UNVERIFIED');
   setResult(item);
  }catch(e){setError('Food Cost রিপোর্ট যাচাই হয়নি ('+(e as Error).message+'). পুনরায় চেষ্টা করুন।')}
  finally{setBusy(false)}
 }
 return <section className="panel restaurant-readiness" aria-label="Restaurant Original Food Cost and Waste Report">
  <h2>Food Cost ও রান্না নষ্টের হিসাব</h2>
  <p>Original PREPARED GL খরচের মাসভিত্তিক হিসাব। Sold এবং Waste একই original expense-এর আলাদা ভাগ—দুইবার খরচ যোগ হয় না।</p>
  <div className="restaurant-ticket-actions">
   <label>Preparation Month
    <input type="month" value={month} min="2020-01" max="2099-12"
     disabled={busy} onChange={e=>{setMonth(e.target.value);setResult(null)}}/>
   </label>
   <button type="button" disabled={busy||!month}
    onClick={()=>void load()}>{busy?'যাচাই হচ্ছে…':'মূল Food Cost দেখুন'}</button>
  </div>
  {error&&<p role="alert">{error}</p>}
  {result&&<div className="restaurant-readiness-results" role="region"
    aria-label="Original GL food cost for selected preparation month">
    <strong>{result.complete?'Original GL Source: MATCHED':'Original GL Source: INCOMPLETE'}</strong>
    <table><tbody>
     <tr><th>Total Prepared Cost</th><td>{result.totalOriginalPreparedCostMinor} minor units</td></tr>
     <tr><th>Food Sold Cost</th><td>{result.foodSoldCostMinor} minor units ({result.soldBatches} batch)</td></tr>
     <tr><th>Food Waste Cost</th><td>{result.foodWasteCostMinor} minor units ({result.wasteBatches} batch)</td></tr>
    <tr><th>Customer Refunded Food Cost</th><td>{result.foodRefundedCostMinor} minor units ({result.refundedBatches} batch)</td></tr>
     <tr><th>Pending Classification</th><td>{result.unclassifiedPreparedCostMinor} minor units ({result.unclassifiedBatches} batch)</td></tr>
     <tr><th>Source Batches</th><td>{result.preparedBatches} total, {result.glLinkedBatches} GL-linked</td></tr>
    </tbody></table>
    {!result.complete&&<p role="alert">Missing GL receipt: {result.missingJournalBatches} batch। হিসাব Final নয়।</p>}
    <p>Waste ও Customer Refunded Cost—দুটিই original Prepared Cost-এর অংশ। Refund করা খাবারের COGS আবার খরচ করা হয় না, raw Stock ফেরত আসে না। Revenue Reversal, Net Profit, Tax কিংবা Cash Settlement এই Preparation-month রিপোর্টে গণনা করা হয়নি। পরের মাসে Refund হলে পুরোনো মাসের শ্রেণিবিভাগ হালনাগাদ দেখা যাবে।</p>
   </div>}
 </section>;
}
