import React,{useEffect,useRef,useState} from 'react';
import {CheckCircle2,Link2Off,Printer,ShieldCheck,Usb} from 'lucide-react';
import type {PrintableInvoice} from './InvoiceTemplates.js';
import type {ReceiptTemplate} from '../shared/print-profile-contract.js';
import {storedReceiptCutMode,saveReceiptCutMode} from './receipt-cut-settings.js';
import type {ReceiptCutMode} from './thermal-receipt.js';
import {
  connectUsbPrinter,disconnectUsbPrinter,listAttachedUsbPrinters,
  printUsbCanvas,printUsbReceipt,usbReceiptPrintKey,usbReprintNeedsConsent,
  type AttachedUsbPrinter
} from './native-usb-printer.js';

/** Native USB transport in the existing POS receipt printer settings.
 * Uses the same bitmap as Bluetooth and never posts another invoice. */
export function NativeUsbPrinterControls({bill,paper,template,renderCanvas,language='bn',ready=true,printIdentity}:{
  bill?:PrintableInvoice;paper:'POS58'|'POS80';template?:ReceiptTemplate;
  renderCanvas?:()=>Promise<HTMLCanvasElement>;
  language?:'bn'|'en';ready?:boolean;printIdentity?:string;
}){
  const en=language==='en';
  const [printers,setPrinters]=useState<AttachedUsbPrinter[]>([]);
  const [selected,setSelected]=useState('');
  const [connection,setConnection]=useState<AttachedUsbPrinter|null>(null);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [progress,setProgress]=useState(0);
  const [confirmReprint,setConfirmReprint]=useState(false);
  const [cutMode,setCutMode]=useState<ReceiptCutMode>('OFF');
  const inFlight=useRef(false);
  const lastAttempt=useRef<string|null>(null);
  const receiptKey=usbReceiptPrintKey(connection,bill,printIdentity);
  useEffect(()=>()=>{void disconnectUsbPrinter().catch(()=>{});},[]);

  async function action(job:()=>Promise<void>){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setStatus('');setError('');
    try{await job();}
    catch(e){setError((e as Error).message||(en?'USB printer error':'USB প্রিন্টার সমস্যা'));}
    finally{inFlight.current=false;setBusy(false);}
  }
  function requestPrint(){
    if(!ready||!connection||inFlight.current)return;
    if(usbReprintNeedsConsent(lastAttempt.current,receiptKey)){
      setConfirmReprint(true);return;
    }
    sendPrint();
  }
  function sendPrint(){
    if(!ready||!connection)return;
    void action(async()=>{
      setConfirmReprint(false);setProgress(0);
      // Mark before transmitting: failed or partial USB output is uncertain.
      lastAttempt.current=receiptKey;
      try{
        const onProgress=(n:number,total:number)=>setProgress(Math.round(n*100/total));
        if(renderCanvas)await printUsbCanvas(await renderCanvas(),{cutMode,onProgress});
        else if(bill)await printUsbReceipt(bill,paper,{template,cutMode,onProgress});
        else throw Error('Receipt bitmap missing');
        setStatus(en?'Data sent. Check the physical paper before reprinting.':'ডেটা পাঠানো হয়েছে। আবার প্রিন্টের আগে কাগজ দেখুন।');
      }catch(e){
        setConnection(null);
        throw Error((en?'A partial receipt may already have printed. Check paper before retry. ':'আংশিক রসিদ প্রিন্ট হতে পারে। পুনরায় পাঠানোর আগে কাগজ দেখুন। ')+(e as Error).message);
      }
    });
  }
  return <section className="ble-receipt-panel" aria-label={en?'Android USB ESC/POS printer':'Android USB ESC/POS প্রিন্টার'}>
    <div className="ble-panel-heading"><Usb size={19}/><div><strong>{en?'Android USB / OTG printer':'Android USB / OTG প্রিন্টার'}</strong><small>USB Host · ESC/POS · {paper==='POS58'?'58mm':'80mm'}</small></div></div>
    <div className="ble-panel-status"><span className={connection?'ble-status online':'ble-status'}><span/>{connection?(en?'Connected: ':'সংযুক্ত: ')+connection.name:en?'USB printer not connected':'USB প্রিন্টার সংযুক্ত নয়'}</span></div>
    {!connection&&<div className="ble-controls">
      <button type="button" className="secondary" disabled={busy} onClick={()=>void action(async()=>{
        const list=await listAttachedUsbPrinters();setPrinters(list);setSelected('');
        if(!list.length)setError(en?'Connect a USB Host/OTG thermal printer and try again.':'USB OTG প্রিন্টার লাগিয়ে আবার খুঁজুন।');
      })}>{en?'Find USB printers':'USB প্রিন্টার খুঁজুন'}</button>
      {printers.length>0&&<>
        <select aria-label="Select USB printer" value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}>
          <option value="">{en?'Choose a connected printer':'সংযুক্ত প্রিন্টার নির্বাচন করুন'}</option>
          {printers.map(p=><option key={p.deviceId} value={String(p.deviceId)}>{p.name} (ID {p.deviceId}{p.interfaceClass===255?', vendor-class':''})</option>)}
        </select>
        <button type="button" className="secondary" disabled={busy||!selected} onClick={()=>void action(async()=>{
          const id=Number(selected);
          const found=printers.find(p=>p.deviceId===id);
          if(!found)throw Error('Select a listed USB printer');
          const connected=await connectUsbPrinter(id);
          if(connected.vendorId!==found.vendorId||connected.productId!==found.productId){
            await disconnectUsbPrinter();
            throw Error('USB printer changed during permission');
          }
          setConnection(connected);
          setCutMode(storedReceiptCutMode('usb:'+connected.vendorId+':'+connected.productId+':'+connected.deviceId));
          setProgress(0);setConfirmReprint(false);
          setStatus(en?'USB printer connected.':'USB প্রিন্টার সংযুক্ত।');
        })}>{en?'Connect / allow USB':'কানেক্ট / USB অনুমতি'}</button>
      </>}
    </div>}
    {connection&&<div className="ble-controls">
      <button type="button" className="primary" disabled={busy||confirmReprint||!ready} onClick={requestPrint}><Printer size={16}/>{busy?(en?'Sending…':'পাঠানো হচ্ছে…'):(en?'Print via USB':'USB প্রিন্ট করুন')}</button>
      <button type="button" className="secondary" disabled={busy} onClick={()=>void action(async()=>{
        await disconnectUsbPrinter();setConnection(null);setProgress(0);setConfirmReprint(false);
      })}><Link2Off size={16}/>{en?'Disconnect':'ডিসকানেক্ট'}</button>
    </div>}
    {connection&&confirmReprint&&<div className="ble-reprint-confirm" role="alert">
      <p>{en?'This receipt was already attempted on this USB printer. It may have printed partially. Check paper before another copy.':'এই USB প্রিন্টারে রসিদ পাঠানোর চেষ্টা হয়েছে। আংশিক প্রিন্ট হতে পারে। আরেক কপির আগে কাগজ দেখুন।'}</p>
      <div className="ble-controls">
        <button type="button" className="secondary" disabled={busy} onClick={()=>setConfirmReprint(false)}>{en?'Cancel':'বাতিল'}</button>
        <button type="button" className="primary" disabled={busy||!ready} onClick={sendPrint}>{en?'Confirm another copy':'আরেক কপি নিশ্চিত করুন'}</button>
      </div>
    </div>}
    {connection&&<label className="ble-speed">{en?'Cutter (supported printers only)':'কাটার (শুধু সমর্থিত প্রিন্টার)'}
      <select aria-label="USB auto cut" value={cutMode} disabled={busy} onChange={e=>{
        const next=e.target.value as ReceiptCutMode;
        setCutMode(next);
        saveReceiptCutMode('usb:'+connection.vendorId+':'+connection.productId+':'+connection.deviceId,next);
      }}>
        <option value="OFF">{en?'Off (safe default)':'বন্ধ (ডিফল্ট)'}</option>
        <option value="FULL">{en?'Full cut':'পূর্ণ কাট'}</option>
        <option value="PARTIAL">{en?'Partial cut':'আংশিক কাট'}</option>
      </select>
    </label>}
    {busy&&connection&&<div className="ble-progress" role="status">{en?'Sending: ':'পাঠানো হচ্ছে: '}{progress}% <progress max={100} value={progress}/></div>}
    {!ready&&<p role="status" className="ble-instructions">{en?'Waiting for current receipt bitmap…':'সঠিক রসিদের ছবি প্রস্তুত হচ্ছে…'}</p>}
    {status&&<p role="status" className="ble-message"><CheckCircle2 size={15}/>{status}</p>}
    {error&&<p role="alert" className="ble-error">{error}</p>}
    <p className="ble-instructions"><ShieldCheck size={14}/>{en?'Select an attached USB Host/OTG ESC/POS printer explicitly. Vendor-class devices require confirmed ESC/POS support. USB acknowledgment does not prove paper output; no automatic retry.':'সংযুক্ত ESC/POS USB OTG প্রিন্টার নিজে বেছে নিন। Vendor-class ডিভাইসের ESC/POS সাপোর্ট যাচাই করুন। USB ডেটা পাঠানো মানেই কাগজ বের হওয়া নয়; স্বয়ংক্রিয় retry নেই।'}</p>
  </section>;
}
