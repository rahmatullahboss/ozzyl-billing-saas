import React,{useEffect,useState}from'react';
import {g15OfflineDraftSetting}from'../../src/g15-shop-setting-schema.js';
import {G15ConnectedOfflinePanel,type G15ConnectedProps}from'./G15ConnectedOfflinePanel.js';

/** Owner-configured shop scope. Default OFF; never trust a cached local toggle.
 * GET is double-checked with live cookie + Auth Control locked membership.
 */
const G15_GATE_CACHE='ozzyl-g15-gate-v1:';
function readGateCache(shopId:string):boolean{
 try{return localStorage.getItem(G15_GATE_CACHE+shopId)==='1';}catch{return false;}
}
function writeGateCache(shopId:string,enabled:boolean):void{
 try{if(enabled)localStorage.setItem(G15_GATE_CACHE+shopId,'1');else localStorage.removeItem(G15_GATE_CACHE+shopId);}catch{}
}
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
    const ok=data.enabled&&data.deploymentReady&&data.draftOnly&&!data.offlineFinancialPosting&&!data.automaticSync;
    writeGateCache(shopId,ok);
    if(live)setAllowed(ok);
   }catch{
    // Offline reload: show local nonfinancial panel only if this shop was previously
    // server-verified enabled. Server sync/Hold still rechecks live auth+setting.
    if(live)setAllowed(!navigator.onLine && readGateCache(shopId));
   }
  }
  setAllowed(!navigator.onLine && readGateCache(shopId));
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
