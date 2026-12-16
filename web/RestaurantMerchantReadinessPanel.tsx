/** REST-09H: Owner's read-only Restaurant/Cafe onboarding checklist.
 * Never enables a Shop, posts money, updates Stock, or claims merchant UAT.
 */
import React,{useEffect,useState} from 'react';
import {restaurantSetting,type RestaurantSetting} from '../src/restaurant-setting-schema.js';
import {restaurantFinanceActivationState,type RestaurantFinanceActivationState}
 from '../src/restaurant-finance-activation-schema.js';

type Check='READY'|'MISSING'|'UNKNOWN'|'BLOCKED';
type Snapshot={
 shopId:string;
 setting:RestaurantSetting|null;
 authority:RestaurantFinanceActivationState|null;
 tables:Check;
 recipes:Check;
 locations:Check;
 catalog:Check;
};
const mark:Record<Check,string>={READY:'প্রস্তুত',MISSING:'সেটআপ বাকি',
 UNKNOWN:'যাচাই হয়নি',BLOCKED:'আগের ধাপ বাকি'};
const getJson=async(url:string,signal:AbortSignal):Promise<unknown>=>{
 const response=await fetch(url,{signal,credentials:'same-origin',cache:'no-store',
  redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}});
 if(!response.ok)throw Error('REST09H_READONLY_HTTP_'+response.status);
 return response.json() as Promise<unknown>;
};
const arrayOrThrow=(data:unknown,name:string):unknown[]=>{
 if(!data||typeof data!=='object'||!Array.isArray((data as Record<string,unknown>)[name]))
  throw Error('REST09H_INVALID_'+name);
 return (data as Record<string,unknown>)[name] as unknown[];
};
const checkResult=(result:PromiseSettledResult<unknown>,kind:'tables'|'recipes'|'locations'|'catalog'):Check=>{
 if(result.status!=='fulfilled')return 'UNKNOWN';
 try{
  const data=result.value;
  if(kind==='tables'){
   const floors=arrayOrThrow(data,'floors'),tables=arrayOrThrow(data,'tables');
   const active=new Set(floors.filter(x=>x&&typeof x==='object'&&
    (x as {active?:unknown}).active===true).map(x=>(x as {id?:unknown}).id));
   return tables.some(x=>x&&typeof x==='object'&&
    (x as {active?:unknown}).active===true&&active.has((x as {floorId?:unknown}).floorId))
     ?'READY':'MISSING';
  }
  if(kind==='recipes'){
   const recipes=arrayOrThrow(data,'recipes');
   return recipes.some(x=>x&&typeof x==='object'&&
    typeof (x as {menuProductId?:unknown}).menuProductId==='string')?'READY':'MISSING';
  }
  if(kind==='locations'){
   const locations=arrayOrThrow(data,'locations');
   if((data as {g16Mode?:unknown;g16RuntimeEnabled?:unknown}).g16Mode!=='ACTIVE'||
      (data as {g16RuntimeEnabled?:unknown}).g16RuntimeEnabled!==true)return 'MISSING';
   return locations.some(x=>x&&typeof x==='object'&&
    typeof (x as {id?:unknown}).id==='string')?'READY':'MISSING';
  }
  const products=arrayOrThrow(data,'menuProducts');
  // The endpoint is paged. An empty first page may be a genuinely empty menu;
  // when hasMore is non-boolean, treat the source as unverified.
  if(typeof (data as {hasMore?:unknown}).hasMore!=='boolean')return 'UNKNOWN';
  return products.some(x=>x&&typeof x==='object'&&
   typeof (x as {id?:unknown}).id==='string'&&
   (x as {recipeMapped?:unknown}).recipeMapped===true)?'READY'
   :(data as {hasMore:boolean}).hasMore?'UNKNOWN':'MISSING';
 }catch{return 'UNKNOWN';}
};

