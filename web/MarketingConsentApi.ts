import {MARKETING_NOTICE_VERSION,type MarketingPurpose} from '../shared/marketing-consent-contract.js';
import type {MarketingConsentTransport,MarketingConsentPanelCommand,
  MarketingConsentPanelResponse} from './MarketingConsentPanel.js';
import type {MarketingConsentView} from '../shared/marketing-consent-contract.js';

async function sameOriginJson<T>(url:string, init:RequestInit={}):Promise<T>{
  const response=await fetch(url,{...init,credentials:'same-origin',headers:{
    'content-type':'application/json','x-ozzyl-client':'1',...(init.headers??{})
  }});
  const parsed=await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!response.ok)throw Error(parsed.message||'সম্মতি সংরক্ষণ করা যায়নি');
  return parsed as T;
}
const url=(shopId:string,customerId:string)=>
  '/api/shops/'+encodeURIComponent(shopId)+'/customers/'+
  encodeURIComponent(customerId)+'/marketing-consent';

/** No SMS, email, or contact export. Same-origin authenticated owner-only API. */
export const marketingConsentTransport:MarketingConsentTransport={
  load(shopId,customerId,purpose:MarketingPurpose,signal){
    return sameOriginJson<MarketingConsentPanelResponse>(url(shopId,customerId)+
      '?purpose='+encodeURIComponent(purpose),{signal});
  },
  command(shopId,customerId,body:MarketingConsentPanelCommand){
    if(body.decision==='OPT_IN'&&body.noticeVersion!==MARKETING_NOTICE_VERSION)
      return Promise.reject(new Error('সম্মতির নোটিশ ভার্সন পরিবর্তিত হয়েছে'));
    return sameOriginJson<{consent:MarketingConsentView}>(url(shopId,customerId),{
      method:'POST',body:JSON.stringify(body)
    });
  }
};
