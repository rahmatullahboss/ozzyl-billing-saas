import React,{useRef,useState} from 'react';
import {Bluetooth,CheckCircle2,Link2Off,Printer,ShieldCheck} from 'lucide-react';
import type {PrintableInvoice} from './InvoiceTemplates.js';
import type {ReceiptTemplate} from '../shared/print-profile-contract.js';
import {connectClassicPrinter,disconnectClassicPrinter,listPairedClassicPrinters,printClassicReceipt,
  type PairedClassicPrinter} from './native-classic-printer.js';

export function NativeClassicPrinterControls({bill,paper,template}:{
  bill:PrintableInvoice;paper:'POS58'|'POS80';template?:ReceiptTemplate;
}){
  const [printers,setPrinters]=useState<PairedClassicPrinter[]>([]);
  const [selected,setSelected]=useState('');
  const [connection,setConnection]=useState<PairedClassicPrinter|null>(null);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [progress,setProgress]=useState(0);
  const [busy,setBusy]=useState(false);
  // A synchronous guard prevents two clicks in the same React render tick from printing twice.
  const inFlight=useRef(false);
  async function action(task:()=>Promise<void>){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setStatus('');setError('');
    try{await task();}
    catch(e){setError((e as Error).message||'Bluetooth printer ব্যর্থ');}
    finally{inFlight.current=false;setBusy(false);}
  }
  return <section className="ble-receipt-panel" aria-label="Android Bluetooth Classic POS প্রিন্টার">
    <div className="ble-panel-heading"><Bluetooth size={19}/><div><strong>Android Bluetooth Classic প্রিন্টার</strong><small>Paired SPP / ESC-POS · {paper==='POS58'?'58mm':'80mm'}</small></div></div>
    <div className="ble-panel-status">
      <span className={connection?'ble-status online':'ble-status'}><span/>{connection?'কানেক্টেড: '+connection.name:'প্রিন্টার কানেক্ট করা নেই'}</span>
    </div>
    {!connection&&<div className="ble-controls">
      <button type="button" className="secondary" disabled={busy} onClick={()=>void action(async()=>{
        const devices=await listPairedClassicPrinters();setPrinters(devices.printers);
        setSelected(devices.printers[0]?.address??'');
        if(!devices.printers.length)setError('আগে Android Bluetooth Settings থেকে ESC/POS প্রিন্টার Pair করুন।');
      })}>Paired প্রিন্টার খুঁজুন</button>
      {printers.length>0&&<>
        <select aria-label="Paired Bluetooth printer" value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}>
          {printers.map(device=><option key={device.address} value={device.address}>{device.name}</option>)}
        </select>
        <button type="button" className="secondary" disabled={busy||!selected} onClick={()=>void action(async()=>{
          const device=await connectClassicPrinter(selected);setConnection(device);setStatus('প্রিন্টার কানেক্ট হয়েছে।');
        })}>কানেক্ট করুন</button>
      </>}
    </div>}
    {connection&&<div className="ble-controls">
      <button type="button" className="primary" disabled={busy} onClick={()=>void action(async()=>{
        setProgress(0);
        try{
          await printClassicReceipt(bill,paper,{template,onProgress:(n,total)=>setProgress(Math.round(n*100/total))});
          setStatus('প্রিন্ট ডেটা পাঠানো হয়েছে। কাগজ বের হয়েছে কি না যাচাই করুন।');
        }catch(e){
          setConnection(null);
          throw Error('আংশিক প্রিন্ট হতে পারে। কাগজ যাচাই করে তারপর পুনরায় চেষ্টা করুন। '+(e as Error).message);
        }
      })}><Printer size={16}/>{busy?'পাঠানো হচ্ছে…':'Android-এ প্রিন্ট করুন'}</button>
      <button type="button" className="secondary" disabled={busy} onClick={()=>void action(async()=>{
        await disconnectClassicPrinter();setConnection(null);setProgress(0);
      })}><Link2Off size={16}/>ডিসকানেক্ট</button>
    </div>}
    {busy&&connection&&<div className="ble-progress" role="status">পাঠানো হচ্ছে: {progress}% <progress max={100} value={progress}/></div>}
    {status&&<p className="ble-message" role="status"><CheckCircle2 size={15}/>{status}</p>}
    {error&&<p className="ble-error" role="alert">{error}</p>}
    <p className="ble-instructions"><ShieldCheck size={14}/>শুধু আগে থেকে paired Bluetooth Classic SPP/ESC-POS প্রিন্টার। BLE, USB বা proprietary প্রিন্টারের জন্য এই adapter নয়। ব্যর্থ হলে স্বয়ংক্রিয়ভাবে পুনরায় পাঠানো হয় না।</p>
  </section>;
}
