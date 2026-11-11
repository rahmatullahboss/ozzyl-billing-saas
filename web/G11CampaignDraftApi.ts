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
  }
};
