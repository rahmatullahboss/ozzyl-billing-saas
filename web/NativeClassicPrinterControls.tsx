import React,{useRef,useState} from 'react';
import {Bluetooth,CheckCircle2,Link2Off,Printer,ShieldCheck} from 'lucide-react';
import type {PrintableInvoice} from './InvoiceTemplates.js';
import type {ReceiptTemplate} from '../shared/print-profile-contract.js';
import {connectClassicPrinter,disconnectClassicPrinter,listPairedClassicPrinters,printClassicReceipt,printClassicCanvas,
  classicReceiptPrintKey,requiresClassicReprintConfirmation,type PairedClassicPrinter} from './native-classic-printer.js';
import {storedReceiptCutMode,saveReceiptCutMode} from './receipt-cut-settings.js';
import type {ReceiptCutMode} from './thermal-receipt.js';
import {NativeUsbPrinterControls} from './NativeUsbPrinterControls.js';

export function NativeClassicPrinterControls({bill,paper,template,renderCanvas,language='bn',ready=true,printIdentity}:{
  bill?:PrintableInvoice;paper:'POS58'|'POS80';template?:ReceiptTemplate;
  renderCanvas?:()=>Promise<HTMLCanvasElement>;
  language?:'bn'|'en';ready?:boolean;printIdentity?:string;
}){
  const en=language==='en';
  const [printers,setPrinters]=useState<PairedClassicPrinter[]>([]);
  const [selected,setSelected]=useState('');
  const [connection,setConnection]=useState<PairedClassicPrinter|null>(null);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [progress,setProgress]=useState(0);
  const [busy,setBusy]=useState(false);
  const [cutMode,setCutMode]=useState<ReceiptCutMode>('OFF');
  const [confirmReprint,setConfirmReprint]=useState(false);
  // A successful transport write is NOT proof of physical paper output. It is
  // enough to require explicit consent before sending the same receipt again.
  const lastSentReceipt=useRef<string|null>(null);
  const receiptKey=printIdentity&&connection?.address
    ?JSON.stringify([connection.address.toUpperCase(),printIdentity])
    :classicReceiptPrintKey(bill,connection?.address??null);
  // A synchronous guard prevents two clicks in the same React render tick from printing twice.
  const inFlight=useRef(false);
  async function action(task:()=>Promise<void>){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setStatus('');setError('');
    try{await task();}
    catch(e){setError((e as Error).message||(en?'Bluetooth printer failed':'Bluetooth printer ব্যর্থ'));}
    finally{inFlight.current=false;setBusy(false);}
  }
  function sendPrint(){
    if(!ready)return;
    void action(async()=>{
      setProgress(0);
      try{
        const onProgress=(n:number,total:number)=>setProgress(Math.round(n*100/total));
        if(renderCanvas){
          await printClassicCanvas(await renderCanvas(),{cutMode,onProgress});
        }else if(bill){
          await printClassicReceipt(bill,paper,{template,cutMode,onProgress});
        }else throw new Error('Print document is missing');
        lastSentReceipt.current=receiptKey;
        setConfirmReprint(false);
        setStatus(en?'Print data sent. Check the paper before printing again.':'প্রিন্ট ডেটা পাঠানো হয়েছে। কাগজ বের হয়েছে কি না যাচাই করুন।');
      }catch(e){
        setConnection(null);setConfirmReprint(false);
        throw Error((en?'The ticket may have printed partially. Check the paper before retrying. ':'আংশিক প্রিন্ট হতে পারে। কাগজ যাচাই করে তারপর পুনরায় চেষ্টা করুন। ')+(e as Error).message);
      }
    });
  }
  return <><section className="ble-receipt-panel" aria-label={en?'Android Bluetooth Classic POS printer':'Android Bluetooth Classic POS প্রিন্টার'}>
    <div className="ble-panel-heading"><Bluetooth size={19}/><div><strong>{en?'Android Bluetooth Classic printer':'Android Bluetooth Classic প্রিন্টার'}</strong><small>Paired SPP / ESC-POS · {paper==='POS58'?'58mm':'80mm'}</small></div></div>
    <div className="ble-panel-status">
      <span className={connection?'ble-status online':'ble-status'}><span/>{connection?(en?'Connected: ':'কানেক্টেড: ')+connection.name:en?'Printer not connected':'প্রিন্টার কানেক্ট করা নেই'}</span>
    </div>
    {!connection&&<div className="ble-controls">
      <button type="button" className="secondary" disabled={busy} onClick={()=>void action(async()=>{
        const devices=await listPairedClassicPrinters();setPrinters(devices.printers);
        setSelected(devices.printers[0]?.address??'');
        if(!devices.printers.length)setError(en?'Pair an ESC/POS printer in Android Bluetooth Settings first.':'আগে Android Bluetooth Settings থেকে ESC/POS প্রিন্টার Pair করুন।');
      })}>{en?'Find paired printers':'Paired প্রিন্টার খুঁজুন'}</button>
      {printers.length>0&&<>
        <select aria-label="Paired Bluetooth printer" value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}>
          {printers.map(device=><option key={device.address} value={device.address}>{device.name}</option>)}
        </select>
        <button type="button" className="secondary" disabled={busy||!selected} onClick={()=>void action(async()=>{
          const device=await connectClassicPrinter(selected);setConnection(device);setCutMode(storedReceiptCutMode(device.address));setConfirmReprint(false);setStatus(en?'Printer connected.':'প্রিন্টার কানেক্ট হয়েছে।');
        })}>{en?'Connect':'কানেক্ট করুন'}</button>
      </>}
    </div>}
    {connection&&<div className="ble-controls">
      <button type="button" className="primary" disabled={busy||confirmReprint||!ready} onClick={()=>{
        if(inFlight.current)return;
        if(requiresClassicReprintConfirmation(lastSentReceipt.current,receiptKey)){setConfirmReprint(true);return;}
        sendPrint();
      }}><Printer size={16}/>{busy?(en?'Sending…':'পাঠানো হচ্ছে…'):(en?'Print on Android':'Android-এ প্রিন্ট করুন')}</button>
      <button type="button" className="secondary" disabled={busy} onClick={()=>void action(async()=>{
        await disconnectClassicPrinter();setConnection(null);setProgress(0);setConfirmReprint(false);
      })}><Link2Off size={16}/>{en?'Disconnect':'ডিসকানেক্ট'}</button>
    </div>}
    {connection&&confirmReprint&&<div className="ble-reprint-confirm" role="alert">
      <p>{en?'This receipt was already sent to this printer. Check the paper. Send another copy only if needed.':'এই বিলটি এই প্রিন্টারে আগেই পাঠানো হয়েছে। আগে কাগজ যাচাই করুন। প্রয়োজন হলেই আরেক কপি পাঠান।'}</p>
      <div className="ble-controls">
        <button type="button" className="secondary" disabled={busy} onClick={()=>setConfirmReprint(false)}>{en?'Cancel':'বাতিল'}</button>
        <button type="button" className="primary" disabled={busy||!ready} onClick={sendPrint}>{en?'Confirm reprint':'আবার প্রিন্ট নিশ্চিত করুন'}</button>
      </div>
    </div>}
    {connection&&<label className="ble-speed">{en?'Auto cut (cutter-supported printers)':'অটো-কাট (cutter সমর্থিত প্রিন্টার)'}
      <select aria-label="Bluetooth auto cut" value={cutMode} disabled={busy} onChange={e=>{
        const next=e.target.value as ReceiptCutMode;
        setCutMode(next);
        saveReceiptCutMode(connection.address,next);
      }}>
        <option value="OFF">{en?'Off (safe default)':'বন্ধ (নিরাপদ ডিফল্ট)'}</option>
        <option value="FULL">{en?'Full cut':'পূর্ণ কাট'}</option>
        <option value="PARTIAL">{en?'Partial cut':'আংশিক কাট'}</option>
      </select>
    </label>}
    {busy&&connection&&<div className="ble-progress" role="status">{en?'Sending: ':'পাঠানো হচ্ছে: '}{progress}% <progress max={100} value={progress}/></div>}
    {!ready&&<p className="ble-instructions" role="status">{en?'Rendering the exact receipt bitmap before printing…':'প্রিন্টের জন্য একই রসিদের ছবি তৈরি হচ্ছে…'}</p>}
    {status&&<p className="ble-message" role="status"><CheckCircle2 size={15}/>{status}</p>}
    {error&&<p className="ble-error" role="alert">{error}</p>}
    <p className="ble-instructions"><ShieldCheck size={14}/>{en?'Only previously paired Bluetooth Classic SPP/ESC-POS printers. Not for BLE, USB or proprietary printers. Failed jobs are never resent automatically.':'শুধু আগে থেকে paired Bluetooth Classic SPP/ESC-POS প্রিন্টার। BLE, USB বা proprietary প্রিন্টারের জন্য এই adapter নয়। ব্যর্থ হলে স্বয়ংক্রিয়ভাবে পুনরায় পাঠানো হয় না।'}</p>
  </section><NativeUsbPrinterControls bill={bill} paper={paper} template={template} renderCanvas={renderCanvas} language={language} ready={ready} printIdentity={printIdentity}/></>;
}
