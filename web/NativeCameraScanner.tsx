import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Camera,Flashlight,X} from 'lucide-react';
import {Capacitor} from '@capacitor/core';
import {BarcodeScanner,BarcodeFormat} from '@capacitor-mlkit/barcode-scanning';
import type {PluginListenerHandle} from '@capacitor/core';
import {approvedCameraCode} from './retail/native-scan-policy.js';
import './native-camera-scanner.css';

export const androidCameraScannerAvailable=()=>Capacitor.getPlatform()==='android';

/** Live Android camera barcode reader, not the photo/file picker.
 * Only shop-generated O-prefixed QR/Code128 values reach the billing API.
 * Camera/microphone contents are never uploaded or recorded.
 */
export function NativeCameraScanner({disabled,onScanned}:{
  disabled:boolean;onScanned:(code:string)=>void;
}){
  const [active,setActive]=useState(false);
  const [message,setMessage]=useState('');
  const [invalid,setInvalid]=useState(false);
  const [torch,setTorch]=useState(false);
  const mounted=useRef(true);
  const stopRef=useRef<null|(()=>Promise<void>)>(null);
  const starting=useRef(false);
  const latest=useRef(onScanned);
  latest.current=onScanned;
  useEffect(()=>{
    mounted.current=true;
    return ()=>{
    mounted.current=false;
    void stopRef.current?.();
    document.body.classList.remove('ozzyl-camera-scanning');
    };
  },[]);
  useEffect(()=>{
    if(disabled)void stopRef.current?.();
  },[disabled]);

  async function start(){
    if(disabled||starting.current||stopRef.current||!androidCameraScannerAvailable())return;
    starting.current=true;
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
    setMessage('');setInvalid(false);
    let stopped=false,started=false;
    let results:PluginListenerHandle|undefined,errors:PluginListenerHandle|undefined;
    const finish=async()=>{
      if(stopped)return;
      stopped=true;
      // Prevent another scan from being accepted while closing the camera.
      if(started)try{await BarcodeScanner.stopScan();}catch{/* camera may already have been closed by Android */}
      try{await results?.remove();}catch{}
      try{await errors?.remove();}catch{}
      stopRef.current=null;
      document.body.classList.remove('ozzyl-camera-scanning');
      if(mounted.current){setActive(false);setTorch(false);}
    };
    stopRef.current=finish;
    try{
      const device=await BarcodeScanner.isSupported();
      if(!device.supported)throw new Error('এই Android ফোনে ক্যামেরা বারকোড স্ক্যানার উপলব্ধ নেই।');
      let permission=await BarcodeScanner.checkPermissions();
      if(permission.camera!=='granted')permission=await BarcodeScanner.requestPermissions();
      if(permission.camera!=='granted'&&permission.camera!=='limited'){
        throw new Error('ক্যামেরার অনুমতি দিন। Android Settings থেকে Camera permission চালু করতে পারেন।');
      }
      if(stopped)return;
      results=await BarcodeScanner.addListener('barcodesScanned',event=>{
        if(stopped)return;
        const code=approvedCameraCode(event.barcodes.map(barcode=>barcode.rawValue||barcode.displayValue));
        if(!code){
          if(mounted.current)setInvalid(true);
          return;
        }
        if(mounted.current){setInvalid(false);latest.current(code);}
        void finish();
      });
      if(stopped){await results.remove();return;}
      errors=await BarcodeScanner.addListener('scanError',()=>{
        if(mounted.current)setMessage('ক্যামেরা স্ক্যান ব্যর্থ হয়েছে। কোড লিখে যোগ করতে পারেন।');
        void finish();
      });
      if(stopped){await errors.remove();return;}
      document.body.classList.add('ozzyl-camera-scanning');
      if(mounted.current)setActive(true);
      if(stopped)return;
      await BarcodeScanner.startScan({
        formats:[BarcodeFormat.Code128,BarcodeFormat.QrCode,BarcodeFormat.Code39]
      });
      started=true;
      if(stopped)try{await BarcodeScanner.stopScan();}catch{}
    }catch(e){
      if(mounted.current)setMessage((e as Error).message||'ক্যামেরা চালু করা যায়নি');
      await finish();
    }finally{starting.current=false;}
  }

  if(!androidCameraScannerAvailable())return null;
  return <>
    <button type="button" className="ozzyl-camera-button" disabled={disabled||active}
      onClick={()=>{void start();}} aria-label="ক্যামেরা দিয়ে বারকোড স্ক্যান">
      <Camera size={17}/>ক্যামেরা
    </button>
    {message&&!active&&<span className="ozzyl-camera-error" role="alert">{message}</span>}
    {active&&createPortal(<div className="ozzyl-camera-overlay" role="dialog" aria-modal="true"
      aria-label="লাইভ ক্যামেরা বারকোড স্ক্যানার">
      <div className="ozzyl-camera-header">
        <strong>পণ্যের বারকোড স্ক্যান করুন</strong>
        <button type="button" onClick={()=>{void stopRef.current?.();}} aria-label="ক্যামেরা বন্ধ করুন"><X size={22}/></button>
      </div>
      <div className="ozzyl-camera-target" aria-hidden="true"><span/></div>
      <div className="ozzyl-camera-bottom">
        <p role="status">{invalid?'এটি Ozzyl-এর পণ্য কোড নয়। সঠিক লেবেল ধরুন।':
          'পণ্যের Code 128 বা QR কোড ফ্রেমের মধ্যে ধরুন।'}</p>
        <div className="ozzyl-camera-actions">
          <button type="button" onClick={()=>{void BarcodeScanner.toggleTorch().then(()=>setTorch(v=>!v)).catch(()=>setMessage('ফ্ল্যাশ পাওয়া যায়নি'));}}>
            <Flashlight size={17}/>{torch?'ফ্ল্যাশ বন্ধ':'ফ্ল্যাশ'}
          </button>
          <button type="button" onClick={()=>{void stopRef.current?.();}}>বাতিল</button>
        </div>
      </div>
    </div>,document.body)}
  </>;
}
