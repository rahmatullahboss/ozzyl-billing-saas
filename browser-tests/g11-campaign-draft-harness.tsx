import React from 'react';
import {createRoot} from 'react-dom/client';
import {G11CampaignDraftPanel} from '../web/G11CampaignDraftPanel.js';
import {LanguageProvider} from '../web/i18n.js';
import type {G11CampaignDraftPreviewTransport} from '../web/G11CampaignDraftPanel.js';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const shop=id(1);
const previewTransport:G11CampaignDraftPreviewTransport={
  preview:async(request,signal)=>{
    // TEST-ONLY synthetic aggregates; not a real recipient/provider and no network.
    await new Promise<void>(resolve=>setTimeout(resolve,180));
    if(signal.aborted)throw Error('aborted');
    const selectedCount='2', eligibleCount='0', suppressedCount='2';
    const estimatedCostMinor='0';
    return {previewOnly:true,sendingEnabled:false,activationAllowed:false,
      source:'RI03_ONLY_NO_VERIFIED_CONSENT',selectedCount,eligibleCount,suppressedCount,
      estimatedCostMinor,budgetMinor:request.budgetMinor,
      budgetExceeded:BigInt(estimatedCostMinor)>BigInt(request.budgetMinor),
      killSwitchEngaged:true,deliveredCount:null,actualProviderCostMinor:null,
      attributedConversionCount:null};
  }
};
const params=new URLSearchParams(location.search);
createRoot(document.getElementById('root')!).render(
  <LanguageProvider>
    <G11CampaignDraftPanel shopId={shop} owner={params.get('role')!=='cashier'}
      products={[{id:id(2),name:'Test-only product',active:true}]}
      previewTransport={previewTransport}/>
  </LanguageProvider>
);
