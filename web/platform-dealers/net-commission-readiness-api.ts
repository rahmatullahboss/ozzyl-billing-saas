/** CP73 source-derived internal net commission readiness — READ ONLY.
 * Never verifies external PSP settlement, recognizes earnings or approves payout.
 */
export type NetCommissionReadinessRow={
 receiptId:string;allocationCandidateId:string;activationId:string|null;
 shopId:string;previewId:string|null;dealerId:string|null;
 grossMinor:string;refundedMinor:string;netMinor:string;
 provisionalHalfFloorMinor:string;fractionalPaisaBps:0|5000;
  commissionRateBps:number|null;provisionalCommissionFloorMinor:string|null;
  commissionFractionalBps:number|null;
 settledAt:string;attributionAtSettlementMatches:boolean;
 refundReviewRequired:boolean;sourceStatus:'OWNER_REVIEWED_STATEMENT_ONLY';
 externalProviderApiVerified:false;earningPosted:false;payoutAuthorized:false
};
export type NetCommissionReadinessPage={
 items:NetCommissionReadinessRow[];hasNext:boolean;nextCursor:string|null;
 sourceStatus:'OWNER_REVIEWED_STATEMENT_ONLY';externalProviderApiVerified:false;
 earningPosted:false;payoutAuthorized:false;
 roundingPolicyApproved:false;refundDecisionApproved:false
};
const base='/api/platform/dealer-net-commission-readiness';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const zero=/^(0|[1-9]\d{0,14})$/;
const positive=/^[1-9]\d{0,14}$/;
const isObject=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const only=(x:Record<string,unknown>,allowed:string[])=>Object.keys(x).every(k=>allowed.includes(k));
const validUuid=(v:unknown)=>typeof v==='string'&&uuid.test(v);
const fail=():never=>{throw new Error('CP73 net source verification failed — no Dealer earning or payout.');};
export async function loadNetCommissionReadiness(cursor?:string):Promise<NetCommissionReadinessPage>{
 if(cursor&&!uuid.test(cursor))fail();
 const url=base+'?limit=20'+(cursor?'&cursor='+cursor:'');
 let response:Response;
 try{
   response=await fetch(url,{method:'GET',credentials:'same-origin',cache:'no-store',
     redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}});
 }catch{
   throw new Error('CP73 provisional source read failed; no commission posting.');
 }
 if(!response.ok)throw new Error(response.status===503?
   'CP73 Finance readiness gate is disabled. No commission is payable.':
   response.status===401||response.status===403?'Finance access denied.':
   'CP73 source status unavailable; no payable commission.');
 const raw:unknown=await response.json();
 if(!isObject(raw))throw new Error('CP73 net source verification failed — no Dealer earning or payout.');
 const result=raw;
 if(!only(result,[
   'items','hasNext','nextCursor','sourceStatus','externalProviderApiVerified',
   'earningPosted','payoutAuthorized','roundingPolicyApproved','refundDecisionApproved'
 ])||!Array.isArray(result.items)||result.items.length>20||
   typeof result.hasNext!=='boolean'||
   result.sourceStatus!=='OWNER_REVIEWED_STATEMENT_ONLY'||
   result.externalProviderApiVerified!==false||result.earningPosted!==false||
   result.payoutAuthorized!==false||result.roundingPolicyApproved!==false||
   result.refundDecisionApproved!==false||
   !(result.nextCursor===null||validUuid(result.nextCursor)))fail();
 const items=result.items as unknown[]; // Array.isArray checked above.
 for(const row of items){
   if(!isObject(row))throw new Error('CP73 malformed source row');
   if(!only(row,[
     'receiptId','allocationCandidateId','activationId','shopId','previewId',
     'dealerId','grossMinor','refundedMinor','netMinor',
     'provisionalHalfFloorMinor','fractionalPaisaBps','settledAt',
      'commissionRateBps','provisionalCommissionFloorMinor','commissionFractionalBps',
     'attributionAtSettlementMatches','refundReviewRequired','sourceStatus',
     'externalProviderApiVerified','earningPosted','payoutAuthorized'
   ])||!validUuid(row.receiptId)||!validUuid(row.allocationCandidateId)||
     !(row.activationId===null||validUuid(row.activationId))||
     !validUuid(row.shopId)||
     !(row.previewId===null||validUuid(row.previewId))||
     !(row.dealerId===null||validUuid(row.dealerId))||
     !(typeof row.grossMinor==='string'&&positive.test(row.grossMinor))||
     !(typeof row.refundedMinor==='string'&&zero.test(row.refundedMinor))||
     !(typeof row.netMinor==='string'&&zero.test(row.netMinor))||
     !(typeof row.provisionalHalfFloorMinor==='string'&&zero.test(row.provisionalHalfFloorMinor))||
     ![0,5000].includes(row.fractionalPaisaBps as number)||
     typeof row.attributionAtSettlementMatches!=='boolean'||
     typeof row.refundReviewRequired!=='boolean'||
     typeof row.settledAt!=='string'||!Number.isFinite(Date.parse(row.settledAt))||
     row.sourceStatus!=='OWNER_REVIEWED_STATEMENT_ONLY'||
     row.externalProviderApiVerified!==false||
     row.earningPosted!==false||row.payoutAuthorized!==false)fail();
   const gross=BigInt(String(row.grossMinor)),refund=BigInt(String(row.refundedMinor)),
     net=BigInt(String(row.netMinor));
   const rate=row.commissionRateBps===null?null:Number(row.commissionRateBps);
   const exact=rate===null?null:net*BigInt(rate);
   if(rate!==null&&(!Number.isInteger(rate)||rate<0||rate>10000)||
      (rate===null?row.provisionalCommissionFloorMinor!==null||row.commissionFractionalBps!==null:
       !(typeof row.provisionalCommissionFloorMinor==='string'&&zero.test(row.provisionalCommissionFloorMinor))||
       (exact!/10000n).toString()!==row.provisionalCommissionFloorMinor||
       Number(exact!%10000n)!==row.commissionFractionalBps))fail();
   if(refund>gross||gross-refund!==net||
     (net/2n).toString()!==row.provisionalHalfFloorMinor||
     Number(net%2n)*5000!==row.fractionalPaisaBps||
     row.refundReviewRequired!==(refund>0n)||
     (row.previewId===null)!==(row.dealerId===null))fail();
 }
 if(result.hasNext){
   if(!items.length||!isObject(items.at(-1))||
     result.nextCursor!==(items.at(-1) as Record<string,unknown>).receiptId||
     result.nextCursor===cursor)fail();
 }else if(result.nextCursor!==null)fail();
 return result as NetCommissionReadinessPage;
}
