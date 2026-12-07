/** Finance-only signed dealer/Shop variable-rate GROSS PREVIEW. Never earnings. */
export type CommissionPreviewRequest={
  allocationCandidateId:string;reason:string;requestKey:string;
};
export type CommissionPreviewReceipt={
  previewId:string;allocationCandidateId:string;shopId:string;dealerId:string;
  candidateGrossMinor:string;grossHalfFloorMinor:string;fractionalPaisaBps:number;
  commissionRateBps:number;commissionFloorMinor:string;commissionFractionalBps:number;
  status:'ELIGIBILITY_PREVIEW';collectionVerified:false;
  earningPosted:false;payoutAuthorized:false;
};
export type CommissionPreviewRow={
  id:string;allocation_candidate_id:string;shop_id:string;dealer_id:string;
  contract_id:string;candidate_gross_minor:string;gross_half_floor_minor:string;
  fractional_paisa_bps:number;commission_rate_bps:number;
  commission_floor_minor:string;commission_fractional_bps:number;created_at:string;
};
export type CommissionPreviewPage={
  items:CommissionPreviewRow[];hasNext:boolean;nextCursor:string|null;
  collectionVerified:false;earningPosted:false;payoutAuthorized:false;
};
const base='/api/platform/dealer-commission-eligibility-previews';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const money=/^(0|[1-9]\d{0,14})$/;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=(v:unknown):v is string=>typeof v==='string';
const only=(v:Record<string,unknown>,names:string[])=>Object.keys(v).every(x=>names.includes(x));
const invalid=()=>new Error('সম্ভাব্য কমিশন প্রিভিউ যাচাই হয়নি—কোনো আয় বা payout নিশ্চিত নয়।');
const validHalf=(gross:string,floor:string,remainder:number)=>{
  if(!money.test(gross)||gross==='0'||!money.test(floor)||
    (remainder!==0&&remainder!==5000))return false;
  const g=BigInt(gross);return g/2n===BigInt(floor)&&Number(g%2n)*5000===remainder;
};
const validRate=(gross:string,rate:number,floor:string,remainder:number)=>{
  if(!money.test(gross)||gross==='0'||!money.test(floor)||
     !Number.isInteger(rate)||rate<0||rate>10000||!Number.isInteger(remainder)||
     remainder<0||remainder>=10000)return false;
  const product=BigInt(gross)*BigInt(rate);
  return product/10000n===BigInt(floor)&&Number(product%10000n)===remainder;
};
async function request(method:'GET'|'POST',path:string,body?:unknown){
  if(method==='GET'&&!/^\/api\/platform\/dealer-commission-eligibility-previews\?limit=20(?:&cursor=[0-9a-f-]{36})?$/.test(path))
    throw invalid();
  if(method==='POST'&&path!==base)throw invalid();
  let response:Response;
  try{
    response=await fetch(path,{
      method,credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},
      ...(method==='POST'?{body:JSON.stringify(body)}:{})
    });
  }catch{throw new Error('প্রিভিউর ফল অনিশ্চিত—একই requestKey দিয়ে Retry করুন।');}
  const data:unknown=await response.json().catch(()=>null);
  if(!response.ok)throw new Error(response.status===503?'যোগ্যতা প্রিভিউ অনুমোদিত নয়।':
    response.status===401||response.status===403?'Finance Approver অনুমতি নেই।':
    response.status===409?'SIGNED চুক্তি/Shop attribution মেলেনি অথবা আগেই প্রিভিউ হয়েছে।':
    'প্রিভিউর ফল নিশ্চিত নয়—একই requestKey দিয়ে Retry করুন।');
  return data;
}
export async function loadCommissionPreviews(cursor?:string):Promise<CommissionPreviewPage>{
  if(cursor&&!uuid.test(cursor))throw invalid();
  const result=await request('GET',base+'?limit=20'+(cursor?'&cursor='+cursor:''));
  if(!object(result)||!only(result,['items','hasNext','nextCursor','collectionVerified',
    'earningPosted','payoutAuthorized'])||!Array.isArray(result.items)||
    result.items.length>20||typeof result.hasNext!=='boolean'||
    result.collectionVerified!==false||result.earningPosted!==false||
    result.payoutAuthorized!==false||
    !(result.nextCursor===null||(str(result.nextCursor)&&uuid.test(result.nextCursor))))
    throw invalid();
  for(const row of result.items){
    if(!object(row)||!only(row,['id','allocation_candidate_id','shop_id','dealer_id',
      'contract_id','candidate_gross_minor','gross_half_floor_minor',
      'fractional_paisa_bps','commission_rate_bps','commission_floor_minor',
       'commission_fractional_bps','created_at'])||
      !str(row.id)||!uuid.test(row.id)||!str(row.allocation_candidate_id)||
      !uuid.test(row.allocation_candidate_id)||!str(row.shop_id)||!uuid.test(row.shop_id)||
      !str(row.dealer_id)||!uuid.test(row.dealer_id)||
      !str(row.contract_id)||!uuid.test(row.contract_id)||!str(row.created_at)||
      !str(row.candidate_gross_minor)||!str(row.gross_half_floor_minor)||
      (!validHalf(row.candidate_gross_minor,row.gross_half_floor_minor,Number(row.fractional_paisa_bps))||
        !str(row.commission_floor_minor)||!validRate(row.candidate_gross_minor,Number(row.commission_rate_bps),
          row.commission_floor_minor,Number(row.commission_fractional_bps))))
      throw invalid();
  }
  if(result.hasNext){
    if(!result.items.length||result.nextCursor!==result.items.at(-1)?.id)throw invalid();
  }else if(result.nextCursor!==null)throw invalid();
  return result as CommissionPreviewPage;
}
export async function createCommissionPreview(input:CommissionPreviewRequest):Promise<CommissionPreviewReceipt>{
  if(!uuid.test(input.allocationCandidateId)||input.reason.trim().length<8||
    input.reason.length>500||!/^[A-Za-z0-9_-]{16,100}$/.test(input.requestKey))throw invalid();
  const result=await request('POST',base,input);
  if(!object(result)||!only(result,['previewId','allocationCandidateId','shopId','dealerId',
    'candidateGrossMinor','grossHalfFloorMinor','fractionalPaisaBps',
     'commissionRateBps','commissionFloorMinor','commissionFractionalBps',
    'status','collectionVerified','earningPosted','payoutAuthorized'])||
    !str(result.previewId)||!uuid.test(result.previewId)||
    result.allocationCandidateId!==input.allocationCandidateId||
    !str(result.shopId)||!uuid.test(result.shopId)||
    !str(result.dealerId)||!uuid.test(result.dealerId)||
    !str(result.candidateGrossMinor)||!str(result.grossHalfFloorMinor)||
    (!validHalf(result.candidateGrossMinor,result.grossHalfFloorMinor,
      Number(result.fractionalPaisaBps))||!str(result.commissionFloorMinor)||
      !validRate(result.candidateGrossMinor,Number(result.commissionRateBps),
       result.commissionFloorMinor,Number(result.commissionFractionalBps)))||
    result.status!=='ELIGIBILITY_PREVIEW'||result.collectionVerified!==false||
    result.earningPosted!==false||result.payoutAuthorized!==false)throw invalid();
  return result as CommissionPreviewReceipt;
}