export function RestaurantMerchantReadinessPanel({shopId,onOpenCatalog,onOpenG16,g16UiAvailable,refreshRevision=0}:{
 shopId:string;
 onOpenCatalog:()=>void;
 onOpenG16:()=>void;
 g16UiAvailable:boolean;
 refreshRevision?:number;
}){
 const [revision,setRevision]=useState(0);
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [busy,setBusy]=useState(true);
 const base='/api/shops/'+encodeURIComponent(shopId);
 useEffect(()=>{
  const controller=new AbortController();
  let active=true;
  setBusy(true);setSnapshot(null);
  const load=async()=>{
   const [settingResult,authResult]=await Promise.allSettled([
    getJson(base+'/restaurant-setting',controller.signal),
    getJson(base+'/restaurant-finance-activation',controller.signal)
   ]);
   let setting:RestaurantSetting|null=null;
   let authority:RestaurantFinanceActivationState|null=null;
   try{if(settingResult.status==='fulfilled')setting=restaurantSetting.parse(settingResult.value)}catch{}
   try{if(authResult.status==='fulfilled')authority=restaurantFinanceActivationState.parse(authResult.value)}catch{}
   const blocked:Check=setting?.enabled&&setting.deploymentReady?'UNKNOWN':'BLOCKED';
   let tables:Check=blocked,recipes:Check=blocked,locations:Check=blocked,catalog:Check=blocked;
   if(setting?.enabled&&setting.deploymentReady){
    const [floorsRes,recipeRes,locationRes,menuRes]=await Promise.allSettled([
     getJson(base+'/restaurant/floors',controller.signal),
     getJson(base+'/restaurant/recipes',controller.signal),
     getJson(base+'/restaurant/ingredient-locations',controller.signal),
     getJson(base+'/restaurant/menu-catalog?limit=50',controller.signal)
    ]);
    tables=checkResult(floorsRes,'tables');
    recipes=checkResult(recipeRes,'recipes');
    locations=checkResult(locationRes,'locations');
    catalog=checkResult(menuRes,'catalog');
   }
   if(active&&!controller.signal.aborted)
    setSnapshot({shopId,setting,authority,tables,recipes,locations,catalog});
  };
  void load().catch(()=>{if(active&&!controller.signal.aborted)setSnapshot({
   shopId,setting:null,authority:null,tables:'UNKNOWN',recipes:'UNKNOWN',
   locations:'UNKNOWN',catalog:'UNKNOWN'
  })}).finally(()=>{if(active&&!controller.signal.aborted)setBusy(false)});
  return()=>{active=false;controller.abort()};
 },[shopId,base,revision,refreshRevision]);
 const data=snapshot?.shopId===shopId?snapshot:null;
 const restaurant:Check=!data?.setting?'UNKNOWN':data.setting.enabled&&data.setting.deploymentReady?'READY':'MISSING';
 const g16:Check=!data?.authority?'UNKNOWN':data.authority.g16Active?'READY':'MISSING';
 const prepared:Check=!data?.authority?'UNKNOWN':data.authority.preparedEnabled?'READY':'MISSING';
 const refund:Check=!data?.authority?'UNKNOWN':data.authority.refundEnabled?'READY':'MISSING';
 const steps:Array<{label:string;check:Check;detail:string}>=[
  {label:'Restaurant/Cafe চালু',check:restaurant,
   detail:'এই Shop-এর Restaurant Settings থেকে Owner নিজে ON করবেন।'},
  {label:'G16 Stock Authority ACTIVE',check:g16,
   detail:'Branch & Inventory-তে G16, বিক্রয় লোকেশন এবং আসল Stock যাচাই করুন।'},
  {label:'Saleable Source Location',check:data?.locations??'UNKNOWN',
   detail:'Active Branch-এর SALEABLE লোকেশন থাকতে হবে।'},
  {label:'Recipe-linked Catalog Menu Product',check:data?.catalog??'UNKNOWN',
   detail:'একই Menu Product-এ Published Recipe থাকতে হবে; কাঁচামাল আলাদা stock-tracked Product।'},
  {label:'Published Recipe Mapping',check:data?.recipes??'UNKNOWN',
   detail:'প্রতি খাবারে ingredient ও পরিমাণ নির্ধারণ করে Recipe publish করুন।'},
  {label:'সক্রিয় ফ্লোর ও টেবিল',check:data?.tables??'UNKNOWN',
   detail:'নিচের Floor/Table অংশে অন্তত একটি সক্রিয় টেবিল তৈরি করুন।'}
 ];
 const allKnown=steps.every(s=>s.check==='READY');
 return <section className="panel restaurant-owner-setting" aria-label="Restaurant Merchant Readiness">
  <div className="account-settings-section-head">
   <div>
    <h2>Restaurant Setup Readiness — Owner checklist</h2>
    <p>শুধু বর্তমান Shop-এর read-only যাচাই। এই তালিকা থেকে কোনো Bill, Refund বা Stock posting হবে না।</p>
   </div>
   <button type="button" className="btn-secondary" disabled={busy}
    onClick={()=>setRevision(x=>x+1)}>পুনরায় যাচাই</button>
  </div>
  {busy&&<p role="status">Restaurant Setup যাচাই হচ্ছে…</p>}
  {!busy&&<div>
   <p role="status">{allKnown?'প্রাথমিক Restaurant Setup প্রস্তুত।':'প্রাথমিক Restaurant Setup এখনো সম্পূর্ণ নয়।'}
    {' '}প্রস্তুত মানে আর্থিক লেনদেন অনুমোদিত নয়।</p>
   <ol>{steps.map((step,i)=><li key={i}>
    <strong>{step.label}: {mark[step.check]}</strong>
    <div><small>{step.detail}</small></div>
   </li>)}</ol>
   <div className="restaurant-owner-actions">
    <button type="button" className="btn-secondary" onClick={onOpenCatalog}>
     Catalog / Food Menu খুলুন
    </button>
    <button type="button" className="btn-secondary"
     disabled={!g16UiAvailable} onClick={onOpenG16}>
     G16 Branch / Stock / GL Setup
    </button>
   </div>
   <p role="status">Prepared Ingredient Posting: {mark[prepared]} · Full Recorded-only Refund: {mark[refund]}।
    দুটি আলাদা Owner-only financial opt-in; Restaurant Setup করলেই স্বয়ংক্রিয়ভাবে চালু হবে না।</p>
   <p>প্রথম প্রকৃত KOT, Stock/COGS Source, Invoice ও GL যাচাই না হওয়া পর্যন্ত
    <strong> Merchant Financial UAT অপরীক্ষিত</strong> থাকবে। Recorded Refund প্রকৃত Cash/Bank transfer নয়।</p>
  </div>}
 </section>;
}
