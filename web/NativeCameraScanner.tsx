import React,{useEffect,useRef,useState} from 'react';
import {Camera} from 'lucide-react';
import {Capacitor,registerPlugin} from '@capacitor/core';
import {checkNativeScanSelection} from './retail/native-scanner-cart.js';
import type {NativeSelection} from './retail/native-scanner-cart.js';

const scanner=registerPlugin<{
  scan:(args:{shopId:string;allowSellingUnits?:boolean})=>Promise<{cancelled:boolean;items:NativeSelection[]}>
}>('OzzylCameraScanner');

export const androidCameraScannerAvailable=()=>Capacitor.getPlatform()==='android';

/** Opens a dedicated native CameraX screen. It stays open while many distinct
 * products are scanned and shows editable quantities below the preview.
 * No keyboard input, WebView transparency hack, or automatic bill submission.
 */
export function NativeCameraScanner({
  shopId,disabled,openSignal,onBatchScanned
}:{
  shopId:string;
  disabled:boolean;
  openSignal:number;
  onBatchScanned:(selection:NativeSelection[])=>void;
}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const running=useRef(false);
  const alive=useRef(true);
  const latest=useRef(onBatchScanned);
  latest.current=onBatchScanned;

  async function open(){
    if(!androidCameraScannerAvailable()||disabled||running.current)return;
    running.current=true;
    setBusy(true);setError('');
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
    try{
      const result=await scanner.scan({shopId,allowSellingUnits:import.meta.env.VITE_ENABLE_MUS01_SELLING_UNITS==='true'});
      if(!result.cancelled){
        const valid=checkNativeScanSelection(result.items,import.meta.env.VITE_ENABLE_MUS01_SELLING_UNITS==='true');
        if(valid.length)latest.current(valid);
      }
    }catch(e){
      if(alive.current)setError((e as Error).message||'ক্যামেরা স্ক্যানার চালু করা যায়নি');
    }finally{
      running.current=false;
      if(alive.current)setBusy(false);
    }
  }
  useEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;};
  },[]);
  // A positive signal is a click of the mobile "Barcode Scan" tab.
  useEffect(()=>{
    if(openSignal>0)void open();
    // openSignal is intentionally a click command, not a reactive session restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[openSignal]);

  if(!androidCameraScannerAvailable())return null;
  return <>
    <button className="ozzyl-camera-button" type="button"
      disabled={disabled||busy} onClick={()=>{void open();}}
      aria-label="ক্যামেরা দিয়ে বারকোড স্ক্যান">
      <Camera size={17}/>{busy?'স্ক্যানার চলছে':'ক্যামেরা স্ক্যান করুন'}
    </button>
    {error&&<span className="ozzyl-camera-error" role="alert">{error}</span>}
  </>;
}
