import React,{useEffect,useState} from 'react';
import {G11CampaignDraftPanel,type G11CatalogChoice} from './G11CampaignDraftPanel.js';
import {g11CampaignDraftTransport} from './G11CampaignDraftApi.js';
import {G11ShopDispatchPolicyPanel} from './G11ShopDispatchPolicyPanel.js';
import {useLanguage} from './i18n.js';
import './g11-customer-section.css';

type CatalogResponse=Readonly<{products:unknown}>;

/**
 * Reuses the canonical shop product API only after the OWNER deliberately
 * expands this section. Do not preload a new catalog, duplicate segmentation,
 * collect recipients or enable any marketing send/approval operation.
 */
export function G11CustomerCampaignSection({
  shopId,owner
}:{shopId:string;owner:boolean}){
  const {language}=useLanguage();
  const [expanded,setExpanded]=useState(false);
  const [products,setProducts]=useState<G11CatalogChoice[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!owner||!expanded)return;
    const controller=new AbortController();
    setError('');setLoading(true);
    void fetch('/api/shops/'+encodeURIComponent(shopId)+'/products',{
      credentials:'same-origin',signal:controller.signal
    }).then(async response=>{
      if(!response.ok)throw Error('G11_CATALOG_UNAVAILABLE');
      const parsed=(await response.json()) as CatalogResponse;
      if(!Array.isArray(parsed.products))
        throw Error('G11_CATALOG_INVALID');
      const choices:G11CatalogChoice[]=parsed.products.filter(
        (product:unknown):product is G11CatalogChoice=>{
          if(!product||typeof product!=='object')return false;
          const p=product as Record<string,unknown>;
          return typeof p.id==='string'&&
            /^[a-f0-9-]{36}$/i.test(p.id)&&
            typeof p.name==='string'&&p.name.length>0&&
            p.active===true;
        });
      if(!controller.signal.aborted)setProducts(choices);
    }).catch(()=>{
      if(!controller.signal.aborted){
        setProducts([]);
        setError(language==='bn'?
          'পণ্যের তালিকা লোড হয়নি; নতুন পণ্যের অফার নির্বাচন আপাতত বন্ধ।':
          'Product catalog unavailable; new-arrival offer selection is disabled.');
      }
    }).finally(()=>{
      if(!controller.signal.aborted)setLoading(false);
    });
    return ()=>controller.abort();
  },[shopId,owner,expanded,language]);
  if(!owner)return null;
  return <details className="g11-customer-section"
    onToggle={event=>setExpanded(event.currentTarget.open)}>
    <summary>{language==='bn'?
      'ক্যাম্পেইন পরিকল্পনা ও নিরাপদ প্রিভিউ — Sending OFF':
      'Campaign planning and safe preview — Sending OFF'}</summary>
    {expanded&&<div className="g11-customer-section-body">
      {loading&&<p role="status">{language==='bn'?
        'পণ্য যাচাই করা হচ্ছে…':'Checking product catalog…'}</p>}
      {error&&<p role="alert">{error}</p>}
      <G11CampaignDraftPanel shopId={shopId} owner={owner}
        products={products} previewTransport={g11CampaignDraftTransport}/>
      <G11ShopDispatchPolicyPanel shopId={shopId} owner={owner}/>
    </div>}
  </details>;
}
