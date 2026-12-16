import React,{useCallback,useEffect,useState} from 'react';
import {restaurantSetting} from '../src/restaurant-setting-schema.js';
import {RestaurantOwnerSettings} from './RestaurantOwnerSettings.js';
import {RestaurantFinancialActivationSettings} from './RestaurantFinancialActivationSettings.js';
import {RestaurantMerchantReadinessPanel} from './RestaurantMerchantReadinessPanel.js';
import {RestaurantTicketPanel,type RestaurantBillHandoff} from './RestaurantTicketPanel.js';
import {RestaurantFloorTablePanel} from './RestaurantFloorTablePanel.js';
import {RestaurantRecipePanel} from './RestaurantRecipePanel.js';
import {RestaurantFoodCostReportPanel} from './RestaurantFoodCostReportPanel.js';
import {useLanguage} from './i18n.js';
import './retail/business-workspace.css';
export function RestaurantWorkspace({shopId,owner,onOpenCatalog,onOpenG16,g16UiAvailable,onPrepareBill}:{shopId:string;owner:boolean;onOpenCatalog:()=>void;onOpenG16:()=>void;g16UiAvailable:boolean;onPrepareBill?:(draft:RestaurantBillHandoff)=>void}){
 const {language}=useLanguage(),bn=language==='bn';
 const [ready,setReady]=useState(false),[checked,setChecked]=useState(false),[tableRevision,setTableRevision]=useState(0);
 const [readinessRevision,setReadinessRevision]=useState(0);
 const [financeRevision,setFinanceRevision]=useState(0);
 const refreshReadiness=()=>setReadinessRevision(current=>current+1);
 const refresh=useCallback(async(signal?:AbortSignal)=>{
  try{
   const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/restaurant-setting',
    {credentials:'same-origin',cache:'no-store',signal,headers:{'x-ozzyl-client':'1'}});
   if(!response.ok)throw Error('SETTING_UNAVAILABLE');
   const setting=restaurantSetting.parse(await response.json());
   if(!signal?.aborted){setReady(setting.enabled&&setting.deploymentReady);setChecked(true)}
  }catch{if(!signal?.aborted){setReady(false);setChecked(true)}}
 },[shopId]);
 useEffect(()=>{const controller=new AbortController();setChecked(false);setReady(false);
  void refresh(controller.signal);return()=>controller.abort()},[refresh]);
 return <div className="restaurant-workspace-page">
  <div className="heading"><div><div className="eyebrow">RESTAURANT / CAFE</div>
   <h1>{bn?'রেস্টুরেন্ট পরিচালনা':'Restaurant workspace'}</h1>
   <p>{bn?'টেবিল, খাবারের অর্ডার ও KOT—বিদ্যমান মডিউলের নিরাপদ অবস্থায়।':'Tables, tickets and KOT using the existing bounded module.'}</p></div>
   <button type="button" className="secondary" onClick={onOpenCatalog}>{bn?'খাবারের মেনু':'Food menu'}</button>
  </div>
  <p className="restaurant-workspace-note" role="note">{bn
    ?'Ticket থেকে Canonical Billing-এ গেলে মূল্য, গ্রাহক ও Payment যাচাই করতে হবে। স্বয়ংক্রিয় বিল, পেমেন্ট বা স্টক পোস্টিং হবে না।'
    :'Restaurant ticket handoff does not automatically post bills, payments or stock.'}</p>
  {owner&&<RestaurantOwnerSettings key={'setting-'+shopId} shopId={shopId} onChanged={()=>{void refresh();refreshReadiness();setFinanceRevision(v=>v+1)}}/>}
   {owner&&<RestaurantFinancialActivationSettings key={'finance-'+shopId} shopId={shopId} refreshRevision={financeRevision} onChanged={refreshReadiness}/>}
   {owner&&<RestaurantMerchantReadinessPanel key={'readiness-'+shopId} shopId={shopId} onOpenCatalog={onOpenCatalog} onOpenG16={onOpenG16} g16UiAvailable={g16UiAvailable} refreshRevision={readinessRevision}/>}
  {!checked&&<p role="status">{bn?'টিকিট অ্যাক্সেস যাচাই হচ্ছে…':'Checking ticket availability…'}</p>}
  {checked&&!ready&&<section className="panel" role="status">
   <strong>{bn?'Restaurant টিকিট মডিউল এখন বন্ধ':'Restaurant tickets are not active'}</strong>
   <p>{bn?'উপরের সেটিং চালু করার অনুমতি ও Server deployment প্রয়োজন। কোনো টিকিট বা অর্থপ্রদানের কাজ স্বয়ংক্রিয়ভাবে চালু হয়নি।':
    'Enable the module above only when server deployment permits. No ticket or financial workflow has been activated automatically.'}</p>
  </section>}
  {checked&&ready&&<RestaurantFloorTablePanel key={'floor-'+shopId} shopId={shopId} owner={owner} onChanged={()=>{setTableRevision(x=>x+1);refreshReadiness()}}/>}
  {checked&&ready&&owner&&<RestaurantRecipePanel key={'recipe-'+shopId} shopId={shopId} onPublished={refreshReadiness}/>}
  {checked&&ready&&owner&&<RestaurantFoodCostReportPanel key={'cost-'+shopId} shopId={shopId}/>}
   {checked&&ready&&<RestaurantTicketPanel key={'tickets-'+shopId+'-'+tableRevision} shopId={shopId} owner={owner} onPrepareBill={onPrepareBill}/>}
 </div>;
}
