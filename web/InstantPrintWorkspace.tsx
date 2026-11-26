import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Bluetooth,FileText,Printer,Save} from 'lucide-react';
import {PRINT_PAPERS,type PrintPaper} from '../shared/print-profile-contract.js';
import {
  INSTANT_TICKET_KINDS,emptyTicketProfile,ticketLabels,validateTicket,
  type InstantTicketKind,type TicketLanguage,type TicketProfile,type TicketSnapshot
} from '../shared/instant-print-contract.js';
import {
  connectBlePrinter,disconnectBlePrinter,hasWebBluetooth,printBleCanvas,
  type PrinterConnection
} from './bluetooth-printer.js';
import {renderInstantTicketCanvas} from './instant-print-thermal.js';
import {hasNativeClassicPrinter} from './native-classic-printer.js';
import {androidSystemPrintAvailable} from './native-system-print-availability.js';
import {NativeClassicPrinterControls} from './NativeClassicPrinterControls.js';
import './instant-print.css';

const KIND_LABELS:Record<InstantTicketKind,{bn:string;en:string}>={
  DOCTOR:{bn:'ডাক্তারের সিরিয়াল',en:'Doctor Token'},
  QUEUE:{bn:'সার্ভিস টোকেন',en:'Queue Token'},
  PICKUP:{bn:'পিকআপ স্লিপ',en:'Pickup Slip'},
  SERVICE:{bn:'সার্ভিস / জব',en:'Service Job'},
  GENERAL:{bn:'অন্যান্য টিকিট',en:'General Ticket'}
};
const PAPER_NAMES:Record<PrintPaper,string>={
  POS58:'POS 58mm',POS80:'POS 80mm',A5:'A5',A4:'A4',LETTER:'Letter'
};
const localDate=()=>{
  const now=new Date();
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
};
const configKey=(shopId:string,kind:InstantTicketKind)=>
  'ozzyl.instant-print.profile.v1:'+shopId+':'+kind;
function loadProfile(shopId:string,kind:InstantTicketKind):TicketProfile{
  const empty=emptyTicketProfile();
  try{
    const parsed:unknown=JSON.parse(localStorage.getItem(configKey(shopId,kind))||'null');
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return empty;
    const data=parsed as Record<string,unknown>;
    for(const field of Object.keys(empty) as (keyof TicketProfile)[]){
      if(typeof data[field]==='string')empty[field]=(data[field] as string).slice(0,200);
    }
  }catch{/* Browser private/storage-disabled mode: work without persistent settings. */}
  return empty;
}

function TicketPaper({ticket,paper}:{ticket:TicketSnapshot;paper:PrintPaper}){
  const bn=ticket.language==='bn';
  return <article className={'quick-ticket-paper quick-ticket-'+paper.toLowerCase()}>
    <header className="quick-ticket-head">
      <strong>{ticket.shopName}</strong>
      {ticket.profile.contact&&<small>{ticket.profile.contact}</small>}
      {ticket.profile.location&&<small>{ticket.profile.location}</small>}
    </header>
    <div className="quick-ticket-body">
      <h2>{ticket.profile.heading||ticket.title}</h2>
      {ticket.profile.serviceLabel&&<p className="quick-ticket-service">{ticket.profile.serviceLabel}</p>}
      <p className="quick-ticket-kind">{ticket.title}</p>
      <div className="quick-ticket-serial"><small>{ticket.referenceLabel}</small><strong>{ticket.reference}</strong></div>
      {ticket.recipient&&<p><b>{ticket.recipientLabel}:</b> {ticket.recipient}</p>}
      <div className="quick-ticket-dates"><span>{bn?'তারিখ':'Date'}: {ticket.date}</span>{ticket.time&&<span>{bn?'সময়':'Time'}: {ticket.time}</span>}</div>
    </div>
    <footer className="quick-ticket-foot">
      {ticket.profile.footer&&<p>{ticket.profile.footer}</p>}
      <small>{ticket.note}</small>
      <small>Ozzyl Billing</small>
    </footer>
  </article>;
}

