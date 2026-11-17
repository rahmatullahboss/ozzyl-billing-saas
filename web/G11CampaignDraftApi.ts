/**
 * Pending A00 route registration. This client is deliberately not mounted in
 * a live page until the shop-scoped OWNER route passes integration acceptance.
 */
import type {G11CampaignDraftReview} from '../shared/g11-campaign-draft.js';
import type {CampaignDraftPreview} from '../shared/g11-campaign-preview.js';
import type {G11CampaignDraftPreviewTransport} from './G11CampaignDraftPanel.js';
export const g11CampaignDraftTransport:G11CampaignDraftPreviewTransport={
  async preview(draft:G11CampaignDraftReview,signal:AbortSignal):Promise<CampaignDraftPreview>{
    const response=await fetch('/api/shops/'+encodeURIComponent(draft.shopId)+
      '/g11/campaigns/preview',{
      method:'POST',credentials:'same-origin',signal,
      headers:{'content-type':'application/json','accept':'application/json','x-ozzyl-client':'1'},
      body:JSON.stringify(draft)
    });
    const json:unknown=await response.json().catch(()=>null);
    if(!response.ok){
      const message=(json&&typeof json==='object'&&'message' in json&&
        typeof json.message==='string')?json.message:'নিরাপদ প্রিভিউ পাওয়া যায়নি';
      throw new Error(message);
    }
    return json as CampaignDraftPreview;
  },
  async save(draft:G11CampaignDraftReview,requestKey:string,signal:AbortSignal){
    const response=await fetch('/api/shops/'+encodeURIComponent(draft.shopId)+
      '/g11/campaigns/drafts',{
      method:'POST',credentials:'same-origin',signal,
      headers:{'content-type':'application/json','accept':'application/json','x-ozzyl-client':'1'},
      body:JSON.stringify({requestKey,draft})
    });
    const data:unknown=await response.json().catch(()=>null);
    if(!response.ok){
      const message=data&&typeof data==='object'&&'message' in data&&
        typeof data.message==='string'?data.message:'Campaign draft storage unavailable';
      throw new Error(message);
    }
    if(!data||typeof data!=='object'||!('campaign' in data)||
      !('sendingEnabled' in data)||!('providerConfigured' in data))
      throw new Error('G11_DRAFT_SAVE_INTEGRITY');
    return data as {campaign:{id:string;state:'DRAFT';killSwitch:true};
      sendingEnabled:false;providerConfigured:false};
  },
  async schedule(shopId:string,campaignId:string,signal:AbortSignal){
    const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+
      '/g11/campaigns/'+encodeURIComponent(campaignId)+'/schedule',{
      method:'POST',credentials:'same-origin',signal,
      headers:{'content-type':'application/json','accept':'application/json','x-ozzyl-client':'1'},
      body:'{}'
    });
    const result:unknown=await response.json().catch(()=>null);
    if(!response.ok||!result||typeof result!=='object'||
       !('status' in result)||!('sendingEnabled' in result))
      throw new Error('G11_SCHEDULE_UNAVAILABLE');
    return result as {status:'SCHEDULED_SAFE_OFF'|'ALREADY_SCHEDULED';
      queuedCount:number;suppressedCount:number;reservedMinor:string;sendingEnabled:false};
  },
  async cancel(shopId:string,campaignId:string,signal:AbortSignal){
    const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+
      '/g11/campaigns/'+encodeURIComponent(campaignId)+'/cancel',{
      method:'POST',credentials:'same-origin',signal,
      headers:{'content-type':'application/json','accept':'application/json',
        'x-ozzyl-client':'1'},body:'{}'
    });
    const result:unknown=await response.json().catch(()=>null);
    if(!response.ok||!result||typeof result!=='object'||
       !('status' in result)||!('sendingEnabled' in result))
      throw new Error('G11_CANCEL_UNAVAILABLE');
    return result as {status:'CANCELLED'|'ALREADY_CANCELLED';
      suppressedQueuedCount:number;inFlightCount:number;sendingEnabled:false};
  },
  async evidence(shopId:string,campaignId:string,signal:AbortSignal){
    const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+
      '/g11/campaigns/'+encodeURIComponent(campaignId)+'/delivery-evidence',{
      credentials:'same-origin',signal,headers:{accept:'application/json'}
    });
    const data:unknown=await response.json().catch(()=>null);
    if(!response.ok||!data||typeof data!=='object'||!('campaignId' in data))
      throw new Error('G11_DELIVERY_EVIDENCE_UNAVAILABLE');
    return data as {campaignId:string;providerDeliveredCount:string;queuedCount:string;
      awaitingProviderCount:string;leasedCount:string;unknownAcceptanceCount:string;
      verifiedProviderAttempts:string;verifiedDeliveryEvents:string;
      failedCount:string;suppressedCount:string;
      actualProviderCostMinor:string|null;actualCostKnown:boolean;
      attributedConversions:null};
  },
  async list(shopId:string,signal:AbortSignal){
    const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+
      '/g11/campaigns/drafts',{method:'GET',credentials:'same-origin',signal,
        headers:{'accept':'application/json'}});
    const data:unknown=await response.json().catch(()=>null);
    if(!response.ok||!data||typeof data!=='object'||
       !('campaigns' in data)||!('sendingEnabled' in data))
      throw new Error('G11_DRAFT_LIST_UNAVAILABLE');
    return data as {campaigns:readonly {
      id:string;title:string;channel:string;state:string;startsAt:string
    }[];sendingEnabled:false};
  }
};
