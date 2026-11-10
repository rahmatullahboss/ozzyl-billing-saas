import type {
  CustomerIntelligenceQuery,CustomerIntelligenceResponse
} from '../shared/customer-intelligence-contract.js';

export async function loadCustomerIntelligence(
  shopId:string,query:CustomerIntelligenceQuery,signal?:AbortSignal
):Promise<CustomerIntelligenceResponse>{
  const params=new URLSearchParams({segment:query.segment,page:String(query.page),limit:String(query.limit)});
  if(query.windowDays!==null)params.set('windowDays',String(query.windowDays));
  const url='/api/shops/'+encodeURIComponent(shopId)+'/customers/intelligence?'+params;
  const response=await fetch(url,{method:'GET',credentials:'same-origin',signal,
    headers:{'x-ozzyl-client':'1','accept':'application/json'}});
  const json=await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!response.ok)throw new Error(typeof json.message==='string'?json.message:'গ্রাহক প্রতিবেদন পাওয়া যায়নি');
  return json as CustomerIntelligenceResponse;
}