export function InstantPrintWorkspace({shopId,shopName}:{shopId:string;shopName:string}){
  const [kind,setKind]=useState<InstantTicketKind>('DOCTOR');
  const [language,setLanguage]=useState<TicketLanguage>('bn');
  const [paper,setPaper]=useState<PrintPaper>('POS80');
  const [profile,setProfile]=useState<TicketProfile>(()=>loadProfile(shopId,'DOCTOR'));
  const [reference,setReference]=useState('');
  const [recipient,setRecipient]=useState('');
  const [date,setDate]=useState(localDate);
  const [time,setTime]=useState('');
  const [message,setMessage]=useState('');
  const [connection,setConnection]=useState<PrinterConnection|null>(null);
  const [busy,setBusy]=useState(false);
  const printInFlight=useRef(false);
  const connectInFlight=useRef(false);
  const [connecting,setConnecting]=useState(false);
  const [progress,setProgress]=useState(0);
  const previewRef=useRef<HTMLDivElement|null>(null);
  const [ticketHeightMm,setTicketHeightMm]=useState(140);
  useEffect(()=>{
    let active=true;
    setProfile(loadProfile(shopId,kind));
    setReference('');setRecipient('');setMessage('');
    // Reuse the existing authoritative shop branding instead of retyping its
    // address/phone. Locally saved ticket-specific overrides always win.
    void fetch('/api/shops/'+encodeURIComponent(shopId)+'/receipt-settings',{
      credentials:'same-origin'
    }).then(response=>{
      if(!response.ok)throw new Error('Shop profile unavailable');
      return response.json() as Promise<{address?:string;phone?:string}>;
    }).then(data=>{
      if(!active)return;
      setProfile(current=>({
        ...current,
        location:current.location||(typeof data.address==='string'?data.address.slice(0,120):''),
        contact:current.contact||(typeof data.phone==='string'?data.phone.slice(0,80):'')
      }));
    }).catch(()=>{/* Offline/local saved profile remains available. */});
    return ()=>{active=false;};
  },[shopId,kind]);
  useEffect(()=>()=>disconnectBlePrinter(connection),[connection]);
  const title=ticketLabels(kind,language);
  const {ticket,issue}=useMemo(()=>{
    try{
      return {ticket:validateTicket({kind,shopName,profile,reference,recipient,date,time,language}),issue:''};
    }catch(error){
      return {ticket:null,issue:(error as Error).message};
    }
  },[kind,shopName,profile,reference,recipient,date,time,language]);
  const thermal=paper==='POS58'||paper==='POS80';
  const connected=Boolean(connection?.device.gatt?.connected);
  useLayoutEffect(()=>{
    if(!ticket||!thermal)return;
    const node=previewRef.current?.querySelector('.quick-ticket-paper');
    if(!node)return;
    // Chromium does not accept an auto height mixed with a fixed @page width.
    // Use the actual on-screen paper height plus an explicit thermal margin.
    const heightMm=Math.min(400,Math.max(75,Math.ceil(node.getBoundingClientRect().height/3.77952756)+18));
    setTicketHeightMm(heightMm);
  },[ticket,paper,thermal]);
  function saveProfile(){
    const persist:TicketProfile={
      heading:profile.heading.trim().slice(0,100),
      serviceLabel:profile.serviceLabel.trim().slice(0,100),
      location:profile.location.trim().slice(0,120),
      contact:profile.contact.trim().slice(0,80),
      footer:profile.footer.trim().slice(0,160)
    };
    try{localStorage.setItem(configKey(shopId,kind),JSON.stringify(persist));
      setProfile(persist);setMessage(language==='bn'?'এই ডিভাইসে স্থায়ী তথ্য সেভ হয়েছে।':'Saved on this device only.');
    }catch{setMessage(language==='bn'?'ডিভাইসে সেভ করা যায়নি; এখানেই প্রিন্ট করুন।':'Local storage unavailable; printing remains available.');}
  }
  function connect(){
    if(busy||connectInFlight.current||connected)return;
    connectInFlight.current=true;setConnecting(true);
    // The chooser must start synchronously within a real user click.
    void connectBlePrinter().then(setConnection)
      .catch(e=>setMessage((e as Error).message||'Printer connection failed'))
      .finally(()=>{connectInFlight.current=false;setConnecting(false);});
  }
  async function exportAndroidTicket(target:'share'|'system'){
    if(!ticket||busy||printInFlight.current||
      (target==='system'?!androidSystemPrintAvailable():!hasNativeClassicPrinter()))return;
    printInFlight.current=true;setBusy(true);setMessage('');
    try{
      const {instantTicketPdf}=await import('./instant-ticket-pdf.js');
      const canvas=await renderInstantTicketCanvas(ticket,paper==='POS58'?'POS58':'POS80');
      const pdf=await instantTicketPdf(canvas,paper);
      if(target==='share'){
        const {shareAndroidTicketPdf}=await import('./native-file-export.js');
        await shareAndroidTicketPdf(pdf);
        setMessage(language==='bn'?'PDF Share Sheet বন্ধ হয়েছে। সংরক্ষণ/প্রিন্ট হয়েছে কি না গন্তব্যে যাচাই করুন।':'Share dialog closed. Verify the PDF was saved or printed at the destination.');
      }else{
        const {printAndroidTicketPdf}=await import('./native-system-print.js');
        await printAndroidTicketPdf(pdf,paper);
        setMessage(language==='bn'?'Android Print dialog খোলা হয়েছে। প্রিন্ট সম্পন্ন হয়েছে কি না কাগজে যাচাই করুন।':'Android Print dialog opened. Check the physical paper before assuming printing succeeded.');
      }
    }catch(e){setMessage((e as Error).message||'Ticket PDF export failed');}
    finally{printInFlight.current=false;setBusy(false);}
  }
  async function printPdf(){
    if(!ticket||busy||printInFlight.current)return;
    if(!hasNativeClassicPrinter()){window.print();return;}
    await exportAndroidTicket('share');
  }
  async function printBle(){
    if(!thermal||!connection||!ticket||busy||printInFlight.current)return;
    printInFlight.current=true;setBusy(true);setProgress(0);setMessage('');
    try{
      const canvas=await renderInstantTicketCanvas(ticket,paper as 'POS58'|'POS80');
      await printBleCanvas(connection,canvas,{onProgress:(done,total)=>setProgress(Math.round(done/total*100))});
      setMessage(language==='bn'?'প্রিন্টারকে ডেটা পাঠানো হয়েছে; কাগজ বের হয়েছে কি না পরীক্ষা করুন।':'Data sent. Check the printed paper.');
    }catch(error){
      setMessage((language==='bn'?'আংশিক প্রিন্ট হতে পারে; আবার পাঠানোর আগে কাগজ দেখুন। ':'Partial print possible. Check paper before retry. ')+(error as Error).message);
    }finally{printInFlight.current=false;setBusy(false);}
  }
  const styleRule=paper==='POS58'?'58mm '+ticketHeightMm+'mm':paper==='POS80'?'80mm '+ticketHeightMm+'mm':paper==='LETTER'?'letter':paper.toLowerCase();
  return <section className="instant-print-workspace" aria-label="Instant Print">
    <div className="heading"><div><div className="eyebrow">{language==='bn'?'দ্রুত টিকিট প্রিন্ট':'QUICK TICKET PRINT'}</div>
      <h1>{language==='bn'?'টিকিট ও ইনস্ট্যান্ট প্রিন্ট':'Tickets & Instant Print'}</h1>
      <p>{language==='bn'?'একবার প্রতিষ্ঠানের তথ্য সেভ করুন; প্রতি টিকিটে নতুন নাম ও নম্বর দিন।':'Save business details once on this device, then change the ticket number and recipient.'}</p>
    </div></div>
    <div className="instant-print-intro" role="note">
      {language==='bn'
        ?'এই টিকিট কোনো অ্যাপয়েন্টমেন্ট বুকিং, চিকিৎসা রেকর্ড, পেমেন্ট বা POS বিক্রির প্রমাণ নয়। নম্বরটি আপনাকে দিতে হবে; একাধিক কাউন্টারে স্বয়ংক্রিয় সিরিয়াল-সিঙ্ক এখনো নেই।'
        :'This prints information tickets only, not verified bookings, medical records, payments or POS sales. Enter the reference manually; automatic cross-counter numbering is not enabled.'}
    </div>
    <div className="instant-print-toolbar">
      <label>{language==='bn'?'টিকিটের ধরন':'Ticket type'}
        <select value={kind} onChange={event=>setKind(event.target.value as InstantTicketKind)}>
          {INSTANT_TICKET_KINDS.map(item=><option key={item} value={item}>{KIND_LABELS[item][language]}</option>)}
        </select>
      </label>
      <label>{language==='bn'?'ভাষা':'Language'}<select aria-label={language==='bn'?'ভাষা':'Language'} value={language} onChange={event=>setLanguage(event.target.value as TicketLanguage)}>
        <option value="bn">বাংলা</option><option value="en">English</option></select></label>
      <label>{language==='bn'?'কাগজের মাপ':'Paper size'}<select value={paper} onChange={event=>setPaper(event.target.value as PrintPaper)}>
        {PRINT_PAPERS.map(p=><option value={p} key={p}>{PAPER_NAMES[p]}</option>)}</select></label>
    </div>
    <div className="instant-print-grid">
      <div className="instant-print-editor">
        <section className="panel instant-print-section">
          <div className="instant-print-section-top"><h2>{language==='bn'?'স্থায়ী তথ্য — এই ডিভাইস':'Saved details — this device'}</h2><button type="button" className="secondary" onClick={saveProfile}><Save size={16}/>{language==='bn'?'সেভ':'Save'}</button></div>
          <div className="instant-print-fields">
            <label>{kind==='DOCTOR'?(language==='bn'?'ডাক্তার / চেম্বারের নাম':'Doctor / chamber'):language==='bn'?'হেডিং':'Heading'}
              <input maxLength={100} value={profile.heading} onChange={e=>setProfile(p=>({...p,heading:e.target.value}))}/></label>
            <label>{language==='bn'?'সার্ভিস / বিভাগ':'Service / department'}<input maxLength={100} value={profile.serviceLabel} onChange={e=>setProfile(p=>({...p,serviceLabel:e.target.value}))}/></label>
            <label>{language==='bn'?'কাউন্টার / রুম / ঠিকানা':'Counter / room / address'}<input maxLength={120} value={profile.location} onChange={e=>setProfile(p=>({...p,location:e.target.value}))}/></label>
            <label>{language==='bn'?'প্রতিষ্ঠানের ফোন':'Business phone'}<input maxLength={80} value={profile.contact} onChange={e=>setProfile(p=>({...p,contact:e.target.value}))}/></label>
            <label className="instant-full">{language==='bn'?'নিচের বার্তা':'Footer text'}<input maxLength={160} value={profile.footer} onChange={e=>setProfile(p=>({...p,footer:e.target.value}))}/></label>
          </div>
        </section>
        <section className="panel instant-print-section">
          <h2>{language==='bn'?'প্রতি টিকিটের তথ্য':'This ticket'}</h2>
          <div className="instant-print-fields">
            <label>{title.referenceLabel}<input value={reference} maxLength={42} required autoComplete="off" onChange={e=>setReference(e.target.value)} placeholder="001"/></label>
            <label>{title.recipientLabel}<input value={recipient} maxLength={100} autoComplete="off" onChange={e=>setRecipient(e.target.value)}/></label>
            <label>{language==='bn'?'তারিখ':'Date'}<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label>
            <label>{language==='bn'?'সময় (ঐচ্ছিক)':'Time (optional)'}<input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label>
          </div>
        </section>
      </div>
      <div className="instant-print-preview panel">
        <h2>{language==='bn'?'লাইভ প্রিভিউ':'Live preview'}</h2>
        <div ref={previewRef}>{ticket?<TicketPaper ticket={ticket} paper={paper}/>:<div className="instant-print-placeholder" role="status">{language==='bn'?'প্রিন্টের আগে সঠিক সিরিয়াল/রেফারেন্স দিন।':'Enter a valid serial/reference to preview.'}<small>{language==='bn'?({'Enter a valid serial / reference':'সঠিক সিরিয়াল বা রেফারেন্স লিখুন','Enter a valid date':'সঠিক তারিখ লিখুন','Enter a valid 24-hour time':'সময় সঠিকভাবে লিখুন'} as Record<string,string>)[issue]??issue:issue}</small></div>}</div>
        <div className="instant-print-actions">
          <button type="button" className="primary" disabled={!ticket||busy} onClick={()=>void printPdf()}><Printer size={17}/>{hasNativeClassicPrinter()?(language==='bn'?'PDF সেভ / শেয়ার':'Save / Share PDF'):(language==='bn'?'প্রিন্ট / PDF':'Print / PDF')}</button>
          {androidSystemPrintAvailable()&&<button type="button" className="secondary" disabled={!ticket||busy} onClick={()=>void exportAndroidTicket('system')}><Printer size={16}/>{language==='bn'?'Android সিস্টেম প্রিন্ট':'Android system print'}</button>}
          {thermal&&!hasNativeClassicPrinter()&&<><button type="button" className="secondary" disabled={!hasWebBluetooth()||busy||connecting||connected} onClick={connect}><Bluetooth size={16}/>{language==='bn'?(connected?'BLE সংযুক্ত':connecting?'সংযোগ হচ্ছে…':'BLE কানেক্ট করুন'):(connected?'BLE connected':connecting?'Connecting…':'Connect BLE')}</button>
            <button type="button" className="secondary" disabled={!ticket||!connected||busy||connecting} onClick={()=>void printBle()}><Printer size={16}/>{busy?(language==='bn'?'পাঠানো হচ্ছে ':'Sending ')+progress+'%':language==='bn'?'BLE POS প্রিন্ট':'BLE POS Print'}</button></>}
        </div>
        {thermal&&hasNativeClassicPrinter()&&ticket&&<NativeClassicPrinterControls
          paper={paper as 'POS58'|'POS80'} language={language}
          renderCanvas={()=>renderInstantTicketCanvas(ticket,paper as 'POS58'|'POS80')}
          printIdentity={JSON.stringify([shopId,ticket,paper])}
        />}
        <p className="instant-print-compat"><FileText size={14}/>{hasNativeClassicPrinter()
          ?(language==='bn'?'Android: আগেই পেয়ার করা Classic SPP ESC/POS প্রিন্টার। বাস্তব হার্ডওয়্যার যাচাই এখনো বাকি।':'Android: paired Classic SPP ESC/POS printer. Physical device acceptance remains pending.')
          :(language==='bn'?'ওয়েব: Print/PDF ও BLE POS। Android-এ Classic SPP সাপোর্ট রয়েছে।':'Web: Print/PDF and BLE POS. Android provides Classic SPP printing.')}</p>
        {hasNativeClassicPrinter()&&<p className="instant-print-compat">{language==='bn'
          ?'Android PDF সাময়িক ব্যক্তিগত ক্যাশে থাকে। পরবর্তী Export-এ ২৪ ঘণ্টার পুরোনো Ticket PDF পরিষ্কার হবে; Share করলে অন্য অ্যাপে কপি থাকতে পারে।'
          :'Android stores temporary PDFs in its private cache. The next export removes ticket PDFs older than 24 hours; shared copies may remain in other apps.'}</p>}
        {message&&<p role="status" className="instant-print-message">{message}</p>}
      </div>
    </div>
    {ticket&&createPortal(<>
      <style media="print">{'@page{size:'+styleRule+';margin:'+(thermal?'0':'10mm')+'}'}</style>
      <div className={'print-only quick-ticket-output print-'+paper}><TicketPaper ticket={ticket} paper={paper}/></div>
    </>,document.body)}
  </section>;
}
