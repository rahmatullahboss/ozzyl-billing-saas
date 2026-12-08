import React,{useEffect,useState}from'react';
import {g15OfflineDraftSetting}from'../../src/g15-shop-setting-schema.js';
import {G15ConnectedOfflinePanel,type G15ConnectedProps}from'./G15ConnectedOfflinePanel.js';

/** Owner-configured shop scope. Default OFF; never trust a cached local toggle.
 * GET is double-checked with live cookie + Auth Control locked membership.
 */
export function G15ConnectedOfflineGate(props:G15ConnectedProps){
 const [allowed,setAllowed]=useState(false);
 const {shopId,actorId}=props.identity;
 useEffect(()=>{
  let live=true;let controller:AbortController|null=null;
  async function refresh(){
   controller?.abort();controller=new AbortController();
   try{
    const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/g15-offline-draft-setting',{
     credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal,
     headers:{Accept:'application/json','x-ozzyl-client':'1'}
    });
    if(!response.ok)throw Error('G15_SHOP_NOT_AVAILABLE');
    const data=g15OfflineDraftSetting.parse(await response.json());
    if(live)setAllowed(data.enabled&&data.deploymentReady&&data.draftOnly&&
      !data.offlineFinancialPosting&&!data.automaticSync);
   }catch{if(live)setAllowed(false);}
  }
  setAllowed(false);
  void refresh();
  // A locally verified, nonfinancial draft remains usable during airplane mode.
  // No offline session can authorize a server Hold: reconnect rechecks live auth.
  const change=()=>{if(document.visibilityState==='visible'&&navigator.onLine)void refresh();};
  const reconnected=()=>{void refresh();};
  document.addEventListener('visibilitychange',change);
  window.addEventListener('online',reconnected);
  return()=>{live=false;controller?.abort();document.removeEventListener('visibilitychange',change);
    window.removeEventListener('online',reconnected);};
 },[shopId,actorId]);
 return allowed?<G15ConnectedOfflinePanel {...props}/>:null;
}
