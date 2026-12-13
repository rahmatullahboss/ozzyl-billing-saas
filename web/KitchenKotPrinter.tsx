import React,{useRef,useState} from 'react';
import {connectBlePrinter,disconnectBlePrinter,hasWebBluetooth,printBleCanvas,type PrinterConnection} from './bluetooth-printer.js';
import {hasNativeClassicPrinter} from './native-classic-printer.js';
import {NativeClassicPrinterControls} from './NativeClassicPrinterControls.js';
import {renderKitchenKotCanvas,type KitchenDispatch} from './kitchen-kot-canvas.js';

export function KitchenKotPrinter({dispatch}:{dispatch:KitchenDispatch}){
 const [paper,setPaper]=useState<'POS58'|'POS80'>('POS80');
 const [device,setDevice]=useState<PrinterConnection|null>(null);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [confirmRepeat,setConfirmRepeat]=useState(false);
 const lastSent=useRef<string|null>(null),inFlight=useRef(false);
 const fingerprint=dispatch.id+':'+dispatch.snapshotSha256+':'+(device?.device.id??'')+':'+paper;
 const render=async()=>renderKitchenKotCanvas(dispatch,paper);
 function send(){
  if(inFlight.current||!device||!device.device.gatt?.connected)return;
  if(lastSent.current===fingerprint&&!confirmRepeat){setConfirmRepeat(true);return;}
  inFlight.current=true;setBusy(true);setError('');setNotice('');setConfirmRepeat(false);
  void render().then(canvas=>printBleCanvas(device,canvas,{chunkSize:20,cutMode:'OFF'}))
   .then(()=>{lastSent.current=fingerprint;setNotice('KOT ডেটা Bluetooth-এ পাঠানো হয়েছে। কাগজ বের হয়েছে কিনা দেখুন।')})
   .catch((err:unknown)=>{setError('KOT আংশিক প্রিন্ট হয়ে থাকতে পারে। কাগজ দেখে পুনরায় পাঠাবেন। '+String((err as Error).message??''))})
   .finally(()=>{inFlight.current=false;setBusy(false)});
 }
 function connect(){
  if(inFlight.current)return;
  inFlight.current=true;setBusy(true);setError('');setNotice('');
  // Call requestDevice synchronously inside the click for browser user activation.
  void connectBlePrinter().then(conn=>{setDevice(conn);setNotice('BLE KOT প্রিন্টার সংযুক্ত হয়েছে।')})
    .catch((e:unknown)=>setError(String((e as Error).message??'BLE connection failed')))
    .finally(()=>{inFlight.current=false;setBusy(false)});
 }
 return <section className="restaurant-kot-printer" aria-label="KOT thermal printer">
  <label>Thermal paper
   <select aria-label="KOT thermal paper" disabled={busy} value={paper} onChange={e=>{setPaper(e.target.value as 'POS58'|'POS80');setConfirmRepeat(false)}}>
    <option value="POS58">58 mm</option><option value="POS80">80 mm</option>
   </select>
  </label>
  {hasNativeClassicPrinter()
   ?<NativeClassicPrinterControls paper={paper} renderCanvas={render}
     printIdentity={'KOT:'+dispatch.id+':'+dispatch.snapshotSha256} ready/>
   :<div className="restaurant-ticket-actions">
      {device?.device.gatt?.connected
       ?<>
        <button type="button" disabled={busy||confirmRepeat} onClick={send}>{busy?'পাঠানো হচ্ছে…':'BLE KOT প্রিন্ট'}</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={()=>{
          disconnectBlePrinter(device);setDevice(null);setNotice('Printer disconnected');setConfirmRepeat(false);
        }}>Disconnect</button>
       </>
       :<button type="button" className="btn-secondary" disabled={!hasWebBluetooth()||busy} onClick={connect}>
          {busy?'সংযোগ হচ্ছে…':'Connect BLE KOT printer'}
        </button>}
      {confirmRepeat&&<div role="alert">
        আগের KOT প্রিন্টারের কাছে পাঠানো হয়েছিল। আগে কাগজ যাচাই করুন।
        <button type="button" onClick={()=>setConfirmRepeat(false)} disabled={busy}>Cancel</button>
        <button type="button" onClick={send} disabled={busy}>Confirm reprint</button>
      </div>}
      {!hasWebBluetooth()&&<p>Web Bluetooth পাওয়া যায়নি। Browser Print বা Android App-এর Classic printer ব্যবহার করুন।</p>}
    </div>}
  {notice&&<p role="status">{notice}</p>}
  {error&&<p role="alert">{error}</p>}
  <p>Printer transport acknowledgement বাস্তব কাগজ বের হওয়ার প্রমাণ নয়। Auto retry নেই।</p>
 </section>;
}
