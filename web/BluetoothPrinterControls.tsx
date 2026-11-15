import React,{useRef,useState} from 'react';
import {Bluetooth,CheckCircle2,Link2Off,Printer,ShieldCheck} from 'lucide-react';
import type {PrintableInvoice} from './InvoiceTemplates.js';
import type {PrintPaper,ReceiptTemplate} from './StoreTools.js';
import {connectBlePrinter,disconnectBlePrinter,hasWebBluetooth,printBleReceipt,printBleCanvas,isBleChunkSize,type BleChunkSize,type PrinterConnection} from './bluetooth-printer.js';
import './bluetooth-printer.css';
import {hasNativeClassicPrinter} from './native-classic-printer.js';
import {NativeClassicPrinterControls} from './NativeClassicPrinterControls.js';
import {storedReceiptCutMode,saveReceiptCutMode,storedBlePacketSize,saveBlePacketSize} from './receipt-cut-settings.js';
import type {ReceiptCutMode} from './thermal-receipt.js';

export function BluetoothPrinterControls({bill,paper,template,connection,onChangeConnection,canvas,previewReady=true}:{
  bill:PrintableInvoice;paper:PrintPaper;template:ReceiptTemplate;
  connection:PrinterConnection|null;
  onChangeConnection:(connection:PrinterConnection|null)=>void;
  canvas?:HTMLCanvasElement|null;previewReady?:boolean;
}){
  const [connecting,setConnecting]=useState(false);
  const [printing,setPrinting]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [progress,setProgress]=useState(0);
  const [chunkSize,setChunkSize]=useState<BleChunkSize>(20);
  const [cutMode,setCutMode]=useState<ReceiptCutMode>('OFF');
  // Synchronous single-flight lock: React state alone cannot stop same-tick double clicks.
  const inFlight=useRef(false);
  const supported=hasWebBluetooth();
  const thermal=paper==='POS58'||paper==='POS80';
  const connected=Boolean(connection?.device.gatt?.connected);
  if(!thermal)return null;
  if(hasNativeClassicPrinter())return <NativeClassicPrinterControls bill={bill} paper={paper as 'POS58'|'POS80'} template={template}
    renderCanvas={canvas?async()=>canvas:undefined} ready={previewReady&&canvas!==null}/>;

  function connect(){
    if(inFlight.current||connecting||printing)return;
    inFlight.current=true;
    setError('');setMessage('');setConnecting(true);
    // Invoke device chooser synchronously from click: required by Web Bluetooth user-activation rules.
    void connectBlePrinter().then(device=>{
      onChangeConnection(device);
      setCutMode(storedReceiptCutMode(device.device.id));
      setChunkSize(storedBlePacketSize(device.device.id));
      setMessage('Bluetooth প্রিন্টার কানেক্ট হয়েছে। এখন প্রিন্ট করতে পারবেন।');
    }).catch((cause:unknown)=>{
      setError((cause as Error).name==='NotFoundError'?'প্রিন্টার নির্বাচন বাতিল হয়েছে।':(cause as Error).message||'Bluetooth কানেক্ট করা যায়নি।');
    }).finally(()=>{inFlight.current=false;setConnecting(false);});
  }
  async function print(){
    if(inFlight.current||!connection||printing||connecting||!thermal||!previewReady||canvas===null)return;
    inFlight.current=true;
    setError('');setMessage('');setProgress(0);setPrinting(true);
    try{
      const opts={chunkSize,template,cutMode,onProgress:(sent:number,total:number)=>setProgress(Math.min(100,Math.round(sent/total*100)))};
      if(canvas)await printBleCanvas(connection,canvas,opts);
      else await printBleReceipt(connection,bill,paper,opts);
      setProgress(100);
      setMessage('প্রিন্টের ডেটা Bluetooth-এ পাঠানো হয়েছে। প্রিন্টার থেকে কাগজ বের হয়েছে কি না দেখে নিন।');
    }catch(cause){
      setError('প্রিন্ট সম্পূর্ণ হয়েছে কি না নিশ্চিত নয়; আংশিক রসিদ বের হতে পারে। '+((cause as Error).message||'প্রিন্ট ব্যর্থ')+' আবার পাঠানোর আগে প্রিন্টারের কাগজ যাচাই করুন।');
    }finally{inFlight.current=false;setPrinting(false);}
  }
  function disconnect(){
    if(inFlight.current)return;
    disconnectBlePrinter(connection);onChangeConnection(null);setProgress(0);setMessage('Bluetooth প্রিন্টার বিচ্ছিন্ন করা হয়েছে।');
  }
  return <section className="ble-receipt-panel" aria-label="Bluetooth POS প্রিন্টার">
    <div className="ble-panel-heading"><Bluetooth size={19}/><div><strong>Bluetooth POS প্রিন্টার</strong><small>Android Chrome · BLE ESC/POS · {paper==='POS58'?'58mm':'80mm'}</small></div></div>
    <div className="ble-panel-status">
      <span className={connected?'ble-status online':'ble-status'}><span/>{connected?'কানেক্টেড: '+(connection?.device.name||'BLE Printer'):'প্রিন্টার কানেক্ট করা নেই'}</span>
    </div>
    <div className="ble-controls">
      {connected
        ? <><button type="button" className="primary" disabled={printing||connecting||!previewReady||canvas===null} onClick={()=>void print()}><Printer size={17}/>{printing?'প্রিন্ট পাঠানো হচ্ছে…':'Bluetooth-এ প্রিন্ট করুন'}</button>
            <button type="button" className="secondary" disabled={printing||connecting} onClick={disconnect}><Link2Off size={16}/>ডিসকানেক্ট</button></>
        : <button type="button" className="secondary ble-connect" disabled={!supported||connecting} onClick={connect}><Bluetooth size={16}/>{connecting?'কানেক্ট হচ্ছে…':'Bluetooth প্রিন্টার কানেক্ট করুন'}</button>}
    </div>
    {connected&&<label className="ble-speed">প্রিন্ট ডেটা (BLE প্যাকেট)
      <select aria-label="Bluetooth প্যাকেট সাইজ" value={chunkSize} disabled={printing} onChange={e=>{
        const size=Number(e.target.value);
        if(isBleChunkSize(size)){
          setChunkSize(size);
          if(connection)saveBlePacketSize(connection.device.id,size);
        }
      }}>
        <option value={20}>20 byte · বেশি সামঞ্জস্যপূর্ণ</option>
        <option value={64}>64 byte · দ্রুত, যদি সমর্থিত হয়</option>
        <option value={128}>128 byte · দ্রুত, যদি সমর্থিত হয়</option>
        <option value={188}>188 byte · উচ্চ গতি (সমর্থিত হলে)</option>
        <option value={256}>256 byte · পরীক্ষামূলক (MTU সমর্থন প্রয়োজন)</option>
      </select>
    </label>}
    {connected&&chunkSize>=188&&<p className="ble-instructions" role="note">বড় BLE প্যাকেট সব প্রিন্টার সমর্থন করে না। প্রিন্ট অসম্পূর্ণ বা Bluetooth error হলে কাগজ দেখে 128/64/20 byte বেছে নিন; স্বয়ংক্রিয় পুনঃপ্রিন্ট হবে না।</p>}
    {connected&&<label className="ble-speed">অটো-কাট (cutter সমর্থিত প্রিন্টার)
      <select aria-label="Bluetooth অটো-কাট" value={cutMode} disabled={printing} onChange={e=>{
        const next=e.target.value as ReceiptCutMode;
        setCutMode(next);
        saveReceiptCutMode(connection!.device.id,next);
      }}>
        <option value="OFF">বন্ধ (নিরাপদ ডিফল্ট)</option>
        <option value="FULL">পূর্ণ কাট</option>
        <option value="PARTIAL">আংশিক কাট</option>
      </select>
    </label>}
    {printing&&<div className="ble-progress" role="status">Bluetooth-এ পাঠানো হচ্ছে: {progress}% <progress value={progress} max={100}/></div>}
    {message&&<p className="ble-message" role="status"><CheckCircle2 size={15}/>{message}</p>}
    {error&&<p className="ble-error" role="alert">{error}</p>}
    {!supported&&<p className="ble-instructions">এই ব্রাউজারে সরাসরি BLE printing নেই। Android Chrome-এ HTTPS সাইট খুলুন, অথবা নিচের <strong>প্রিন্ট / PDF</strong> ব্যবহার করুন।</p>}
    <p className="ble-instructions"><ShieldCheck size={14}/>সরাসরি Bluetooth প্রিন্ট শুধু BLE ESC/POS সমর্থিত প্রিন্টারের জন্য। Classic Bluetooth/SPP প্রিন্টার হলে Android printer app ব্যবহার করুন। বাংলা অক্ষর monochrome ছবিতে পাঠানো হয়।</p>
  </section>;
}
